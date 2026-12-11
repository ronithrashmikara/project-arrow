from pydantic import BaseModel, ConfigDict, Field, model_validator


class PeerGroupCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    group_name: str = Field(min_length=1, max_length=150)
    district: str | None = Field(default=None, max_length=100)
    hotel_type: str | None = Field(default=None, max_length=100)
    min_rooms: int | None = Field(default=None, ge=0)
    max_rooms: int | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def check_room_range(self):
        if self.min_rooms is not None and self.max_rooms is not None and self.min_rooms > self.max_rooms:
            raise ValueError("Minimum rooms must not exceed maximum rooms.")
        return self


class PeerGroupStatus(BaseModel):
    is_active: bool


class HotelPeerRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    district: str = Field(min_length=1)
    hotel_type: str = Field(min_length=1)
    room_count: int = Field(ge=0)
