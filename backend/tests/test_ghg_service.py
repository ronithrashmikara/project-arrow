import unittest
from datetime import date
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
            "id": 95,
            "source_name": "Test source",
            "source_reference": "Test reference",
            "valid_from": date(2026, 1, 1),
            "valid_to": None,
        }
        return EmissionsService(lambda code, reporting_date, version: factor if code == "GRID_TEST" else None)

    def test_converts_mj_to_kwh_and_preserves_factor_version(self):
        result = self.service().calculate(self.request("360", "MJ"))
        self.assertEqual(result.converted_activity_value, Decimal("100"))
        self.assertEqual(result.emissions_kg_co2e, Decimal("50"))
        self.assertEqual(result.factor_version, 2)

    def test_passes_reporting_date_version_and_returns_trace(self):
        seen = []
        service = self.service()
        original_lookup = service.lookup_factor

        def lookup(code, reporting_date, version):
            seen.append((code, reporting_date, version))
            return original_lookup(code, reporting_date, version)

        service.lookup_factor = lookup
        request = EmissionCalculationRequest(
            activity_value="360", activity_unit="MJ", factor_code="GRID_TEST",
            reporting_date=date(2026, 5, 1), factor_version=2,
        )
        result = service.calculate(request)
        self.assertEqual(seen, [("GRID_TEST", date(2026, 5, 1), 2)])
        self.assertEqual(result.reporting_date, request.reporting_date)
        self.assertEqual(result.input_activity_unit, "MJ")
        self.assertEqual(result.factor_id, 95)
        self.assertEqual(result.source_reference, "Test reference")
        self.assertEqual(result.valid_from, date(2026, 1, 1))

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
            EmissionsService(lambda code, reporting_date, version: None).calculate(self.request())

    def test_energy_and_mass_unit_pairs(self):
        from app.ghg.units import convert_to_base_unit

        for value, source, target, expected in (
            ("1", "MWh", "kWh", "1000"),
            ("1", "GJ", "MJ", "1000"),
            ("500", "kg", "tonne", "0.5"),
            ("2", "metric tonnes", "kg", "2000"),
            ("1", "tonne", "g", "1000000"),
            ("1000", "Wh", "kWh", "1"),
            ("1000", "ml", "litre", "1"),
        ):
            with self.subTest(source=source, target=target):
                self.assertEqual(convert_to_base_unit(Decimal(value), source, target), Decimal(expected))
