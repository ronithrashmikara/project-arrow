"""Small storage contracts belonging to the Admin application layer."""
from collections.abc import Mapping
from contextlib import AbstractContextManager
from typing import Any, Protocol

from app.admin.schemas import HotelCreate, RegistrationVerification

Hotel = Mapping[str, Any]


class HotelReader(Protocol):
    def list_hotels(self) -> list[Hotel]: ...


class HotelChangeSession(Protocol):
    def lock_hotel(self, hotel_id: int) -> Hotel | None: ...
    def update_status(self, hotel_id: int, status: str) -> Hotel | None: ...
    def update_verification(self, hotel_id: int, data: RegistrationVerification) -> Hotel | None: ...


class HotelWriter(Protocol):
    def create_hotel(self, data: HotelCreate) -> Hotel: ...
    def transaction(self) -> AbstractContextManager[HotelChangeSession]: ...
