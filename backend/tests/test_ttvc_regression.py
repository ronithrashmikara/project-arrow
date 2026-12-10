"""Regression fixtures derived from the supplied TTVC RE Tool workbook.

The workbook's general/example factors are not approved Sri Lankan factors.
Activities below are synthetic except the explicit laundry model inputs.
Expected kg results come from independently traced workbook formulas.
"""
import unittest
from decimal import Decimal as D

from app.ghg.schemas import EmissionCalculationRequest
from app.ghg.service import EmissionsService


# Scope, activity, input unit, factor value rounded to 8 decimal places,
# factor denominator, expected kg CO2e, workbook formula/source.
CASES = (
    ("diesel", 1, "1", "MWh", "0.07406667", "MJ", "266.64", "GHG Footprint!F8/G8"),
    ("lpg", 1, "1", "GJ", "0.06306667", "MJ", "63.06666666666666", "GHG Footprint!F10/G10"),
    ("grid", 2, "200", "kWh", "0.15898611", "MJ", "114.47", "GHG Footprint!G12/G15; Conversion Tables!G11"),
    ("waste", 3, "500", "kg", "194.35681126", "tonne", "97.178405627692325", "GHG Footprint!F21/G21"),
    ("food", 3, "10", "kg", "31.98841092", "kg", "319.88410920736346", "Food GHG Footprint - purchase!E4/G4"),
    ("laundry_transport", 3, "1300", "km", "0.18370651", "km", "238.81846153846154", "Outsource of Laundry!B5:B9"),
    ("laundry_washing", 3, "382.7394166666666", "kWh", "0.71781327", "kWh", "274.73543139844386", "Outsource of Laundry!G81/C61/B10"),
    ("laundry_drying", 3, "479.4078947368422", "kWh", "0.71781327", "kWh", "344.1253475365318", "Outsource of Laundry!G113/C101/B11"),
)


class TTVCRegressionTests(unittest.TestCase):
    def result(self, case):
        name, scope, amount, unit, factor_value, factor_unit, expected, reference = case
        factor = {
            "factor_code": "TTVC_TEST_" + name.upper(),
            "scope": scope,
            "activity_unit": factor_unit,
            "factor_unit": "kgCO2e/" + factor_unit,
            "factor_value": D(factor_value),
            "version": 1,
            "source_name": "TTVC workbook regression only",
            "source_reference": reference,
        }
        request = EmissionCalculationRequest(
            activity_value=amount, activity_unit=unit, factor_code=factor["factor_code"],
            reporting_date="2019-01-01",
        )
        return EmissionsService(lambda code, day, version: factor).calculate(request)

    def assert_within_one_percent(self, actual, expected):
        self.assertLessEqual(abs(actual - expected) / abs(expected), D("0.01"))

    def test_scope_one_two_three_workbook_cases(self):
        for case in CASES:
            with self.subTest(case=case[0]):
                response = self.result(case)
                self.assert_within_one_percent(response.emissions_kg_co2e, D(case[6]))
                self.assertEqual(response.source_reference, case[7])

    def test_laundry_model_total(self):
        # Laundry is a separate workbook model; do not count it as part of the
        # main GHG Footprint!G23 total (which excludes the separate laundry tab).
        actual = sum(self.result(case).emissions_kg_co2e for case in CASES if case[0].startswith("laundry_"))
        self.assert_within_one_percent(actual, D("857.6792404734372"))

    def test_scope_grouped_reference_totals(self):
        for scope in (1, 2, 3):
            with self.subTest(scope=scope):
                cases = [case for case in CASES if case[1] == scope and not case[0].startswith("laundry_")]
                actual = sum(self.result(case).emissions_kg_co2e for case in cases)
                expected = sum(D(case[6]) for case in cases)
                self.assert_within_one_percent(actual, expected)
