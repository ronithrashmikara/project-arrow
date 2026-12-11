import unittest
from datetime import date
from decimal import Decimal
from pathlib import Path

from app.classifier.model import predict_category, read_examples
from app.classifier.schemas import ClassificationRequest
from app.classifier.service import SmartClassifier

FIXTURE = Path(__file__).parent / "fixtures" / "classifier_holdout.csv"


def factor(code="GRID", version=1, **overrides):
    return {"id": version, "factor_code": code, "factor_name": code, "scope": 2,
            "category": "electricity", "activity_unit": "kWh", "factor_unit": "kgCO2e/kWh",
            "factor_value": Decimal("0.5"), "status": "APPROVED", "version": version,
            "source_name": "Synthetic test only", "source_reference": "Fixture",
            "valid_from": date(2026, 1, 1), "valid_to": date(2026, 12, 31), **overrides}


class ClassifierTests(unittest.TestCase):
    def request(self, description="CEB electricity monthly bill", unit="kWh"):
        return ClassificationRequest(description=description, activity_unit=unit, reporting_date="2026-06-01")

    def test_synthetic_held_out_examples(self):
        cases = read_examples(FIXTURE)
        correct = accepted = accepted_correct = 0
        for text, expected in cases:
            prediction = predict_category(text)
            correct += prediction["suggested_category"] == expected
            if prediction["category"]:
                accepted += 1
                accepted_correct += prediction["category"] == expected
            if expected == "unknown":
                self.assertIsNone(prediction["category"])
        self.assertGreaterEqual(correct / len(cases), 0.85)
        self.assertGreaterEqual(accepted, 28)
        self.assertEqual(accepted, accepted_correct)

    def test_only_approved_date_unit_scope_and_latest_version(self):
        rows = [factor(), factor(version=2), factor("DRAFT", status="DRAFT"),
                factor("EXPIRED", valid_to=date(2025, 12, 31)), factor("FUTURE", valid_from=date(2027, 1, 1)),
                factor("WRONG_SCOPE", scope=1), factor("WRONG_CATEGORY", category="food"),
                factor("WRONG_UNIT", activity_unit="kg", factor_unit="kgCO2e/kg"),
                factor("INVALID_DENOM", factor_unit="kgCO2e/MJ")]
        prediction = SmartClassifier(lambda: rows).classify(self.request(unit="MJ"))
        self.assertEqual(prediction["category"], "electricity")
        self.assertEqual(prediction["suggested_factor"]["version"], 2)
        self.assertEqual(len(prediction["factor_candidates"]), 1)
        self.assertTrue(prediction["review_required"])

    def test_multiple_candidates_require_selection(self):
        result = SmartClassifier(lambda: [factor(), factor("GRID2", id=2)]).classify(self.request())
        self.assertEqual(len(result["factor_candidates"]), 2)
        self.assertIsNone(result["suggested_factor"])

    def test_unknown_abstains_without_database_read(self):
        def forbidden():
            self.fail("Unknown text should not query the factor library")
        result = SmartClassifier(forbidden).classify(self.request("office stationery purchase", "kg"))
        self.assertIsNone(result["category"])
        self.assertFalse(result["factor_candidates"])

    def test_stationary_default_not_proposed_for_mobile_fuel(self):
        row = factor("IPCC_STATIONARY_DIESEL_AR6", scope=1, category="diesel",
                     activity_unit="MJ", factor_unit="kgCO2e/MJ")
        service = SmartClassifier(lambda: [row])
        self.assertEqual(service.classify(self.request("diesel oil for backup generator", "MJ"))["suggested_factor"]["factor_code"], row["factor_code"])
        result = service.classify(self.request("diesel fuel for vehicle", "MJ"))
        self.assertIsNone(result["suggested_factor"])
        self.assertFalse(result["factor_candidates"])

    def test_broad_scope_three_candidates_need_manual_selection(self):
        row = factor("BEEF", scope=3, category="food", activity_unit="kg", factor_unit="kgCO2e/kg")
        result = SmartClassifier(lambda: [row]).classify(self.request("beef meat supplier", "kg"))
        self.assertEqual(result["category"], "food")
        self.assertEqual(len(result["factor_candidates"]), 1)
        self.assertIsNone(result["suggested_factor"])
