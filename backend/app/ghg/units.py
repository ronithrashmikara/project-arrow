from decimal import Decimal


# Every multiplier describes one unit in its dimension's common base:
# MJ for energy, kg for mass and litre for volume. This supports conversions
# between any pair in a dimension without chains or premature rounding.
UNIT_SCALES = {
    "Wh": ("energy", Decimal("0.0036")),
    "kWh": ("energy", Decimal("3.6")),
    "MWh": ("energy", Decimal("3600")),
    "MJ": ("energy", Decimal("1")),
    "GJ": ("energy", Decimal("1000")),
    "g": ("mass", Decimal("0.001")),
    "kg": ("mass", Decimal("1")),
    "tonne": ("mass", Decimal("1000")),
    "tonnes": ("mass", Decimal("1000")),
    "metric tonnes": ("mass", Decimal("1000")),
    "litre": ("volume", Decimal("1")),
    "ml": ("volume", Decimal("0.001")),
}


def convert_to_base_unit(value: Decimal, from_unit: str, to_unit: str) -> Decimal:
    if from_unit == to_unit:
        return value
    source = UNIT_SCALES.get(from_unit)
    target = UNIT_SCALES.get(to_unit)
    if source is not None and target is not None and source[0] == target[0]:
        return value * source[1] / target[1]
    raise ValueError(f"Unsupported unit conversion: {from_unit} -> {to_unit}")
