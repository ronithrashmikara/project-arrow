"""Issue #20 R1 boundary contract. Synthetic catalog and fixed predictor only.

No external calls, local database mutations, model training, or real factors.
Test the actual classifier/guard/matching and calculation service contracts.
"""
import json
import unittest
from datetime import date
from decimal import Decimal

from pydantic import ValidationError

from app.classifier.schemas import ClassificationBatch
from app.classifier.service import SmartClassifier
from app.ghg.schemas import EmissionCalculationRequest
from app.ghg.service import EmissionsService, FactorNotFound

DAY = date(2026, 12, 15)
LINES = [
    ("line-chicken", "Chicken", "kg", "10", "food", 3, "DEMO_CHICKEN", "6"),
    ("line-grid", "CEB electricity monthly bill", "kWh", "2000", "electricity", 2, "DEMO_GRID", "0.5"),
    ("line-diesel", "Stationary generator diesel", "litre", "100", "diesel", 1, "DEMO_DIESEL", "2.7"),
]


def row(line, number, **changes):
    _, description, unit, _, category, scope, code, value = line
    return {
        "id": number, "factor_code": code, "factor_name": description,
        "category": category, "scope": scope, "activity_unit": unit,
        "factor_unit": "kgCO2e/" + unit, "factor_value": Decimal(value),
        "version": 1, "status": "APPROVED",
        "source_name": "Synthetic fixture only", "source_reference": "Issue #20 test",
        "valid_from": date(2026, 1, 1), "valid_to": date(2026, 12, 31),
        **changes,
    }


def catalog():
    return [row(line, i) for i, line in enumerate(LINES, 1)]


def fixed_predictor(description):
    category = next((line[4] for line in LINES if line[1] == description), None)
    # Fixed test scores, not measured model accuracy or confidence.
    return {"category": category, "suggested_category": category or "unknown",
            "confidence": 0.93, "margin": 0.7, "guard_reason": None,
            "alternatives": []}


def line_request(line, **changes):
    return {"line_id": line[0], "description": line[1], "activity_unit": line[2],
            "reporting_date": DAY, "ocr_needs_review": False, **changes}


def lookup(rows):
    # Emulate repository's APPROVED + date + version query in memory.
    def resolve(code, day, version):
        valid = [r for r in rows if r["factor_code"] == code
                 and r["status"] == "APPROVED"
                 and (not r["valid_from"] or r["valid_from"] <= day)
                 and (not r["valid_to"] or day <= r["valid_to"])
                 and (version is None or r["version"] == version)]
        return max(valid, key=lambda r: r["version"], default=None)
    return resolve


def calculate(service, candidate, activity):
    return service.calculate(EmissionCalculationRequest(
        activity_value=Decimal(activity[3]), activity_unit=activity[2],
        factor_code=candidate["factor_code"], factor_version=candidate["version"],
        reporting_date=DAY))


class UnifiedDataContractR1Tests(unittest.TestCase):
    def test_three_examples_reordered_by_line_id(self):
        rows = catalog()
        # Gateway retains original amounts by line ID, not by response position.
        source = {line[0]: line for line in LINES}
        service = SmartClassifier(lambda: rows, predictor=fixed_predictor)
        batch = service.classify_batch(ClassificationBatch(
            items=[line_request(line) for line in reversed(LINES)]))
        expected = {"line-chicken": Decimal("60"), "line-grid": Decimal("1000"),
                    "line-diesel": Decimal("270")}
        self.assertEqual(set(source), {item["line_id"] for item in batch["items"]})
        calc = EmissionsService(lookup(rows))
        total = Decimal("0")
        for prediction in reversed(batch["items"]):
            line = source[prediction["line_id"]]
            self.assertEqual(prediction["category"], line[4])
            self.assertEqual(prediction["scope"], line[5])
            self.assertTrue(prediction["review_required"])
            self.assertEqual(len(prediction["factor_candidates"]), 1)
            candidate = prediction["factor_candidates"][0]
            if line[4] == "food":
                self.assertIsNone(prediction["suggested_factor"])
            # Simulated explicit human selection for ALL three items.
            self.assertEqual(candidate["factor_code"], line[6])
            result = calculate(calc, candidate, line)
            self.assertEqual(result.emissions_kg_co2e, expected[line[0]])
            self.assertEqual(result.factor_id, candidate["id"])
            self.assertEqual(result.factor_version, candidate["version"])
            self.assertEqual(result.source_name, "Synthetic fixture only")
            total += result.emissions_kg_co2e
        self.assertEqual(total, Decimal("1330"))

    def test_unreviewed_and_ambiguous_lines_get_no_factor(self):
        service = SmartClassifier(lambda: self.fail("Must not read factors"),
                                  predictor=fixed_predictor)
        batch = service.classify_batch(ClassificationBatch(items=[
            line_request(LINES[0], ocr_needs_review=True),
            line_request(LINES[1], line_id="unknown", description="office stationery"),
        ]))
        for item in batch["items"]:
            self.assertIsNone(item["category"])
            self.assertIsNone(item["suggested_factor"])
            self.assertEqual(item["factor_candidates"], [])
            self.assertTrue(item["review_required"])

    def test_unapproved_expired_and_incompatible_candidates(self):
        line = LINES[1]
        rows = [row(line, 10, status="DRAFT"),
                row(line, 11, valid_to=date(2025, 12, 31)),
                row(line, 12, activity_unit="kg", factor_unit="kgCO2e/kg")]
        result = SmartClassifier(lambda: rows, predictor=fixed_predictor).classify_batch(
            ClassificationBatch(items=[line_request(line)]))["items"][0]
        self.assertEqual(result["category"], "electricity")
        self.assertEqual(result["factor_candidates"], [])
        self.assertTrue(result["review_required"])
        for excluded in rows[:2]:
            with self.assertRaises(FactorNotFound):
                calculate(EmissionsService(lookup([excluded])), excluded, line)
        with self.assertRaises(ValueError):
            calculate(EmissionsService(lookup([rows[2]])), rows[2], line)

    def test_exact_factor_version_and_missing_version(self):
        line = LINES[1]
        first = row(line, 1)
        second = row(line, 2, version=2, factor_value=Decimal("0.6"))
        service = EmissionsService(lookup([first, second]))
        self.assertEqual(calculate(service, first, line).emissions_kg_co2e, Decimal("1000"))
        self.assertEqual(calculate(service, second, line).emissions_kg_co2e, Decimal("1200"))
        with self.assertRaises(FactorNotFound):
            calculate(service, {**first, "version": 9}, line)

    def test_duplicate_ids_rejected_but_distinct_identical_lines_allowed(self):
        item = line_request(LINES[0])
        with self.assertRaises(ValidationError):
            ClassificationBatch(items=[item, item])
        batch = ClassificationBatch(items=[item, {**item, "line_id": "another-chicken"}])
        result = SmartClassifier(catalog, predictor=fixed_predictor).classify_batch(batch)
        self.assertEqual([r["line_id"] for r in result["items"]], ["line-chicken", "another-chicken"])

    def test_unsupported_currency_and_negative_amount(self):
        candidate = catalog()[0]
        calc = EmissionsService(lookup([candidate]))
        for value, unit in [("1000", "LKR"), ("-1", "kg")]:
            with self.subTest(unit=unit, value=value), self.assertRaises(ValueError):
                calc.calculate(EmissionCalculationRequest(
                    activity_value=Decimal(value), activity_unit=unit,
                    factor_code=candidate["factor_code"], factor_version=1,
                    reporting_date=DAY))


def synthetic_trace():
    """Output native classifier + native calculation traces, never persisted."""
    service = SmartClassifier(catalog, predictor=fixed_predictor)
    batch = ClassificationBatch(items=[line_request(line) for line in LINES] +
        [line_request(LINES[0], line_id="line-awaiting-review", ocr_needs_review=True)])
    outputs = service.classify_batch(batch)["items"]
    matching = {row["line_id"]: row for row in outputs}
    calc = EmissionsService(lookup(catalog()))
    confirmed = []
    for line in LINES:
        classification = matching[line[0]]
        candidate = classification["factor_candidates"][0]
        confirmed.append({"line_id": line[0], "category": line[4], "scope": line[5],
                          "selection": "SIMULATED_REVIEW_ONLY",
                          "classification": classification,
                          "calculation": calculate(calc, candidate, line).model_dump(mode="json")})
    return {"fixture_only": True, "model_scores": "fixed test predictor, not live scores",
            "factor_lookup": "in-memory synthetic catalog; no real database",
            "persisted": False, "calculated_lines": confirmed,
            "unresolved_line": matching["line-awaiting-review"],
            "total_kg_co2e": "1330", "verified_inventory": False}


if __name__ == "__main__":
    unittest.main()
