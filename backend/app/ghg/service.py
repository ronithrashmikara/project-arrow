from collections.abc import Callable, Mapping
from datetime import date
from decimal import Decimal
from typing import Any

from app.ghg.engine import calculate_emissions
from app.ghg.schemas import EmissionCalculationRequest, EmissionCalculationResponse
from app.ghg.units import convert_to_base_unit

FactorLookup = Callable[[str, date, int | None], Mapping[str, Any] | None]
EMISSION_MASS_TO_KG = {
    "kgco2e": Decimal("1"),
    "tco2e": Decimal("1000"),
    "gco2e": Decimal("0.001"),
}


class FactorNotFound(LookupError):
    pass


class EmissionsService:
    def __init__(self, lookup_factor: FactorLookup):
        self.lookup_factor = lookup_factor

    def calculate(self, request: EmissionCalculationRequest) -> EmissionCalculationResponse:
        factor = self.lookup_factor(request.factor_code, request.reporting_date, request.factor_version)
        if factor is None:
            raise FactorNotFound("No approved emission factor matches the reporting date and requested version")

        target_unit = factor["activity_unit"]
        factor_unit = factor["factor_unit"]
        mass_unit, _, denominator = factor_unit.partition("/")
        normalized_mass = mass_unit.replace("₂", "2").replace(" ", "").casefold()
        if normalized_mass not in EMISSION_MASS_TO_KG or denominator.strip() != target_unit:
            raise ValueError(f"Unsupported factor unit: {factor_unit} for {target_unit}")

        converted = convert_to_base_unit(
            request.activity_value, request.activity_unit, target_unit
        )
        emissions = calculate_emissions(converted, factor["factor_value"])

        return EmissionCalculationResponse(
            activity_value=request.activity_value,
            converted_activity_value=converted,
            activity_unit=target_unit,
            factor_code=factor["factor_code"],
            factor_value=factor["factor_value"],
            factor_unit=factor_unit,
            factor_version=factor["version"],
            emissions_kg_co2e=emissions * EMISSION_MASS_TO_KG[normalized_mass],
            reporting_date=request.reporting_date,
            input_activity_unit=request.activity_unit,
            factor_id=factor.get("id"),
            source_name=factor.get("source_name"),
            source_reference=factor.get("source_reference"),
            valid_from=factor.get("valid_from"),
            valid_to=factor.get("valid_to"),
        )
