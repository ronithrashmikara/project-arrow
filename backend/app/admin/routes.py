from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query

from app.admin.repository import PostgresHotelStore
from app.admin.schemas import HotelCreate, HotelStatusUpdate, RegistrationVerification
from app.admin.service import HotelService

router = APIRouter(prefix="/admin", tags=["Admin"])


def get_hotel_service() -> HotelService:
    store = PostgresHotelStore()
    return HotelService(store, store)


HotelUseCases = Annotated[HotelService, Depends(get_hotel_service)]


@router.post("/hotels")
def register_hotel(hotel: HotelCreate, service: HotelUseCases):
    return service.register(hotel)


@router.get("/hotels")
def list_hotels(service: HotelUseCases):
    return service.list_hotels()


@router.patch("/hotels/{hotel_id}/status")
def change_hotel_status(hotel_id: int, data: HotelStatusUpdate, service: HotelUseCases):
    try:
        updated = service.set_status(hotel_id, data.status)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    if updated is None:
        raise HTTPException(status_code=404, detail="Hotel not found")
    return updated


@router.patch("/hotels/{hotel_id}/registration-verification")
def set_registration_verification(hotel_id: int, data: RegistrationVerification, service: HotelUseCases):
    try:
        hotel = service.verify_registration(hotel_id, data)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    if hotel is None:
        raise HTTPException(status_code=404, detail="Hotel not found")
    return hotel


@router.get("/reminders")
def list_reminders(service: HotelUseCases, window_days: int = Query(30, ge=1, le=90)):
    return service.reminders(window_days)
