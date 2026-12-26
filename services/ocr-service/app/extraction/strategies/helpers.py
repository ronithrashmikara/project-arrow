"""Shared parsing helpers for bill parser strategies.

This module is the single home for utilities that more than one strategy needs:
number-string cleaning, OCR-token linkage, and ``ExtractedField`` construction
(confidence / review-flag builders).

Dependency rule
---------------
Strategy modules import from here, and ``field_parser.py`` (the facade) imports
from the strategies.  Nothing in this package may import ``field_parser`` —
that direction would create a circular import.
"""

from __future__ import annotations

from typing import Any, List, Optional

from app.extraction.validators import parse_float_safely
from app.schemas.ocr import ExtractedField


# ---------------------------------------------------------------------------
# String helpers
# ---------------------------------------------------------------------------

def clean_number_string(val: str) -> str:
    """Strip everything except digits and decimal points (for token matching)."""
    return "".join(ch for ch in str(val) if ch.isdigit() or ch == ".")


def strip_commas(val: str) -> str:
    """Remove thousands-separator commas so ``parse_float_safely`` works cleanly."""
    return val.replace(",", "")


# ---------------------------------------------------------------------------
# OCR token linkage
# ---------------------------------------------------------------------------

def find_token_for_text(
    tokens: List[ExtractedField],
    target_str: str,
) -> Optional[ExtractedField]:
    """Locate the OCR token containing ``target_str`` (for bbox & confidence)."""
    clean_target = clean_number_string(target_str)
    for token in tokens:
        if clean_target and clean_target in clean_number_string(token.raw_text):
            return token
    return None


# ---------------------------------------------------------------------------
# Field construction (confidence + human-review flags)
# ---------------------------------------------------------------------------

class FieldBuilder:
    """Builds ``ExtractedField`` objects with linked confidence and review flags.

    One instance is created by the parser facade (carrying the active
    confidence threshold) and injected into every strategy, so all strategies
    flag low-confidence values identically.
    """

    def __init__(self, confidence_threshold: float) -> None:
        self.confidence_threshold = confidence_threshold

    def create_field(
        self,
        name: str,
        raw: str,
        norm: Any,
        unit: Optional[str],
        token: Optional[ExtractedField],
        is_numeric: bool = True,
        default_conf: float = 0.85,
    ) -> ExtractedField:
        """Construct an ``ExtractedField`` with linked confidence and review flags."""
        conf = token.confidence if token else default_conf
        is_hw = token.is_handwritten if token else False
        engine = token.engine if token else "parsed"
        bbox = token.bounding_box if token else None
        char_confs = token.char_confidences if token else []

        has_uncertain_char = any(cc.is_low_confidence for cc in char_confs)
        is_low = (conf < self.confidence_threshold) or (norm is None and is_numeric)
        needs_review = is_low or bool(is_hw) or has_uncertain_char

        return ExtractedField(
            field_name=name,
            raw_text=raw,
            normalized_value=norm,
            unit=unit,
            confidence=round(conf, 4),
            is_low_confidence=is_low,
            needs_review=needs_review,
            is_handwritten=is_hw,
            engine=engine,
            bounding_box=bbox,
            char_confidences=char_confs,
        )

    def build_field(
        self,
        tokens: List[ExtractedField],
        name: str,
        raw: str,
        norm: Any,
        unit: Optional[str],
        probe: Optional[str] = None,
        is_numeric: bool = True,
        default_conf: float = 0.85,
    ) -> ExtractedField:
        """Link ``probe`` (default: ``raw``) to an OCR token, then create the field."""
        token = find_token_for_text(tokens, raw if probe is None else probe)
        return self.create_field(
            name=name,
            raw=raw,
            norm=norm,
            unit=unit,
            token=token,
            is_numeric=is_numeric,
            default_conf=default_conf,
        )

    def build_amount_field(
        self,
        tokens: List[ExtractedField],
        amt_raw: Optional[str],
        name: str = "total_amount",
    ) -> ExtractedField:
        """Build an LKR amount field from a raw string such as ``"3,193.73"``.

        Returns a ``missing`` field (``needs_review=True``) when ``amt_raw`` is empty.
        """
        if not amt_raw:
            return self.missing_field(name, unit="LKR")
        cleaned = strip_commas(amt_raw)
        return self.build_field(
            tokens,
            name=name,
            raw=amt_raw,
            norm=parse_float_safely(cleaned),
            unit="LKR",
            probe=cleaned,
        )

    def create_constant_field(self, name: str, raw: str, norm: Any) -> ExtractedField:
        """Build a rule-classified field that never needs review (e.g. fuel type)."""
        return ExtractedField(
            field_name=name,
            raw_text=raw,
            normalized_value=norm,
            confidence=0.98,
            is_low_confidence=False,
            needs_review=False,
            engine="rule_classifier",
        )

    def missing_field(self, name: str, unit: Optional[str] = None) -> ExtractedField:
        """Build a placeholder for a value that was not found (staff must enter it)."""
        return ExtractedField(
            field_name=name,
            raw_text="",
            normalized_value=None,
            unit=unit,
            confidence=0.0,
            is_low_confidence=True,
            needs_review=True,
            engine="missing",
        )
