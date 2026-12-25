from datetime import date
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field


class EmissionCalculationRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    activity_value: Decimal
    activity_unit: str = Field(min_length=1)
    factor_code: str = Field(min_length=1)
    reporting_date: date = Field(default_factory=date.today)
    factor_version: int | None = Field(default=None, ge=1)


class EmissionCalculationResponse(BaseModel):
    activity_value: Decimal
    converted_activity_value: Decimal
    activity_unit: str
    factor_code: str
    factor_value: Decimal
    factor_unit: str
    factor_version: int
    emissions_kg_co2e: Decimal
    reporting_date: date
    input_activity_unit: str
    factor_id: int | None = None
    source_name: str | None = None
    source_reference: str | None = None
    valid_from: date | None = None
    valid_to: date | None = None
