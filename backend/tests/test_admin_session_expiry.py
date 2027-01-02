import time
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.auth.authentication import Identity
from app.main import app

ADMIN = "10000000-0000-0000-0000-000000000001"


class AdminSessionExpiryTests(unittest.TestCase):

    def request_as_admin(self, verified_at, route="/admin/users"):
        identity = Identity(
            ADMIN,
            "aal2",
            mfa_verified_at=verified_at
        )

        with (
            patch("app.auth.middleware.auth_mode", return_value="supabase"),
            patch("app.auth.middleware.validate_access_token", return_value=identity),
            patch("app.auth.middleware.get_user_role",
                  return_value={"role": "ADMIN", "hotel_id": None}),
            patch("app.auth.routes.get_all_user_roles", return_value=[]),
        ):
            return TestClient(app).get(
                route,
                headers={"Authorization": "Bearer synthetic-test-token"}
            )

    def test_fresh_admin_session_allowed(self):
        response = self.request_as_admin(int(time.time()))
        self.assertEqual(response.status_code, 200)

    def test_expired_admin_session_rejected(self):
        response = self.request_as_admin(int(time.time()) - 1801)
        self.assertEqual(response.status_code, 401)

    def test_missing_mfa_timestamp_rejected(self):
        response = self.request_as_admin(None)
        self.assertEqual(response.status_code, 401)

    def test_expired_session_endpoint_rejected(self):
        response = self.request_as_admin(
            int(time.time()) - 1801,
            "/auth/session"
        )
        self.assertEqual(response.status_code, 401)


if __name__ == "__main__":
    unittest.main()
