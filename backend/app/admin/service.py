from contextlib import closing
from datetime import date

from psycopg2.extras import RealDictCursor

from app.admin.repository import lock_hotel, update_hotel_status, update_registration_verification
from app.common.database import get_connection

HOTEL_STATUSES = {"PENDING", "APPROVED", "REJECTED", "SUSPENDED"}


def check_eligible_for_approval(hotel, today: date):
    if not (hotel["registration_number"] or "").strip():
        raise ValueError("Enter an SLTDA registration number before approving the hotel.")
    if hotel["registration_verification_status"] != "VERIFIED":
        raise ValueError("Complete the manual registration verification before approving the hotel.")
    if hotel["registration_valid_to"] and hotel["registration_valid_to"] < today:
        raise ValueError("Registration has expired. Verify the renewed registration first.")


def set_hotel_status(hotel_id: int, status: str):
    if status not in HOTEL_STATUSES:
        raise ValueError("Invalid hotel status")

    with closing(get_connection()) as connection:
        with connection, connection.cursor(cursor_factory=RealDictCursor) as cursor:
            hotel = lock_hotel(cursor, hotel_id)
            if hotel is None:
                return None
            if status == hotel["status"]:
                return hotel
            if status == "APPROVED":
                check_eligible_for_approval(hotel, date.today())
            return update_hotel_status(cursor, hotel_id, status)


def verify_registration(hotel_id: int, data):
    with closing(get_connection()) as connection:
        with connection, connection.cursor(cursor_factory=RealDictCursor) as cursor:
            hotel = lock_hotel(cursor, hotel_id)
            if hotel is None:
                return None
            number = data.registration_number or hotel["registration_number"] or ""
            if data.status == "VERIFIED" and not number.strip():
                raise ValueError("Registration number is required for a successful verification.")
            return update_registration_verification(cursor, hotel_id, data)
