"""Draft-only Project Arrow OCR -> classifier request adapter.

No external dependencies, no database writes. Inputs are untrusted OCR JSON.
Only produces suggestions with ocr_needs_review=True. Do NOT use this to authorize
confirmation or emission calculation.
"""
from __future__ import annotations

import argparse
import json
from datetime import date
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any


class OCRAdapterError(ValueError):
    pass


DOCUMENT_FIELD = {
    "electricity_bill": ("units_kwh", "kWh", "grid electricity"),
    "water_bill": ("units_m3", "m3", "water supply"),
    "lpg_receipt": ("quantity_kg_or_liters", "kg", "LPG cooking gas"),
    "generator_fuel": ("quantity_kg_or_liters", "L", None),
}


def draft_to_classifier_request(draft: dict[str, Any], reporting_date: str) -> dict[str, Any]:
    if not isinstance(draft, dict):
        raise OCRAdapterError("OCR response must be an object")
    if draft.get("status") not in {"pending_review", "flagged_for_review", "draft"}:
        raise OCRAdapterError("Only unconfirmed review drafts are accepted")
    doc_id = draft.get("document_id")
    if not isinstance(doc_id, str) or not doc_id.strip() or len(doc_id) > 100:
        raise OCRAdapterError("Missing or invalid document_id")
    doc_type = draft.get("document_type")
    if doc_type not in DOCUMENT_FIELD:
        raise OCRAdapterError("Unsupported or ambiguous document type: manual review required")
    try:
        date.fromisoformat(reporting_date)
    except (TypeError, ValueError) as exc:
        raise OCRAdapterError("Provide an explicit ISO reporting_date YYYY-MM-DD") from exc
    if not isinstance(reporting_date, str) or len(reporting_date) != 10:
        raise OCRAdapterError("Provide an explicit ISO reporting_date YYYY-MM-DD")
    fields = draft.get("fields")
    if not isinstance(fields, dict):
        raise OCRAdapterError("OCR fields object is required")
    key, expected_unit, description = DOCUMENT_FIELD[doc_type]
    field = fields.get(key)
    if not isinstance(field, dict):
        raise OCRAdapterError(f"Missing OCR quantity field {key}; human correction required")
    actual_unit = field.get("unit")
    # No automatic normalization: source unit must be exactly identified.
    if actual_unit != expected_unit:
        raise OCRAdapterError(f"Unexpected unit {actual_unit!r} for {key}; human correction required")
    value = field.get("normalized_value")
    if isinstance(value, bool) or value is None:
        raise OCRAdapterError("Missing numeric quantity")
    try:
        quantity = Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise OCRAdapterError("Invalid numeric quantity") from exc
    if not quantity.is_finite() or quantity <= 0:
        raise OCRAdapterError("Quantity must be finite and positive")
    if doc_type == "generator_fuel":
        fuel_field = fields.get("fuel_type")
        fuel = fuel_field.get("normalized_value") if isinstance(fuel_field, dict) else None
        if fuel not in {"Diesel", "Petrol"}:
            raise OCRAdapterError("Generator fuel type must be explicitly Diesel or Petrol")
        description = f"generator {fuel.lower()} fuel"
    if any(field.get(k) is True for k in ("needs_review", "is_low_confidence")):
        flag = "field_flagged"
    else:
        flag = "mandatory_human_confirmation"
    return {
        "document_id": doc_id,
        "source_document_type": doc_type,
        "observed_quantity": str(quantity),
        "classifier_request": {
            "description": description,
            "activity_unit": expected_unit,
            "reporting_date": reporting_date,
            "ocr_needs_review": True,
        },
        "review_required": True,
        "review_reason": flag,
        "note": "Quantity is provenance metadata only, not a Classifier input or approved GHG activity.",
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--ocr-json", required=True, type=Path)
    parser.add_argument("--reporting-date", required=True)
    args = parser.parse_args()
    payload = json.loads(args.ocr_json.read_text(encoding="utf-8"))
    print(json.dumps(draft_to_classifier_request(payload, args.reporting_date), indent=2))


if __name__ == "__main__":
    main()
