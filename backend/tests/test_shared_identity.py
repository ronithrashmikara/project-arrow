import unittest
from uuid import uuid4
from unittest.mock import MagicMock, patch

from app.auth.shared_identity import (
    lookup_shared_identity,
    SharedIdentityUnavailable,
)


class SharedIdentityTests(unittest.TestCase):

    def setUp(self):
        self.auth_id = str(uuid4())
        self.app_id = str(uuid4())
        self.property_id = str(uuid4())

    def mock_connection(self, user, memberships=()):
        conn = MagicMock()
        cursor = conn.cursor.return_value.__enter__.return_value
        cursor.fetchone.return_value = user
        cursor.fetchall.return_value = memberships
        return conn, cursor

    def test_active_user_and_membership(self):
        conn, cursor = self.mock_connection(
            {
                "id": self.app_id,
                "role": "representative",
                "is_active": True,
            },
            [{
                "property_id": self.property_id,
                "role": "representative",
            }],
        )

        with patch(
            "app.auth.shared_identity.get_connection",
            return_value=conn,
        ):
            result = lookup_shared_identity(self.auth_id)

        self.assertEqual(result["user_id"], self.app_id)
        self.assertEqual(result["global_role"], "representative")
        self.assertEqual(
            result["properties"][0]["property_id"],
            self.property_id,
        )
        self.assertEqual(cursor.execute.call_count, 2)

    def test_missing_user_denied(self):
        conn, _ = self.mock_connection(None)

        with patch(
            "app.auth.shared_identity.get_connection",
            return_value=conn,
        ):
            self.assertIsNone(
                lookup_shared_identity(self.auth_id)
            )

    def test_inactive_user_denied(self):
        conn, cursor = self.mock_connection({
            "id": self.app_id,
            "role": "representative",
            "is_active": False,
        })

        with patch(
            "app.auth.shared_identity.get_connection",
            return_value=conn,
        ):
            self.assertIsNone(
                lookup_shared_identity(self.auth_id)
            )

        self.assertEqual(cursor.execute.call_count, 1)

    def test_invalid_supabase_id_denied(self):
        with self.assertRaises(ValueError):
            lookup_shared_identity("forged-user-id")

    def test_database_error_does_not_fallback(self):
        with patch(
            "app.auth.shared_identity.get_connection",
            side_effect=RuntimeError("database unavailable"),
        ):
            with self.assertRaises(SharedIdentityUnavailable):
                lookup_shared_identity(self.auth_id)


if __name__ == "__main__":
    unittest.main()
