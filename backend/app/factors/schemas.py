from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class FactorCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    factor_code: str = Field(min_length=1, max_length=100)
    factor_name: str = Field(min_length=1, max_length=255)
    scope: Literal[1, 2, 3]
    category: str = Field(min_length=1, max_length=100)
    activity_unit: str = Field(min_length=1, max_length=50)
    factor_unit: str = Field(min_length=1, max_length=100)
    factor_value: Decimal = Field(ge=0, max_digits=18, decimal_places=8)
    source_name: str = Field(min_length=1)
    source_reference: str | None = None
    version: int = Field(default=1, ge=1)
    valid_from: date | None = None
    valid_to: date | None = None
    status: Literal["DRAFT", "APPROVED", "INACTIVE"] = "DRAFT"

    @model_validator(mode="after")
    def check_dates(self):
        if self.valid_from and self.valid_to and self.valid_from > self.valid_to:
            raise ValueError("Valid from must be on or before valid to.")
        return self


class FactorUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    factor_name: str | None = Field(default=None, min_length=1, max_length=255)
    category: str | None = Field(default=None, min_length=1, max_length=100)
    factor_value: Decimal | None = Field(default=None, ge=0, max_digits=18, decimal_places=8)
    source_name: str | None = Field(default=None, min_length=1)
    source_reference: str | None = None
    valid_from: date | None = None
    valid_to: date | None = None
    status: Literal["DRAFT", "APPROVED", "INACTIVE"] | None = None
