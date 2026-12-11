import unittest
from datetime import date

from app.admin.reminders import registration_reminders
from app.admin.service import check_eligible_for_approval


class RegistrationWorkflowTests(unittest.TestCase):
    today = date(2026, 12, 10)

    def hotel(self, verification="VERIFIED", expiry=None, status="PENDING", number="TEST-01"):
        return {
            "id": 1,
            "hotel_name": "Synthetic hotel",
            "status": status,
            "registration_number": number,
            "registration_verification_status": verification,
            "registration_valid_to": expiry,
        }

    def test_approval_requires_verified_registration(self):
        for hotel in (
            self.hotel(number=None),
            self.hotel(verification="UNVERIFIED"),
            self.hotel(verification="FAILED"),
            self.hotel(expiry=date(2026, 12, 9)),
        ):
            with self.subTest(hotel=hotel), self.assertRaises(ValueError):
                check_eligible_for_approval(hotel, self.today)

    def test_approval_accepts_registration_valid_through_today(self):
        check_eligible_for_approval(self.hotel(expiry=self.today), self.today)

    def test_reminders_for_unverified_and_expired_registration(self):
        self.assertEqual(
            registration_reminders([self.hotel(verification="FAILED")], self.today)[0]["severity"], "ACTION"
        )
        self.assertEqual(
            registration_reminders([self.hotel(expiry=date(2026, 12, 9))], self.today)[0]["severity"], "OVERDUE"
        )

    def test_reminder_window_and_inactive_hotel(self):
        self.assertEqual(
            registration_reminders([self.hotel(expiry=date(2027, 1, 9))], self.today)[0]["severity"], "UPCOMING"
        )
        self.assertEqual(registration_reminders([self.hotel(expiry=date(2027, 1, 10))], self.today), [])
        self.assertEqual(registration_reminders([self.hotel(verification="FAILED", status="REJECTED")], self.today), [])

    def test_custom_reminder_window_and_days_remaining(self):
        hotel = self.hotel(expiry=date(2026, 12, 20))
        self.assertEqual(registration_reminders([hotel], self.today, 7), [])
        self.assertEqual(registration_reminders([hotel], self.today, 10)[0]["days_remaining"], 10)
        overdue = self.hotel(expiry=date(2026, 12, 5))
        self.assertEqual(registration_reminders([overdue], self.today, 1)[0]["days_remaining"], -5)
        self.assertEqual(registration_reminders([self.hotel(expiry=self.today)], self.today)[0]["days_remaining"], 0)
