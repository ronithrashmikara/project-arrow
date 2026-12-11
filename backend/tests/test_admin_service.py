import unittest
from contextlib import contextmanager
from datetime import date

from app.admin.schemas import HotelCreate, RegistrationVerification
from app.admin.service import HotelService
from app.peer_groups.service import PeerGroupMatcher


class MemoryHotelStore:
    """Test implementation of the same storage contracts as PostgreSQL."""

    def __init__(self, hotel):
        self.hotel = dict(hotel)
        self.events = []

    def list_hotels(self):
        return [dict(self.hotel)]

    def create_hotel(self, data):
        self.hotel.update(data.model_dump())
        return dict(self.hotel)

    @contextmanager
    def transaction(self):
        before = dict(self.hotel)
        self.events.append("begin")
        try:
            yield self
        except Exception:
            self.hotel = before
            self.events.append("rollback")
            raise
        else:
            self.events.append("commit")

    def lock_hotel(self, hotel_id):
        self.events.append("lock")
        return dict(self.hotel) if hotel_id == self.hotel["id"] else None

    def update_status(self, hotel_id, status):
        self.events.append("write")
        self.hotel["status"] = status
        return dict(self.hotel)

    def update_verification(self, hotel_id, data):
        self.events.append("write")
        self.hotel.update(registration_verification_status=data.status,
                          registration_valid_to=data.valid_to,
                          registration_number=data.registration_number or self.hotel["registration_number"])
        return dict(self.hotel)


class HotelServiceTests(unittest.TestCase):
    def setUp(self):
        self.store = MemoryHotelStore({
            "id": 1, "hotel_name": "Test hotel", "status": "PENDING",
            "registration_number": "TEST-1", "registration_verification_status": "UNVERIFIED",
            "registration_valid_to": None,
        })
        self.service = HotelService(self.store, self.store, lambda: date(2026, 12, 11))

    def test_approval_policy_rolls_back_without_writing(self):
        with self.assertRaisesRegex(ValueError, "manual registration verification"):
            self.service.set_status(1, "APPROVED")
        self.assertEqual(self.store.hotel["status"], "PENDING")
        self.assertEqual(self.store.events, ["begin", "lock", "rollback"])

    def test_valid_approval_locks_and_writes_in_same_transaction(self):
        data = RegistrationVerification(status="VERIFIED", reference="Test", valid_to=date(2027, 1, 1))
        self.service.verify_registration(1, data)
        self.assertEqual(self.store.events, ["begin", "lock", "write", "commit"])
        self.store.events.clear()
        self.assertEqual(self.service.set_status(1, "APPROVED")["status"], "APPROVED")
        self.assertEqual(self.store.events, ["begin", "lock", "write", "commit"])

    def test_missing_hotel_and_no_op_do_not_write(self):
        self.assertIsNone(self.service.set_status(99, "APPROVED"))
        self.assertEqual(self.service.set_status(1, "PENDING")["status"], "PENDING")
        self.assertNotIn("write", self.store.events)

    def test_injected_clock_controls_approval_and_reminders(self):
        self.store.hotel.update(registration_verification_status="VERIFIED",
                                registration_valid_to=date(2026, 12, 10))
        self.assertEqual(self.service.reminders()[0]["severity"], "OVERDUE")
        with self.assertRaisesRegex(ValueError, "expired"):
            self.service.set_status(1, "APPROVED")

    def test_register_and_list_use_storage(self):
        result = self.service.register(HotelCreate(hotel_name="Updated test"))
        self.assertEqual(result["hotel_name"], "Updated test")
        self.assertEqual(self.service.list_hotels()[0]["hotel_name"], "Updated test")

    def test_invalid_verification_does_not_write(self):
        self.store.hotel["registration_number"] = None
        with self.assertRaisesRegex(ValueError, "Registration number is required"):
            self.service.verify_registration(1, RegistrationVerification(status="VERIFIED", reference="Test"))
        self.assertNotIn("write", self.store.events)


class PeerGroupMatcherTests(unittest.TestCase):
    def test_injected_active_group_reader(self):
        group = {"id": 1, "district": "Galle", "hotel_type": "Resort", "min_rooms": 10, "max_rooms": 50}
        matcher = PeerGroupMatcher(lambda: [group])
        self.assertEqual(matcher.match("galle", "resort", 50), group)
        self.assertIsNone(matcher.match("Galle", "Resort", 51))
        self.assertIsNone(PeerGroupMatcher(lambda: []).match("Galle", "Resort", 20))
