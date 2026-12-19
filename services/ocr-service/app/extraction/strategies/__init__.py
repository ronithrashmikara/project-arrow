"""Bill parser strategies — one focused class per Sri Lankan bill family.

Import direction (never reversed, to avoid circular imports)::

    helpers  <-  base  <-  <strategy modules>  <-  field_parser (facade)
"""

from app.extraction.strategies.base import BillParserStrategy
from app.extraction.strategies.electricity_parser import ElectricityBillParser
from app.extraction.strategies.fuel_lpg_parser import FuelLpgBillParser
from app.extraction.strategies.generic_parser import GenericBillParser
from app.extraction.strategies.helpers import (
    FieldBuilder,
    clean_number_string,
    find_token_for_text,
    strip_commas,
)
from app.extraction.strategies.water_parser import WaterBillParser

__all__ = [
    "BillParserStrategy",
    "ElectricityBillParser",
    "WaterBillParser",
    "FuelLpgBillParser",
    "GenericBillParser",
    "FieldBuilder",
    "clean_number_string",
    "find_token_for_text",
    "strip_commas",
]
