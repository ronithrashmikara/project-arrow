from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class HotelCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    hotel_name: str = Field(min_length=1, max_length=255)
    registration_number: str | None = Field(default=None, max_length=100)
    district: str | None = Field(default=None, max_length=100)
    email: str | None = Field(default=None, max_length=255)
    phone: str | None = Field(default=None, max_length=50)


class HotelStatusUpdate(BaseModel):
    status: str


class RegistrationVerification(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    status: Literal["VERIFIED", "FAILED"]
    registration_number: str | None = Field(default=None, max_length=100)
    reference: str = Field(min_length=1, max_length=500)
    valid_to: date | None = None
