"""Config hardening tests: no real database access, network, or credentials."""
import os
import unittest
from unittest.mock import patch

from app.common.shared_rls_connection import restricted_database_config

GOOD = {
    "ARROW_SHARED_DB_HOST": "127.0.0.1",
    "ARROW_SHARED_DB_NAME": "arrow_test_shared_schema_nadeera",
    "ARROW_SHARED_DB_USER": "arrow_app_local",
    "ARROW_APP_DB_PASSWORD": "fake-test-secret-not-real",
    "ARROW_SHARED_DB_SSLMODE": "disable",
}


class SharedRlsConfigTests(unittest.TestCase):
    def test_explicit_local_test_configuration(self):
        with patch.dict(os.environ, GOOD, clear=True):
            config = restricted_database_config()
            self.assertEqual(config["dbname"], GOOD["ARROW_SHARED_DB_NAME"])
            self.assertEqual(config["user"], "arrow_app_local")
            self.assertEqual(config["port"], 5432)
            self.assertEqual(config["sslmode"], "disable")

    def test_fail_closed_without_configuration(self):
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(RuntimeError):
                restricted_database_config()

    def test_no_superuser_login(self):
        with patch.dict(os.environ, {**GOOD, "ARROW_SHARED_DB_USER": "postgres"}, clear=True):
            with self.assertRaises(RuntimeError):
                restricted_database_config()

    def test_remote_requires_ssl(self):
        with patch.dict(os.environ, {**GOOD, "ARROW_SHARED_DB_HOST": "db.example.org"}, clear=True):
            with self.assertRaises(RuntimeError):
                restricted_database_config()

    def test_remote_defaults_to_tls(self):
        env = {k: v for k, v in GOOD.items() if k != "ARROW_SHARED_DB_SSLMODE"}
        env["ARROW_SHARED_DB_HOST"] = "db.example.org"
        with patch.dict(os.environ, env, clear=True):
            self.assertEqual(restricted_database_config()["sslmode"], "verify-full")

    def test_invalid_port(self):
        with patch.dict(os.environ, {**GOOD, "ARROW_SHARED_DB_PORT": "not-a-port"}, clear=True):
            with self.assertRaises(RuntimeError):
                restricted_database_config()


if __name__ == "__main__":
    unittest.main()
