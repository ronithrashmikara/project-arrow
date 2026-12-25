import unittest
from uuid import uuid4

from app.auth.shared_role_policy import resolve_r1_access


class SharedRolePolicyTests(unittest.TestCase):

    def setUp(self):
        self.user = str(uuid4())
        self.hotel_a = str(uuid4())
        self.hotel_b = str(uuid4())

        self.identity = {
            "user_id": self.user,
            "global_role": "representative",
            "properties": [{
                "property_id": self.hotel_a,
                "role": "representative",
            }],
        }

    def test_own_property_allowed(self):
        result = resolve_r1_access(self.identity, self.hotel_a)
        self.assertTrue(result.allowed)
        self.assertEqual(result.r1_role, "REPRESENTATIVE")

    def test_other_property_denied(self):
        result = resolve_r1_access(self.identity, self.hotel_b)
        self.assertFalse(result.allowed)

    def test_missing_identity_denied(self):
        result = resolve_r1_access(None, self.hotel_a)
        self.assertFalse(result.allowed)

    def test_unknown_global_role_denied(self):
        identity = dict(self.identity)
        identity["global_role"] = "unknown"
        self.assertFalse(
            resolve_r1_access(identity, self.hotel_a).allowed
        )

    def test_privileged_role_not_automatically_mapped(self):
        for role in ("admin", "super_admin", "auditor"):
            identity = dict(self.identity)
            identity["global_role"] = role

            with self.subTest(role=role):
                self.assertFalse(
                    resolve_r1_access(identity, self.hotel_a).allowed
                )


if __name__ == "__main__":
    unittest.main()
