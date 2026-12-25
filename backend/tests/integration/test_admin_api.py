import os
import unittest
from datetime import date, timedelta
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

import psycopg2
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.auth.authentication import Identity
from app.common.database import get_connection
from app.main import app


def enabled():
    return os.getenv("ARROW_TEST_DATABASE") == "1" and os.getenv("DB_NAME", "").startswith("arrow_test_")


@unittest.skipUnless(enabled(), "Requires an isolated arrow_test_* database.")
class AdminIntegrationTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app, client=("127.0.0.1", 12345))
        self.suffix = uuid4().hex[:8]

    def test_factor_lifecycle_reporting_date_and_audit(self):
        code = f"CI_GRID_{self.suffix}"
        payload = {
            "factor_code": code, "factor_name": "Synthetic electricity", "category": "electricity",
            "scope": 2, "activity_unit": "kWh", "factor_unit": "kgCO2e/kWh", "source_name": "CI fixture",
        }
        old = self.client.post("/factors", json={**payload, "factor_value": "0.5", "version": 1,
            "valid_from": "2025-01-01", "valid_to": "2025-12-31"})
        self.assertEqual(old.status_code, 200)
        new = self.client.post("/factors", json={**payload, "factor_value": "0.6", "version": 2,
            "valid_from": "2026-01-01", "valid_to": "2026-12-31"})
        self.assertEqual(new.status_code, 200)
        old_id, new_id = old.json()["id"], new.json()["id"]
        self.assertEqual(self.client.patch(f"/factors/{old_id}/approve").status_code, 200)

        def calculate(day):
            return self.client.post("/ghg/calculate", json={
                "activity_value": "360", "activity_unit": "MJ", "factor_code": code, "reporting_date": day,
            })

        self.assertEqual(Decimal(calculate("2025-12-31").json()["emissions_kg_co2e"]), Decimal("50"))
        self.assertEqual(calculate("2026-06-01").status_code, 404)
        self.assertEqual(self.client.patch(f"/factors/{new_id}/approve").status_code, 200)
        self.assertEqual(Decimal(calculate("2026-06-01").json()["emissions_kg_co2e"]), Decimal("60"))
        self.assertEqual(calculate("2027-01-01").status_code, 404)
        audit = self.client.get("/audit").json()
        actions = [x["action"] for x in audit if str(x["entity_id"]) == str(new_id) and x["entity_type"] == "EMISSION_FACTOR"]
        self.assertEqual(actions.count("FACTOR_CREATED"), 1)
        self.assertEqual(actions.count("FACTOR_APPROVED"), 1)

    def test_registration_reminder_and_immutable_audit(self):
        hotel = self.client.post("/admin/hotels", json={"hotel_name": f"CI hotel {self.suffix}", "registration_number": "CI-ONLY"})
        self.assertEqual(hotel.status_code, 200)
        hotel_id = hotel.json()["id"]
        self.assertEqual(self.client.patch(f"/admin/hotels/{hotel_id}/status", json={"status": "APPROVED"}).status_code, 400)
        expiry = (date.today() + timedelta(days=10)).isoformat()
        self.assertEqual(self.client.patch(f"/admin/hotels/{hotel_id}/registration-verification",
            json={"status": "VERIFIED", "reference": "CI synthetic registration", "valid_to": expiry}).status_code, 200)
        self.assertEqual(self.client.patch(f"/admin/hotels/{hotel_id}/status", json={"status": "APPROVED"}).status_code, 200)
        reminders = self.client.get("/admin/reminders").json()
        self.assertTrue(any(row["hotel_id"] == hotel_id and row["severity"] == "UPCOMING" for row in reminders))
        connection = get_connection()
        try:
            for statement in ("UPDATE audit_logs SET action=action", "DELETE FROM audit_logs", "TRUNCATE audit_logs"):
                with self.assertRaises(psycopg2.Error) as failure:
                    with connection.cursor() as cursor:
                        cursor.execute(statement)
                self.assertEqual(failure.exception.pgcode, "55000")
                connection.rollback()
        finally:
            connection.close()

    def test_restricted_database_role_and_verified_admin(self):
        admin, owner = str(uuid4()), str(uuid4())
        connection = get_connection()
        try:
            with connection:
                with connection.cursor() as cursor:
                    cursor.execute("INSERT INTO user_roles (user_id,role) VALUES (%s,'ADMIN')", (admin,))
                    cursor.execute("INSERT INTO hotels (hotel_name) VALUES (%s) RETURNING id", (f"CI tenant {self.suffix}",))
                    hotel_id = cursor.fetchone()[0]
        finally:
            connection.close()

        def authenticate(token):
            if token == "admin-mfa":
                from time import time
                return Identity(admin, "aal2", int(time()))
            if token == "admin-aal1":
                return Identity(admin, "aal1")
            if token == "owner":
                return Identity(owner, "aal2")
            raise HTTPException(401, "Invalid token")

        with patch.dict(os.environ, {"ARROW_AUTH_MODE": "supabase", "DB_USER": "arrow_test_api", "DB_PASSWORD": "arrow-test-only"}), patch(
            "app.auth.middleware.validate_access_token", side_effect=authenticate
        ):
            bearer = {"Authorization": "Bearer admin-mfa"}
            self.assertEqual(self.client.get("/admin/users").status_code, 401)
            self.assertEqual(self.client.get("/admin/users", headers={"Authorization": "Bearer admin-aal1"}).status_code, 403)
            assigned = self.client.post("/admin/users", headers=bearer, json={"user_id": owner, "role": "OWNER", "hotel_id": hotel_id})
            self.assertEqual(assigned.status_code, 200, assigned.text)
            self.assertEqual(self.client.get("/admin/hotels", headers={"Authorization": "Bearer owner"}).status_code, 403)
            audit = self.client.get("/audit", headers=bearer).json()
            self.assertTrue(any(row["action"] == "USER_ROLE_ASSIGNED" and row["user_id"] == admin for row in audit))


if __name__ == "__main__":
    unittest.main()
