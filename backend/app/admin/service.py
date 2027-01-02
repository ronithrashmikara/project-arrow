from collections.abc import Callable
from datetime import date

from app.admin.ports import HotelReader, HotelWriter
from app.admin.reminders import registration_reminders
from app.admin.schemas import HotelCreate, RegistrationVerification

HOTEL_STATUSES = {"PENDING", "APPROVED", "REJECTED", "SUSPENDED"}


def check_eligible_for_approval(hotel, today: date):
    if not (hotel["registration_number"] or "").strip():
        raise ValueError("Enter an SLTDA registration number before approving the hotel.")
    if hotel["registration_verification_status"] != "VERIFIED":
        raise ValueError("Complete the manual registration verification before approving the hotel.")
    if hotel["registration_valid_to"] and hotel["registration_valid_to"] < today:
        raise ValueError("Registration has expired. Verify the renewed registration first.")


class HotelService:
    """Admin use cases; independent of FastAPI, PostgreSQL and cursor objects."""

    def __init__(self, reader: HotelReader, writer: HotelWriter, today: Callable[[], date] = date.today):
        self.reader = reader
        self.writer = writer
        self.today = today

    def register(self, data: HotelCreate):
        return self.writer.create_hotel(data)

    def list_hotels(self):
        return self.reader.list_hotels()

    def reminders(self, window_days: int = 30):
        return registration_reminders(self.reader.list_hotels(), self.today(), window_days)

    def set_status(self, hotel_id: int, status: str):
        if status not in HOTEL_STATUSES:
            raise ValueError("Invalid hotel status")
        with self.writer.transaction() as change:
            hotel = change.lock_hotel(hotel_id)
            if hotel is None:
                return None
            if status == hotel["status"]:
                return hotel
            if status == "APPROVED":
                check_eligible_for_approval(hotel, self.today())
            return change.update_status(hotel_id, status)

    def verify_registration(self, hotel_id: int, data: RegistrationVerification):
        with self.writer.transaction() as change:
            hotel = change.lock_hotel(hotel_id)
            if hotel is None:
                return None
            number = data.registration_number or hotel["registration_number"] or ""
            if data.status == "VERIFIED" and not number.strip():
                raise ValueError("Registration number is required for a successful verification.")
            return change.update_verification(hotel_id, data)
