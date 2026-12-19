"""Field extraction and post-processing for bills and receipts."""

from .field_parser import (
    BillFieldParser,
    detect_document_type,
    field_parser,
    resolve_document_type,
)
from .strategies import (
    BillParserStrategy,
    ElectricityBillParser,
    FuelLpgBillParser,
    GenericBillParser,
    WaterBillParser,
)
from .validators import (
    BillValidationError,
    parse_float_safely,
    run_document_validations,
    validate_account_number,
    validate_bill_amount,
    validate_billing_period,
    validate_electricity_units,
    validate_fuel_quantity,
    validate_lpg_quantity,
    validate_water_units,
)

__all__ = [
    "BillFieldParser",
    "BillParserStrategy",
    "ElectricityBillParser",
    "WaterBillParser",
    "FuelLpgBillParser",
    "GenericBillParser",
    "detect_document_type",
    "resolve_document_type",
    "field_parser",
    "BillValidationError",
    "parse_float_safely",
    "run_document_validations",
    "validate_account_number",
    "validate_bill_amount",
    "validate_billing_period",
    "validate_electricity_units",
    "validate_fuel_quantity",
    "validate_lpg_quantity",
    "validate_water_units",
]
