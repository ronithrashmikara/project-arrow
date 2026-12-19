"""Fuel / LPG strategy — LPG cylinder receipts and generator / transport fuel slips.

Quantity   : LPG  -> kilograms (12.5 kg domestic, 37.5 kg commercial cylinders, bulk);
             fuel -> litres.
Total      : "Total" / "Amount" / "Cash" / "Rs." value on the receipt.
Fuel type  : "LPG" for gas receipts; "Diesel" or "Petrol" for fuel slips.
"""

from __future__ import annotations

import re
from typing import Dict, List, Optional

from app.extraction.strategies.base import BillParserStrategy
from app.extraction.validators import parse_float_safely
from app.schemas.ocr import DocumentType, ExtractedField


class FuelLpgBillParser(BillParserStrategy):
    """Parses LPG cylinder receipts and generator / transport fuel receipts."""

    document_types = (DocumentType.LPG_RECEIPT, DocumentType.GENERATOR_FUEL)

    def parse(
        self,
        tokens: List[ExtractedField],
        text: str,
        doc_type: Optional[DocumentType] = None,
    ) -> Dict[str, ExtractedField]:
        is_lpg = doc_type == DocumentType.LPG_RECEIPT
        return {
            "quantity_kg_or_liters": self._quantity(tokens, text, is_lpg),
            "total_amount": self._total_amount(tokens, text),
            "fuel_type": self._fuel_type(text, is_lpg),
        }

    # -- individual fields --------------------------------------------------

    def _quantity(
        self,
        tokens: List[ExtractedField],
        text: str,
        is_lpg: bool,
    ) -> ExtractedField:
        if is_lpg:
            qty_match = re.search(
                r"\b(12\.5|37\.5|2\.3|5\.0|50\.0|[0-9]+(?:\.[0-9]+)?)\s*(?:KG|KGS|KILOGRAMS)\b",
                text, re.IGNORECASE,
            )
            unit_label = "kg"
        else:
            qty_match = re.search(
                r"(?:QTY|VOLUME|LITRES|LITERS|LTRS?)[:.|\s-]*([0-9]+(?:\.[0-9]+)?)",
                text, re.IGNORECASE,
            )
            unit_label = "L"

        if not qty_match:
            return self.builder.missing_field("quantity_kg_or_liters", unit=unit_label)

        qty_raw = qty_match.group(1)
        return self.builder.build_field(
            tokens, "quantity_kg_or_liters", raw=qty_raw,
            norm=parse_float_safely(qty_raw), unit=unit_label,
        )

    def _total_amount(self, tokens: List[ExtractedField], text: str) -> ExtractedField:
        amt_match = re.search(
            r"(?:TOTAL|AMOUNT|NET\s*TOTAL|CASH|RS\.?|LKR)[:.|\s-]*([0-9,]+(?:\.[0-9]{1,2})?)",
            text, re.IGNORECASE,
        )
        return self.builder.build_amount_field(
            tokens, amt_match.group(1) if amt_match else None
        )

    def _fuel_type(self, text: str, is_lpg: bool) -> ExtractedField:
        if is_lpg:
            return self.builder.create_constant_field("fuel_type", "LPG", "LPG")
        fuel_type = "Diesel" if "DIESEL" in text.upper() else "Petrol"
        return self.builder.create_constant_field("fuel_type", fuel_type, fuel_type)
