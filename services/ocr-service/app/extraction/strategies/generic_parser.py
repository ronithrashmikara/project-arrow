"""Generic fallback strategy for unclassified hospitality invoices.

Handles document types with no dedicated strategy (meter-reading photos, general
Scope 3 expenses).  Only the total amount is extracted; everything else is left
for the human reviewer.
"""

from __future__ import annotations

import re
from typing import Dict, List, Optional

from app.extraction.strategies.base import BillParserStrategy
from app.schemas.ocr import DocumentType, ExtractedField


class GenericBillParser(BillParserStrategy):
    """Last-resort strategy: extracts the total amount only."""

    document_types = (DocumentType.METER_READING, DocumentType.GENERAL_EXPENSE)

    def parse(
        self,
        tokens: List[ExtractedField],
        text: str,
        doc_type: Optional[DocumentType] = None,
    ) -> Dict[str, ExtractedField]:
        amt_match = re.search(
            r"(?:TOTAL|AMOUNT|RS\.?|LKR)[:.|\s-]*([0-9,]+(?:\.[0-9]{1,2})?)",
            text, re.IGNORECASE,
        )
        return {
            "total_amount": self.builder.build_amount_field(
                tokens, amt_match.group(1) if amt_match else None
            )
        }
