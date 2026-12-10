import base64
import json
import unittest
from unittest.mock import patch

import httpx
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.auth.authentication import Identity, validate_access_token
from app.auth.schemas import UserRoleCreate
from app.main import app
from pydantic import ValidationError

ADMIN = "10000000-0000-0000-0000-000000000001"


class AccessTests(unittest.TestCase):
    def test_token_claims_are_used_only_after_auth_server_validation(self):
        payload = base64.urlsafe_b64encode(json.dumps({
            "sub": ADMIN, "role": "authenticated", "aal": "aal2",
        }).encode()).decode().rstrip("=")
        token = f"header.{payload}.signature"
        with patch("app.auth.authentication.supabase_settings", return_value=("https://test.example", "key")):
            with patch("app.auth.authentication.httpx.get", return_value=httpx.Response(401)):
                with self.assertRaises(HTTPException) as error:
                    validate_access_token(token)
                self.assertEqual(error.exception.status_code, 401)
            with patch("app.auth.authentication.httpx.get", return_value=httpx.Response(200, json={"id": ADMIN})):
                self.assertEqual(validate_access_token(token), Identity(ADMIN, "aal2"))

    def test_prototype_does_not_allow_role_management(self):
        with patch("app.auth.middleware.auth_mode", return_value="prototype"):
            client = TestClient(app, client=("127.0.0.1", 12345))
            self.assertEqual(client.get("/admin/users").status_code, 503)

    def test_admin_routes_require_login_and_mfa(self):
        client = TestClient(app)
        with patch("app.auth.middleware.auth_mode", return_value="supabase"):
            self.assertEqual(client.get("/admin/users").status_code, 401)
            with patch("app.auth.middleware.validate_access_token", return_value=Identity(ADMIN, "aal1")), patch(
                "app.auth.middleware.get_user_role", return_value={"role": "ADMIN", "hotel_id": None}
            ):
                response = client.get("/admin/users", headers={"Authorization": "Bearer test"})
                self.assertEqual(response.status_code, 403)
                self.assertIn("Multi-factor", response.json()["detail"])

    def test_other_roles_cannot_manage_users(self):
        with patch("app.auth.middleware.auth_mode", return_value="supabase"), patch(
            "app.auth.middleware.validate_access_token", return_value=Identity(ADMIN, "aal2")
        ), patch("app.auth.middleware.get_user_role", return_value={"role": "OWNER", "hotel_id": 1}):
            response = TestClient(app).get("/admin/users", headers={"Authorization": "Bearer test"})
            self.assertEqual(response.status_code, 403)

    def test_role_assignment_tenant_constraints(self):
        for role, hotel_id in [("OWNER", None), ("ADMIN", 1), ("invalid", None)]:
            with self.subTest(role=role), self.assertRaises(ValidationError):
                UserRoleCreate(user_id=ADMIN, role=role, hotel_id=hotel_id)
        self.assertEqual(UserRoleCreate(user_id=ADMIN, role="OWNER", hotel_id=1).hotel_id, 1)

    def test_unavailable_identity_service_fails_closed(self):
        with patch("app.auth.authentication.supabase_settings", return_value=("https://test.example", "key")), patch(
            "app.auth.authentication.httpx.get", side_effect=httpx.ConnectError("Synthetic outage")
        ):
            with self.assertRaises(HTTPException) as error:
                validate_access_token("test")
            self.assertEqual(error.exception.status_code, 503)

    def test_provider_identity_mismatch_and_wrong_token_role(self):
        for sub, role in [("20000000-0000-0000-0000-000000000002", "authenticated"), (ADMIN, "service_role")]:
            payload = base64.urlsafe_b64encode(json.dumps({"sub": sub, "role": role, "aal": "aal2"}).encode()).decode().rstrip("=")
            with self.subTest(sub=sub, role=role), patch(
                "app.auth.authentication.supabase_settings", return_value=("https://test.example", "key")
            ), patch("app.auth.authentication.httpx.get", return_value=httpx.Response(200, json={"id": ADMIN})):
                with self.assertRaises(HTTPException) as error:
                    validate_access_token(f"header.{payload}.signature")
                self.assertEqual(error.exception.status_code, 401)

    def test_prototype_blocks_remote_client(self):
        with patch("app.auth.middleware.auth_mode", return_value="prototype"):
            client = TestClient(app, client=("192.0.2.1", 12345))
            self.assertEqual(client.get("/admin/hotels").status_code, 403)
