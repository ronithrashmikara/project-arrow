"""OCR GHG preview HTTP contract tests.

Mocks external Supabase and database boundaries.
Does not claim a real confirmed-bill database round trip.
"""

import os
import unittest
from contextlib import contextmanager
from unittest.mock import patch
from uuid import uuid4

from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.auth.authentication import Identity
from app.main import app


@contextmanager
def fake_cursor():
    yield object()


class OCRGHGHTTPTests(unittest.TestCase):

    def setUp(self):
        self.user_id = str(uuid4())
        self.bill_id = str(uuid4())
        self.path = f"/ghg/ocr-confirmed-preview/{self.bill_id}"

        self.environment = patch.dict(
            os.environ,
            {
                "ARROW_AUTH_MODE": "supabase",
                "ARROW_SHARED_AUTH_ENABLED": "1",
                "ARROW_OCR_GHG_PREVIEW_ENABLED": "1",
            },
        )
        self.environment.start()

        self.auth = patch(
            "app.auth.middleware.validate_access_token",
            return_value=Identity(self.user_id, "aal1"),
        )
        self.auth.start()

        self.assignment = patch(
            "app.auth.middleware.get_shared_assignment",
            return_value={"role": "REPRESENTATIVE"},
        )
        self.assignment.start()

        self.db = patch(
            "app.ghg.routes.shared_rls_cursor",
            side_effect=fake_cursor,
        )
        self.db.start()

        self.client = TestClient(app)
        self.headers = {"Authorization": "Bearer test-token"}

    def tearDown(self):
        self.client.close()
        self.db.stop()
        self.assignment.stop()
        self.auth.stop()
        self.environment.stop()

    def test_anonymous_denied(self):
        response = self.client.get(self.path)
        self.assertEqual(response.status_code, 401)

    def test_representative_preview_success(self):
        expected = {
            "status": "SIMULATION_ONLY",
            "emissions_kg_co2e": "72.7900000000",
            "official_reporting_allowed": False,
        }

        with patch(
            "app.ghg.routes.preview_confirmed_electricity",
            return_value=expected,
        ) as service:
            response = self.client.get(
                self.path,
                headers=self.headers,
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), expected)
        service.assert_called_once()

    def test_unknown_bill_hidden(self):
        with patch(
            "app.ghg.routes.preview_confirmed_electricity",
            side_effect=LookupError("not found"),
        ):
            response = self.client.get(
                self.path,
                headers=self.headers,
            )

        self.assertEqual(response.status_code, 404)

    def test_other_role_denied(self):
        with patch(
            "app.auth.middleware.get_shared_assignment",
            return_value=None,
        ):
            response = self.client.get(
                self.path,
                headers=self.headers,
            )

        self.assertEqual(response.status_code, 403)

    def test_preview_disabled(self):
        os.environ["ARROW_OCR_GHG_PREVIEW_ENABLED"] = "0"

        response = self.client.get(
            self.path,
            headers=self.headers,
        )

        self.assertEqual(response.status_code, 503)

    def test_invalid_bill_id(self):
        response = self.client.get(
            "/ghg/ocr-confirmed-preview/not-a-uuid",
            headers=self.headers,
        )
        self.assertEqual(response.status_code, 422)


if __name__ == "__main__":
    unittest.main()
