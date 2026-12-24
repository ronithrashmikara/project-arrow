from decimal import Decimal

ALLOWED_UNITS = {
    "grid_electricity": ("kWh", "Scope 2"),
    "diesel_generator": ("L", "Scope 1"),
    "lpg": ("kg", "Scope 1"),
}

def calculate(activity, quantity, unit, factor, scope):
    if activity not in ALLOWED_UNITS:
        raise ValueError("Unknown activity")

    expected_unit, expected_scope = ALLOWED_UNITS[activity]

    if unit != expected_unit:
        raise ValueError("Incorrect unit")

    if scope != expected_scope:
        raise ValueError("Incorrect scope")

    q = Decimal(str(quantity))
    f = Decimal(str(factor))

    if q < 0 or f < 0:
        raise ValueError("Negative values not allowed")

    return q * f


def run_tests():
    assert calculate(
        "grid_electricity", 1000, "kWh", 0.5, "Scope 2"
    ) == Decimal("500")

    assert calculate(
        "lpg", 25, "kg", 3, "Scope 1"
    ) == Decimal("75")

    try:
        calculate(
            "grid_electricity", 1000, "L", 0.5, "Scope 2"
        )
        raise AssertionError("Invalid unit accepted")
    except ValueError:
        pass

    try:
        calculate(
            "lpg", 25, "kg", 3, "Scope 2"
        )
        raise AssertionError("Invalid scope accepted")
    except ValueError:
        pass

    print("PASS: Factor mapping validation tests")


if __name__ == "__main__":
    run_tests()
