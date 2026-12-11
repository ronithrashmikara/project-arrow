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

    def test_development_challenge_abstains_on_ambiguous_and_out_of_domain(self):
        cases = read_examples(FIXTURE.with_name("classifier_challenge.csv"))
        accepted = 0
        for description, label in cases:
            with self.subTest(description=description):
                result = predict_category(description)
                if label == "review":
                    self.assertIsNone(result["category"])
                else:
                    self.assertIn(result["category"], (label, None))
                    accepted += result["category"] == label
        self.assertGreaterEqual(accepted, 7)

    def test_ocr_review_blocks_factor_suggestion(self):
        def forbidden():
            self.fail("Unreviewed OCR must not fetch factors")
        request = self.request()
        request.ocr_needs_review = True
        result = SmartClassifier(forbidden).classify(request)
        self.assertIsNone(result["category"])
        self.assertEqual(result["suggested_category"], "electricity")
        self.assertFalse(result["factor_candidates"])
        self.assertIn("OCR extraction needs review", result["reason"])

    def test_batch_preserves_line_ids_and_reads_approved_factors_once(self):
        from app.classifier.schemas import ClassificationBatch

        batch = ClassificationBatch(items=[
            {"line_id": "line-1", "description": "CEB electricity monthly bill", "activity_unit": "kWh", "reporting_date": "2026-06-01"},
            {"line_id": "line-2", "description": "CEB electricity monthly bill", "activity_unit": "MJ", "reporting_date": "2026-06-01"},
            {"line_id": "line-3", "description": "CEB electricity monthly bill", "activity_unit": "kWh", "ocr_needs_review": True},
        ])
        reads = []
        result = SmartClassifier(lambda: reads.append(1) or [factor()]).classify_batch(batch)
        self.assertEqual([r["line_id"] for r in result["items"]], ["line-1", "line-2", "line-3"])
        self.assertEqual(len(reads), 1)
        self.assertIsNotNone(result["items"][0]["suggested_factor"])
        self.assertIsNotNone(result["items"][1]["suggested_factor"])
        self.assertIsNone(result["items"][2]["suggested_factor"])
        self.assertTrue(result["review_required"])

    def test_batch_rejects_duplicate_and_oversized_input(self):
        from pydantic import ValidationError
        from app.classifier.schemas import ClassificationBatch

        line = {"line_id": "same", "description": "CEB electricity monthly bill", "activity_unit": "kWh"}
        for items in ([], [line, line], [{**line, "line_id": str(i)} for i in range(26)]):
            with self.subTest(count=len(items)), self.assertRaises(ValidationError):
                ClassificationBatch(items=items)
