"""Authorization and RLS regression checks using a disposable synthetic database."""

import os
import unittest
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

import psycopg2
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.auth.authentication import Identity
from app.auth.identity import current_user_id
from app.common.database import get_connection
from app.main import app

ROLES = ("ADMIN", "OWNER", "REPRESENTATIVE", "VERIFIER", "POLICY_ANALYST", "RESEARCHER")
CALCULATOR_ROLES = {"ADMIN", "OWNER", "REPRESENTATIVE", "VERIFIER"}
RESTRICTED_DB = {"ARROW_AUTH_MODE": "supabase", "DB_USER": "arrow_test_api", "DB_PASSWORD": "arrow-test-only"}


@unittest.skipUnless(
    os.getenv("ARROW_TEST_DATABASE") == "1" and os.getenv("DB_NAME", "").startswith("arrow_test_"),
    "Requires an isolated arrow_test_* database.",
)
class SecurityMatrixTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.users = {role: str(uuid4()) for role in (*ROLES, "DISABLED", "UNASSIGNED")}
        cls.role_ids = {}
        suffix = uuid4().hex[:10]
        conn = get_connection()
        try:
            with conn, conn.cursor() as cur:
                cur.execute("INSERT INTO hotels(hotel_name) VALUES (%s),(%s) RETURNING id",
                            (f"Security A {suffix}", f"Security B {suffix}"))
                cls.hotels = [row[0] for row in cur.fetchall()]
                for role in (*ROLES, "DISABLED"):
                    tenant = cls.hotels[0] if role == "OWNER" else cls.hotels[1] if role == "REPRESENTATIVE" else None
                    cur.execute("""INSERT INTO user_roles(user_id, role, hotel_id, is_active)
                                   VALUES (%s,%s,%s,%s) RETURNING id""",
                                (cls.users[role], "ADMIN" if role == "DISABLED" else role, tenant, role != "DISABLED"))
                    cls.role_ids[role] = cur.fetchone()[0]
                cls.factors = {}
                cls.codes = {}
                for status in ("APPROVED", "DRAFT"):
                    code = f"SEC_{status}_{suffix}"
                    cur.execute("""INSERT INTO emission_factors
                        (factor_code, factor_name, scope, category, activity_unit, factor_unit,
                         factor_value, source_name, status)
                        VALUES (%s,'Security synthetic grid',2,'electricity','kWh','kgCO2e/kWh',0.5,'Test fixture',%s)
                        RETURNING id""", (code, status))
                    cls.factors[status] = cur.fetchone()[0]
                    cls.codes[status] = code
                cur.execute("INSERT INTO peer_groups(group_name) VALUES (%s) RETURNING id", (f"Security {suffix}",))
                cls.peer = cur.fetchone()[0]
        finally:
            conn.close()

    def setUp(self):
        self.addCleanup(patch.stopall)
        patch.dict(os.environ, RESTRICTED_DB).start()
        patch("app.auth.middleware.validate_access_token", side_effect=self.authenticate).start()
        self.client = TestClient(app)

    def authenticate(self, token):
        if token == "ADMIN-AAL1":
            return Identity(self.users["ADMIN"], "aal1")
        if token in self.users:
            from time import time
            return Identity(self.users[token], "aal2", int(time()))
        raise HTTPException(401, "Invalid token")

    @staticmethod
    def headers(role):
        return {"Authorization": f"Bearer {role}"}

    def test_six_role_read_matrix_and_session(self):
        paths = ("/admin/hotels", "/admin/users", "/admin/reminders", "/factors", "/factors/reference-catalog",
                 f"/factors/{self.factors['DRAFT']}", "/peer-groups", "/audit", "/audit/page", "/ops/metrics")
        for role in ROLES:
            headers = self.headers(role)
            session = self.client.get("/auth/session", headers=headers)
            self.assertEqual(session.status_code, 200)
            self.assertEqual(session.json()["role"], role)
            self.assertEqual(session.json()["user_id"], self.users[role])
            for path in paths:
                with self.subTest(role=role, path=path):
                    response = self.client.get(path, headers=headers)
                    self.assertEqual(response.status_code, 200 if role == "ADMIN" else 403, response.text)

    def test_authentication_mfa_inactive_and_spoofed_headers(self):
        for headers, expected in [
            ({}, 401), (self.headers("INVALID"), 401), (self.headers("ADMIN-AAL1"), 403),
            (self.headers("DISABLED"), 403), (self.headers("UNASSIGNED"), 403),
            ({"X-User-Id": self.users["ADMIN"], "X-Role": "ADMIN"}, 401),
        ]:
            with self.subTest(headers=headers):
                self.assertEqual(self.client.get("/admin/hotels", headers=headers).status_code, expected)

    def test_non_admin_mutations_denied(self):
        operations = [
            ("PATCH", f"/admin/hotels/{self.hotels[0]}/status", {"status": "APPROVED"}),
            ("PATCH", f"/factors/{self.factors['DRAFT']}/approve", None),
            ("PATCH", f"/peer-groups/{self.peer}/status", {"is_active": False}),
            ("PATCH", f"/admin/users/{self.role_ids['ADMIN']}/status", {"is_active": False}),
            ("POST", "/admin/users", {"user_id": self.users["OWNER"], "role": "ADMIN"}),
        ]
        for role in ROLES[1:]:
            for method, path, payload in operations:
                with self.subTest(role=role, path=path):
                    response = self.client.request(method, path, json=payload, headers=self.headers(role))
                    self.assertEqual(response.status_code, 403, response.text)

    def test_calculation_access_and_draft_rejection(self):
        for role in ROLES:
            for status in ("APPROVED", "DRAFT"):
                with self.subTest(role=role, status=status):
                    result = self.client.post("/ghg/calculate", headers=self.headers(role), json={
                        "activity_value": "360", "activity_unit": "MJ", "factor_code": self.codes[status],
                    })
                    expected = (200 if status == "APPROVED" else 404) if role in CALCULATOR_ROLES else 403
                    self.assertEqual(result.status_code, expected, result.text)
                    if expected == 200:
                        self.assertEqual(Decimal(result.json()["emissions_kg_co2e"]), Decimal("50"))

    def test_classifier_access_and_approved_factor_visibility(self):
        payload = {"description": "CEB electricity monthly bill", "activity_unit": "kWh"}
        self.assertEqual(self.client.post("/classifier/predict", json=payload).status_code, 401)
        self.assertEqual(self.client.post("/classifier/predict", headers=self.headers("ADMIN-AAL1"), json=payload).status_code, 403)
        for role in (*ROLES, "DISABLED", "UNASSIGNED"):
            with self.subTest(role=role):
                result = self.client.post("/classifier/predict", headers=self.headers(role), json=payload)
                expected = 200 if role in {"ADMIN", "REPRESENTATIVE"} else 403
                self.assertEqual(result.status_code, expected, result.text)
                if expected == 200:
                    body = result.json()
                    self.assertEqual(body["category"], "electricity")
                    codes = {row["factor_code"] for row in body["factor_candidates"]}
                    self.assertIn(self.codes["APPROVED"], codes)
                    self.assertNotIn(self.codes["DRAFT"], codes)
                    self.assertTrue(body["review_required"])

    def test_classifier_batch_role_boundary_and_ocr_review(self):
        payload = {"items": [
            {"line_id": "confirmed-line", "description": "CEB electricity monthly bill", "activity_unit": "kWh"},
            {"line_id": "needs-review", "description": "CEB electricity monthly bill", "activity_unit": "kWh", "ocr_needs_review": True},
        ]}
        self.assertEqual(self.client.post("/classifier/predict-batch", json=payload).status_code, 401)
        self.assertEqual(self.client.post("/classifier/predict-batch", headers=self.headers("ADMIN-AAL1"), json=payload).status_code, 403)
        for role in ROLES:
            response = self.client.post("/classifier/predict-batch", headers=self.headers(role), json=payload)
            self.assertEqual(response.status_code, 200 if role in {"ADMIN", "REPRESENTATIVE"} else 403, response.text)
            if response.status_code == 200:
                body = response.json()["items"]
                self.assertEqual(body[0]["line_id"], "confirmed-line")
                self.assertIn(self.codes["APPROVED"], {f["factor_code"] for f in body[0]["factor_candidates"]})
                self.assertNotIn(self.codes["DRAFT"], {f["factor_code"] for f in body[0]["factor_candidates"]})
                self.assertIsNone(body[1]["category"])
                self.assertEqual(body[1]["factor_candidates"], [])
        duplicate = {"items": [payload["items"][0], payload["items"][0]]}
        self.assertEqual(self.client.post("/classifier/predict-batch", headers=self.headers("ADMIN"), json=duplicate).status_code, 422)

    def test_direct_rls_visibility_without_table_owner_privileges(self):
        for role in (*ROLES, None):
            with self.subTest(role=role):
                marker = current_user_id.set(self.users[role] if role else None)
                try:
                    conn = get_connection()
                    try:
                        with conn.cursor() as cur:
                            cur.execute("SELECT current_user, row_security_active('public.emission_factors'::regclass)")
                            self.assertEqual(cur.fetchone(), ("arrow_test_api", True))
                            cur.execute("SELECT id FROM hotels WHERE id = ANY(%s)", (self.hotels,))
                            self.assertEqual({row[0] for row in cur}, set(self.hotels) if role == "ADMIN" else set())
                            cur.execute("SELECT id FROM emission_factors WHERE id = ANY(%s)", (list(self.factors.values()),))
                            expected = set(self.factors.values()) if role == "ADMIN" else {self.factors["APPROVED"]} if role else set()
                            self.assertEqual({row[0] for row in cur}, expected)
                            cur.execute("SELECT user_id::text FROM user_roles WHERE id = ANY(%s)", (list(self.role_ids.values()),))
                            expected_users = {self.users[r] for r in self.role_ids} if role == "ADMIN" else {self.users[role]} if role else set()
                            self.assertEqual({row[0] for row in cur}, expected_users)
                            cur.execute("SELECT id FROM peer_groups WHERE id=%s", (self.peer,))
                            self.assertEqual(cur.fetchone(), (self.peer,) if role == "ADMIN" else None)
                            cur.execute("SELECT count(*) FROM audit_logs")
                            self.assertEqual(cur.fetchone()[0] > 0, role == "ADMIN")
                    finally:
                        conn.close()
                finally:
                    current_user_id.reset(marker)

    def test_direct_rls_denies_non_admin_writes(self):
        for role in (*ROLES[1:], None):
            with self.subTest(role=role):
                marker = current_user_id.set(self.users[role] if role else None)
                try:
                    conn = get_connection()
                    try:
                        with conn.cursor() as cur:
                            cur.execute("UPDATE hotels SET hotel_name='not allowed' WHERE id=%s", (self.hotels[0],))
                            self.assertEqual(cur.rowcount, 0)
                            cur.execute("UPDATE emission_factors SET factor_value=99 WHERE id=%s", (self.factors["APPROVED"],))
                            self.assertEqual(cur.rowcount, 0)
                            cur.execute("UPDATE user_roles SET role='ADMIN' WHERE id=%s", (self.role_ids["OWNER"],))
                            self.assertEqual(cur.rowcount, 0)
                            with self.assertRaises(psycopg2.Error) as error:
                                cur.execute("INSERT INTO hotels(hotel_name) VALUES ('not allowed')")
                            self.assertEqual(error.exception.pgcode, "42501")
                    finally:
                        conn.rollback()
                        conn.close()
                finally:
                    current_user_id.reset(marker)
