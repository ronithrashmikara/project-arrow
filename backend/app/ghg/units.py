from decimal import Decimal


UNIT_CONVERSIONS = {
    ("Wh", "kWh"): Decimal("0.001"),
    ("kWh", "Wh"): Decimal("1000"),
    ("g", "kg"): Decimal("0.001"),
    ("kg", "g"): Decimal("1000"),
    ("ml", "litre"): Decimal("0.001"),
    ("litre", "ml"): Decimal("1000"),
    ("kWh", "MJ"): Decimal("3.6"),
}


def convert_to_base_unit(value: Decimal, from_unit: str, to_unit: str) -> Decimal:
    if from_unit == to_unit:
        return value
    multiplier = UNIT_CONVERSIONS.get((from_unit, to_unit))
    if multiplier is not None:
        return value * multiplier
    reverse_multiplier = UNIT_CONVERSIONS.get((to_unit, from_unit))
    if reverse_multiplier is not None:
        return value / reverse_multiplier
    raise ValueError(f"Unsupported unit conversion: {from_unit} -> {to_unit}")
