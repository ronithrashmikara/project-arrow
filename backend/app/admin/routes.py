from datetime import date

from fastapi import APIRouter, HTTPException

from app.admin.repository import create_hotel, get_all_hotels
from app.admin.reminders import registration_reminders
from app.admin.schemas import HotelCreate, HotelStatusUpdate, RegistrationVerification
from app.admin.service import set_hotel_status, verify_registration

router = APIRouter(prefix="/admin", tags=["Admin"])


@router.post("/hotels")
def register_hotel(hotel: HotelCreate):
    return create_hotel(hotel)


@router.get("/hotels")
def list_hotels():
    return get_all_hotels()


@router.patch("/hotels/{hotel_id}/status")
def change_hotel_status(hotel_id: int, data: HotelStatusUpdate):
    try:
        updated = set_hotel_status(hotel_id, data.status)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    if updated is None:
        raise HTTPException(status_code=404, detail="Hotel not found")
    return updated


@router.patch("/hotels/{hotel_id}/registration-verification")
def set_registration_verification(hotel_id: int, data: RegistrationVerification):
    try:
        hotel = verify_registration(hotel_id, data)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    if hotel is None:
        raise HTTPException(status_code=404, detail="Hotel not found")
    return hotel


@router.get("/reminders")
def list_reminders():
    return registration_reminders(get_all_hotels(), date.today())
