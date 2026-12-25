"""Abstract contract for bill parser strategies.

Each strategy owns the extraction rules for exactly one family of Sri Lankan
bills (Single Responsibility).  New bill families are supported by adding and
registering a new strategy — the facade never needs editing (Open/Closed).
Every strategy honours the same ``can_parse`` / ``parse`` contract, so the
facade can substitute any of them freely (Liskov).
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import ClassVar, Dict, List, Optional, Tuple

from app.extraction.strategies.helpers import FieldBuilder
from app.schemas.ocr import DocumentType, ExtractedField


class BillParserStrategy(ABC):
    """Extracts the semantic fields of one bill family from an OCR transcript."""

    #: Document types this strategy is responsible for.
    document_types: ClassVar[Tuple[DocumentType, ...]] = ()

    def __init__(self, field_builder: FieldBuilder) -> None:
        self.builder = field_builder

    def can_parse(self, doc_type: DocumentType) -> bool:
        """Return True if this strategy handles ``doc_type``."""
        return doc_type in self.document_types

    @abstractmethod
    def parse(
        self,
        tokens: List[ExtractedField],
        text: str,
        doc_type: Optional[DocumentType] = None,
    ) -> Dict[str, ExtractedField]:
        """Extract fields from ``text``.

        Args:
            tokens: OCR tokens, used to link each parsed value back to its
                bounding box and engine confidence.
            text: Full raw transcript of the document.
            doc_type: The resolved document type (some strategies serve more
                than one type, e.g. LPG vs generator fuel).

        Returns:
            Mapping of field name to ``ExtractedField``.  Values that cannot be
            found must still be present as ``missing`` fields so the review UI
            can prompt the staff member.
        """
