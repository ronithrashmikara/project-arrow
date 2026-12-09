from decimal import Decimal

from pydantic import BaseModel, Field


class EmissionCalculationRequest(BaseModel):
    activity_value: Decimal
    activity_unit: str = Field(min_length=1)
    factor_code: str = Field(min_length=1)


class EmissionCalculationResponse(BaseModel):
    activity_value: Decimal
    converted_activity_value: Decimal
    activity_unit: str
    factor_code: str
    factor_value: Decimal
    factor_unit: str
    factor_version: int
    emissions_kg_co2e: Decimal
