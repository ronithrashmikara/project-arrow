import unittest
from decimal import Decimal

from app.ghg.schemas import EmissionCalculationRequest
from app.ghg.service import EmissionsService, FactorNotFound


class EmissionsServiceTests(unittest.TestCase):
    def request(self, quantity="100", unit="kWh"):
        return EmissionCalculationRequest(
            activity_value=quantity, activity_unit=unit, factor_code="GRID_TEST"
        )

    def service(self, value="0.5", activity_unit="kWh", factor_unit="kgCO2e/kWh"):
        factor = {
            "factor_code": "GRID_TEST",
            "activity_unit": activity_unit,
            "factor_value": Decimal(value),
            "factor_unit": factor_unit,
            "version": 2,
        }
        return EmissionsService(lambda code: factor if code == "GRID_TEST" else None)

    def test_converts_mj_to_kwh_and_preserves_factor_version(self):
        result = self.service().calculate(self.request("360", "MJ"))
        self.assertEqual(result.converted_activity_value, Decimal("100"))
        self.assertEqual(result.emissions_kg_co2e, Decimal("50"))
        self.assertEqual(result.factor_version, 2)

    def test_converts_tonnes_to_kg_with_mj_factor(self):
        result = self.service("0.0001", "MJ", "tCO2e/MJ").calculate(self.request())
        self.assertEqual(result.converted_activity_value, Decimal("360"))
        self.assertEqual(result.emissions_kg_co2e, Decimal("36"))

    def test_zero_and_negative_quantities(self):
        self.assertEqual(
            self.service().calculate(self.request("0")).emissions_kg_co2e,
            Decimal("0"),
        )
        with self.assertRaisesRegex(ValueError, "cannot be negative"):
            self.service().calculate(self.request("-1"))

    def test_rejects_invalid_factor_units(self):
        with self.assertRaisesRegex(ValueError, "Unsupported factor unit"):
            self.service(factor_unit="kgCO2e/MJ").calculate(self.request())

    def test_rejects_incompatible_activity_units(self):
        with self.assertRaisesRegex(ValueError, "Unsupported unit conversion"):
            self.service().calculate(self.request("100", "litre"))

    def test_requires_an_approved_factor(self):
        with self.assertRaises(FactorNotFound):
            EmissionsService(lambda code: None).calculate(self.request())
