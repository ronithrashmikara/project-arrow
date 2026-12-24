from decimal import Decimal

def mwh_to_kwh(value):
    return Decimal(str(value)) * Decimal("1000")

def cylinders_to_kg(quantity, cylinder_size):
    return Decimal(str(quantity)) * Decimal(str(cylinder_size))

def liters_to_m3(value):
    return Decimal(str(value)) / Decimal("1000")

def calculate_emissions(quantity, factor):
    return Decimal(str(quantity)) * Decimal(str(factor))

def carbon_intensity(total_emissions, guest_nights):
    if guest_nights == 0:
        return None
    return Decimal(str(total_emissions)) / Decimal(str(guest_nights))

def test_conversions():
    assert mwh_to_kwh(2) == Decimal("2000")
    assert cylinders_to_kg(3, 12.5) == Decimal("37.5")
    assert liters_to_m3(1000) == Decimal("1")
    assert calculate_emissions(1000, 0.5) == Decimal("500")
    assert carbon_intensity(500, 0) is None
    assert carbon_intensity(500, 100) == Decimal("5")
    print("PASS: All 6 carbon calculation checks")

if __name__ == "__main__":
    test_conversions()
