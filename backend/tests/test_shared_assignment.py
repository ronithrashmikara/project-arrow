import unittest
from unittest.mock import MagicMock, patch
from uuid import uuid4

from app.auth.identity import current_user_id
from app.auth.shared_assignment import get_shared_assignment


class SharedAssignmentTests(unittest.TestCase):

    def setUp(self):
        self.auth_id = str(uuid4())
        self.user_id = str(uuid4())

    def lookup(self, users, membership=True):
        token = current_user_id.set(self.auth_id)
        try:
            with patch(
                "app.auth.shared_assignment.shared_rls_cursor"
            ) as connection:
                cursor = MagicMock()
                cursor.fetchall.return_value = users
                cursor.fetchone.return_value = (
                    (1,) if membership else None
                )
                connection.return_value.__enter__.return_value = cursor
                result = get_shared_assignment()
                return result, cursor
        finally:
            current_user_id.reset(token)

    def test_anonymous_denied(self):
        token = current_user_id.set(None)
        try:
            self.assertIsNone(get_shared_assignment())
        finally:
            current_user_id.reset(token)

    def test_unknown_user_denied(self):
        result, _ = self.lookup([])
        self.assertIsNone(result)

    def test_duplicate_identity_denied(self):
        result, _ = self.lookup([
            (self.user_id, "representative"),
            (str(uuid4()), "representative"),
        ])
        self.assertIsNone(result)

    def test_unapproved_admin_denied(self):
        result, _ = self.lookup([(self.user_id, "admin")])
        self.assertIsNone(result)

    def test_missing_property_membership_denied(self):
        result, _ = self.lookup(
            [(self.user_id, "representative")],
            membership=False,
        )
        self.assertIsNone(result)

    def test_representative_membership_allowed(self):
        result, cursor = self.lookup([
            (self.user_id, "representative")
        ])
        self.assertEqual(
            result,
            {"role": "REPRESENTATIVE"}
        )
        self.assertEqual(cursor.execute.call_count, 2)


if __name__ == "__main__":
    unittest.main()
