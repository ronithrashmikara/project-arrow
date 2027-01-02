import unittest
from unittest.mock import MagicMock, patch
from uuid import uuid4

from app.auth.identity import current_user_id
from app.auth.property_access import representative_can_access_property


class PropertyAccessTests(unittest.TestCase):

    def test_anonymous_denied(self):
        marker = current_user_id.set(None)
        try:
            self.assertFalse(representative_can_access_property(uuid4()))
        finally:
            current_user_id.reset(marker)

    def test_member_allowed(self):
        marker = current_user_id.set(str(uuid4()))
        try:
            with patch(
                "app.auth.property_access.shared_rls_cursor"
            ) as connection:
                cur = MagicMock()
                cur.fetchone.return_value = (1,)
                connection.return_value.__enter__.return_value = cur

                self.assertTrue(
                    representative_can_access_property(uuid4())
                )
        finally:
            current_user_id.reset(marker)

    def test_other_property_denied(self):
        marker = current_user_id.set(str(uuid4()))
        try:
            with patch(
                "app.auth.property_access.shared_rls_cursor"
            ) as connection:
                cur = MagicMock()
                cur.fetchone.return_value = None
                connection.return_value.__enter__.return_value = cur

                self.assertFalse(
                    representative_can_access_property(uuid4())
                )
        finally:
            current_user_id.reset(marker)

    def test_invalid_property_id_rejected(self):
        marker = current_user_id.set(str(uuid4()))
        try:
            with self.assertRaises(ValueError):
                representative_can_access_property("invalid-id")
        finally:
            current_user_id.reset(marker)


if __name__ == "__main__":
    unittest.main()
