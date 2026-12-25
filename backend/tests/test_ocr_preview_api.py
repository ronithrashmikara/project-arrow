import time
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app
from app.auth.authentication import Identity
from app.classifier.routes import get_classifier

ADMIN_ID = "10000000-0000-0000-0000-000000000001"


class FakeClassifier:
    def classify(self, request):
        assert request.ocr_needs_review is True
        return {
            "category": None,
            "factor_candidates": [],
            "review_required": True,
            "reason": "OCR needs human confirmation."
        }


class OCRPreviewAPITests(unittest.TestCase):

    def setUp(self):
        app.dependency_overrides[get_classifier] = lambda: FakeClassifier()
        self.client = TestClient(app)

    def tearDown(self):
        app.dependency_overrides.pop(get_classifier, None)

    def payload(self, unit="kWh"):
        return {
            "reporting_date": "2026-12-01",
            "draft": {
                "document_id": "synthetic-electricity-test",
                "status": "pending_review",
                "document_type": "electricity_bill",
                "fields": {
                    "units_kwh": {
                        "normalized_value": 125,
                        "unit": unit,
                        "needs_review": False
                    }
                }
            }
        }

    def send_as(self, role, payload=None):
        if payload is None:
            payload = self.payload()

        identity = Identity(
            ADMIN_ID,
            "aal2" if role == "ADMIN" else "aal1",
            mfa_verified_at=int(time.time()) if role == "ADMIN" else None
        )

        with (
            patch("app.auth.middleware.auth_mode", return_value="supabase"),
            patch("app.auth.middleware.validate_access_token", return_value=identity),
            patch(
                "app.auth.middleware.get_user_role",
                return_value={"role": role, "hotel_id": None}
            )
        ):
            return self.client.post(
                "/classifier/ocr-preview",
                headers={"Authorization": "Bearer synthetic-test-token"},
                json=payload
            )

    def test_anonymous_access_denied(self):
        with patch("app.auth.middleware.auth_mode", return_value="supabase"):
            response = self.client.post(
                "/classifier/ocr-preview",
                json=self.payload()
            )
        self.assertEqual(response.status_code, 401)

    def test_representative_can_preview(self):
        response = self.send_as("REPRESENTATIVE")
        self.assertEqual(response.status_code, 200, response.text)
        result = response.json()
        self.assertTrue(result["review_required"])
        self.assertFalse(result["approved"])
        self.assertFalse(result["persisted"])
        self.assertIsNone(result["classification"]["category"])

    def test_owner_cannot_use_preview(self):
        response = self.send_as("OWNER")
        self.assertEqual(response.status_code, 403)

    def test_invalid_ocr_unit_rejected(self):
        response = self.send_as(
            "REPRESENTATIVE",
            self.payload(unit="LKR")
        )
        self.assertEqual(response.status_code, 422)


if __name__ == "__main__":
    unittest.main()
