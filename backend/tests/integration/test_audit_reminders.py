import os
import unittest
from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

from fastapi.testclient import TestClient

from app.main import app


@unittest.skipUnless(
    os.getenv("ARROW_TEST_DATABASE") == "1" and os.getenv("DB_NAME", "").startswith("arrow_test_"),
    "Requires an isolated arrow_test_* database.",
)
class AuditReminderTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app, client=("127.0.0.1", 12345))

    def test_audit_filters_pages_and_bounds(self):
        hotel = self.client.post("/admin/hotels", json={
            "hotel_name": f"Audit page {uuid4().hex}", "registration_number": "CI-ONLY",
        })
        self.assertEqual(hotel.status_code, 200, hotel.text)
        today = datetime.now(timezone.utc).date().isoformat()
        filters = {"action": "HOTEL_REGISTERED", "entity_type": "HOTEL",
                   "from_date": today, "to_date": today, "limit": 1}
        result = self.client.get("/audit/page", params=filters)
        self.assertEqual(result.status_code, 200, result.text)
        body = result.json()
        self.assertGreaterEqual(body["total"], 1)
        self.assertEqual(len(body["items"]), 1)
        self.assertEqual(body["items"][0]["action"], "HOTEL_REGISTERED")
        next_page = self.client.get("/audit/page", params={**filters, "offset": 1}).json()
        self.assertEqual(next_page["total"], body["total"])
        self.assertNotIn(body["items"][0]["id"], [item["id"] for item in next_page["items"]])
        empty = self.client.get("/audit/page", params={"search": uuid4().hex}).json()
        self.assertEqual(empty["total"], 0)
        self.assertEqual(empty["items"], [])
        self.assertEqual(self.client.get("/audit/page?limit=101").status_code, 422)
        self.assertEqual(self.client.get("/audit/page?offset=-1").status_code, 422)
        self.assertEqual(self.client.get("/audit/page?from_date=2026-12-31&to_date=2026-01-01").status_code, 400)

    def test_reminder_windows_and_resolution(self):
        hotel = self.client.post("/admin/hotels", json={
            "hotel_name": f"Reminder window {uuid4().hex}", "registration_number": "CI-ONLY",
        })
        self.assertEqual(hotel.status_code, 200, hotel.text)
        hotel_id = hotel.json()["id"]
        def reminders(window):
            response = self.client.get("/admin/reminders", params={"window_days": window})
            self.assertEqual(response.status_code, 200, response.text)
            return [item for item in response.json() if item["hotel_id"] == hotel_id]
        self.assertEqual(reminders(7)[0]["severity"], "ACTION")
        def verify(days):
            result = self.client.patch(f"/admin/hotels/{hotel_id}/registration-verification", json={
                "status": "VERIFIED", "reference": "Test fixture",
                "valid_to": (date.today() + timedelta(days=days)).isoformat(),
            })
            self.assertEqual(result.status_code, 200, result.text)
        verify(10)
        self.assertEqual(reminders(7), [])
        self.assertEqual(reminders(30)[0]["days_remaining"], 10)
        verify(120)
        self.assertEqual(reminders(90), [])
        self.assertEqual(self.client.get("/admin/reminders?window_days=91").status_code, 422)
