"""Suggest a category and compatible factor candidates; never persist or approve."""
from collections.abc import Callable, Iterable, Mapping
from decimal import Decimal
import re
from typing import Any

from app.classifier.model import MODEL_VERSION, predict_category
from app.classifier.activity_evidence import guarded_prediction
from app.classifier.schemas import ClassificationRequest, ClassificationBatch
from app.classifier.item_matching import compatible_identity, fuel_identity, SPECIFIC_FUELS
from app.ghg.units import convert_to_base_unit

SCOPES = {"fuel": 1, "electricity": 2, "diesel": 1, "petrol": 1, "lpg": 1, "kerosene": 1,
          "food": 3, "waste": 3, "laundry": 3, "water": 3}
CATEGORY_ALIASES = {
    "grid electricity": "electricity", "diesel fuel": "diesel", "gasoline": "petrol",
    "petrol fuel": "petrol", "cooking gas": "lpg", "food purchases": "food",
    "solid waste": "waste", "outsourced laundry": "laundry", "water supply": "water",
}


def category_key(value):
    key = " ".join(str(value).replace("_", " ").strip().casefold().split())
    return CATEGORY_ALIASES.get(key, key)


def matching_factors(rows, category, request):
    matches = {}
    for row in rows:
        row_category = category_key(row["category"])
        if row["status"] != "APPROVED" or row["scope"] != SCOPES.get(category):
            continue
        # Generic fuel rows may serve a specific liquid/gas category only when
        # their explicit item identity also matches; never a category-only fallback.
        if row_category != category and not (row_category == "fuel" and category in SPECIFIC_FUELS):
            continue
        if not compatible_identity(category, row, request.description):
            continue
        if row.get("valid_from") and request.reporting_date < row["valid_from"]:
            continue
        if row.get("valid_to") and request.reporting_date > row["valid_to"]:
            continue
        mass, _, denominator = row["factor_unit"].partition("/")
        if mass.replace("₂", "2").replace(" ", "").casefold() not in {"kgco2e", "tco2e", "gco2e"} or denominator.strip() != row["activity_unit"]:
            continue
        try:
            convert_to_base_unit(Decimal("1"), request.activity_unit, row["activity_unit"])
        except ValueError:
            continue
        code = row["factor_code"]
        # Stationary factors cannot be offered solely because the fuel matches.
        description = request.description.casefold()
        if "STATIONARY" in code.upper() or "stationary" in str(row.get("factor_name", "")).casefold():
            if re.search(r"\b(vehicle|car|truck|bus|motorcycle|transport)\b", description):
                continue
            if not re.search(r"\b(generator|genset|boiler|kitchen|cooking|stove|lamp|heater|stationary|cylinder)\b", description):
                continue
        if code not in matches or row["version"] > matches[code]["version"]:
            matches[code] = row
    fields = ("id", "factor_code", "factor_name", "version", "factor_value", "factor_unit",
              "activity_unit", "scope", "source_name", "source_reference", "valid_from", "valid_to")
    return [{key: row.get(key) for key in fields} for _, row in sorted(matches.items())]


class SmartClassifier:
    def __init__(self, read_approved_factors: Callable[[], Iterable[Mapping[str, Any]]], predictor=predict_category):
        self.read_approved_factors = read_approved_factors
        self.predictor = predictor

    def classify(self, request: ClassificationRequest):
        prediction = guarded_prediction(request.description, self.predictor)
        category = prediction["category"] if not request.ocr_needs_review else None
        prediction = {**prediction, "category": category}
        candidates = matching_factors(self.read_approved_factors(), category, request) if category else []
        # The model cannot infer actual combustion equipment or lifecycle boundaries.
        # Even a unique candidate is a suggestion for human confirmation only.
        suggested = candidates[0] if len(candidates) == 1 and category not in {"food", "fuel", "waste", "laundry", "water"} else None
        if request.ocr_needs_review:
            reason = "OCR extraction needs review. Confirm the activity value, unit and description before requesting factors."
        elif not category:
            reason = prediction.get("guard_reason") or "Low confidence or unknown item. Select a category manually."
        elif not candidates:
            reason = "No approved compatible factor for that category, unit and reporting date."
        elif len(candidates) > 1:
            reason = "Multiple compatible factors. Review source and select the appropriate one."
        elif suggested is None:
            reason = "Review the candidate manually: category and item match do not establish the activity scope or calculation boundary."
        else:
            reason = "One compatible factor found. Confirm source, scope and applicability before use."
        return {
            **prediction,
            "model_version": MODEL_VERSION,
            "scope": SCOPES.get(category),
            "reporting_date": request.reporting_date,
            "activity_unit": request.activity_unit,
            "factor_candidates": candidates,
            "suggested_factor": suggested,
            "review_required": True,
            "reason": reason,
        }


    def classify_batch(self, batch: ClassificationBatch):
        # Cache the approved library only within this one request. Do not
        # retain database identity or factor data between calls.
        rows = None

        def read_once():
            nonlocal rows
            if rows is None:
                rows = list(self.read_approved_factors())
            return rows

        worker = SmartClassifier(read_once, self.predictor)
        return {"items": [{"line_id": item.line_id, **worker.classify(item)} for item in batch.items],
                "model_version": MODEL_VERSION, "review_required": True}
