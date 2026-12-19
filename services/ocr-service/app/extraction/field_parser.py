"""Facade / dispatcher for Sri Lankan utility-bill field parsing.

``BillFieldParser`` keeps the public API the rest of the service (and the
evaluation harness) already depends on, but owns no bill-specific rules itself:

* *which kind of bill is this?*      -> ``app.extraction.document_classifier``
* *how are its fields extracted?*    -> one ``BillParserStrategy`` per bill family
                                        (``app.extraction.strategies``)
* *are the values plausible?*        -> ``app.extraction.validators``

Adding a new bill family means writing a strategy and registering it — this
module does not change (Open/Closed).

Import direction is strictly ``field_parser -> strategies -> helpers``; strategy
modules never import this file.
"""

from __future__ import annotations

from typing import Dict, Iterable, List, Optional, Tuple

from app.config import settings
from app.extraction.document_classifier import (
    _BILL_TYPE_ALIASES,  # noqa: F401  (re-exported for backward compatibility)
    detect_document_type,
    resolve_document_type,
)
from app.extraction.strategies import (
    BillParserStrategy,
    ElectricityBillParser,
    FieldBuilder,
    FuelLpgBillParser,
    GenericBillParser,
    WaterBillParser,
)
from app.extraction.strategies.electricity_parser import (  # noqa: F401
    _extract_ceb_account_number,
    _extract_ceb_billing_period,
    _extract_ceb_total_amount,
    _extract_commercial_tou_units,
)
from app.extraction.strategies.helpers import (  # noqa: F401
    clean_number_string,
    strip_commas as _strip_commas,
)
from app.extraction.strategies.water_parser import (  # noqa: F401
    _extract_nwsdb_account_number,
    _extract_nwsdb_billing_period,
    _extract_nwsdb_total_amount,
    _extract_nwsdb_units_m3,
)
from app.extraction.validators import run_document_validations
from app.schemas.ocr import DocumentType, ExtractedField

__all__ = [
    "BillFieldParser",
    "field_parser",
    "detect_document_type",
    "resolve_document_type",
    "clean_number_string",
]


class BillFieldParser:
    """Dispatches a transcript to the matching strategy, then validates the result."""

    def __init__(
        self,
        confidence_threshold: Optional[float] = None,
        strategies: Optional[Iterable[BillParserStrategy]] = None,
    ) -> None:
        """
        Args:
            confidence_threshold: Below this a field is flagged for human review.
                Defaults to ``settings.CONFIDENCE_THRESHOLD``.
            strategies: Optional custom strategy list (dependency injection for
                tests or new bill families).  Defaults to the built-in strategies.
        """
        self.confidence_threshold = (
            confidence_threshold
            if confidence_threshold is not None
            else settings.CONFIDENCE_THRESHOLD
        )
        self._builder = FieldBuilder(self.confidence_threshold)
        self._strategies: List[BillParserStrategy] = (
            list(strategies) if strategies is not None else self._default_strategies()
        )
        self._fallback: BillParserStrategy = GenericBillParser(self._builder)

    def _default_strategies(self) -> List[BillParserStrategy]:
        return [
            ElectricityBillParser(self._builder),
            WaterBillParser(self._builder),
            FuelLpgBillParser(self._builder),
        ]

    def register_strategy(self, strategy: BillParserStrategy) -> None:
        """Add a strategy for a new bill family; it takes priority over built-ins."""
        self._strategies.insert(0, strategy)

    def _strategy_for(self, doc_type: DocumentType) -> BillParserStrategy:
        for strategy in self._strategies:
            if strategy.can_parse(doc_type):
                return strategy
        return self._fallback

    # ------------------------------------------------------------------
    # Public entry point
    # ------------------------------------------------------------------

    def parse(
        self,
        extracted_tokens: List[ExtractedField],
        raw_text: Optional[str] = None,
        doc_type_hint: Optional[DocumentType] = None,
        bill_type: Optional[str] = None,
    ) -> Tuple[DocumentType, Dict[str, ExtractedField]]:
        """Parse extracted OCR tokens into standard bill fields.

        Args:
            extracted_tokens: List of tokens/fields produced by OCR engines.
            raw_text: Full raw transcript string if available.
            doc_type_hint: Explicit DocumentType enum hint from caller if known.
            bill_type: Optional string hint (e.g. "electricity", "water", "lpg", "fuel").

        Returns:
            ``(detected_document_type, dict_of_parsed_fields)``
        """
        if not raw_text:
            raw_text = "\n".join(f.raw_text for f in extracted_tokens if f.raw_text)

        # Caller-supplied hint always wins; fall back to keyword auto-detection
        resolved_hint = doc_type_hint or resolve_document_type(bill_type)
        doc_type = resolved_hint or detect_document_type(raw_text)

        strategy = self._strategy_for(doc_type)
        parsed = strategy.parse(extracted_tokens, raw_text, doc_type)

        self._apply_validations(doc_type, parsed)
        return doc_type, parsed

    # ------------------------------------------------------------------
    # Validation overlay
    # ------------------------------------------------------------------

    @staticmethod
    def _apply_validations(
        doc_type: DocumentType,
        parsed: Dict[str, ExtractedField],
    ) -> None:
        """Flag fields that fail plausibility checks for mandatory human review."""
        field_values = {name: f.normalized_value for name, f in parsed.items()}
        validation_errors = run_document_validations(doc_type.value, field_values)

        for err in validation_errors:
            if err.field_name in parsed:
                target_field = parsed[err.field_name]
                target_field.is_low_confidence = True
                target_field.needs_review = True
                if err.is_critical:
                    target_field.confidence = min(target_field.confidence, 0.40)


# ---------------------------------------------------------------------------
# Global singleton instance (backward compatible)
# ---------------------------------------------------------------------------
field_parser = BillFieldParser()
