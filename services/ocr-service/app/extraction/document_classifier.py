"""Bill-type resolution and keyword-based document classification.

Single responsibility: decide *which kind* of bill a transcript is.  An explicit
``bill_type`` / ``document_type`` hint from the capture UI always wins; keyword
detection is only the fallback when no hint was supplied.
"""

from __future__ import annotations

from typing import Dict, Optional

from app.schemas.ocr import DocumentType


_BILL_TYPE_ALIASES: Dict[str, DocumentType] = {
    "electricity": DocumentType.ELECTRICITY_BILL,
    "electricity_bill": DocumentType.ELECTRICITY_BILL,
    "ceb": DocumentType.ELECTRICITY_BILL,
    "leco": DocumentType.ELECTRICITY_BILL,
    "water": DocumentType.WATER_BILL,
    "water_bill": DocumentType.WATER_BILL,
    "nwsdb": DocumentType.WATER_BILL,
    "lpg": DocumentType.LPG_RECEIPT,
    "lpg_receipt": DocumentType.LPG_RECEIPT,
    "gas": DocumentType.LPG_RECEIPT,
    "fuel": DocumentType.GENERATOR_FUEL,
    "generator_fuel": DocumentType.GENERATOR_FUEL,
    "diesel": DocumentType.GENERATOR_FUEL,
    "meter": DocumentType.METER_READING,
    "meter_reading": DocumentType.METER_READING,
}


def resolve_document_type(hint: Optional[str]) -> Optional[DocumentType]:
    """Map an explicit bill_type or document_type string to a DocumentType enum."""
    if not hint:
        return None
    normalized = hint.strip().lower()
    if normalized in _BILL_TYPE_ALIASES:
        return _BILL_TYPE_ALIASES[normalized]
    try:
        return DocumentType(normalized)
    except ValueError:
        return None


def detect_document_type(text: str) -> DocumentType:
    """Classify bill type using Sri Lankan utility provider keywords."""
    text_upper = text.upper()

    # Water keywords checked first — they don't share terms with electricity
    if any(k in text_upper for k in (
        "NWSDB", "WATER SUPPLY", "DRAINAGE BOARD", "WATER BOARD",
        "CONSUMP. M3", "CONSUMP. M³", "CONSUMPTION M3",
        "MONTHLY CHARGES : RS",  # NWSDB SMS pattern
        "WATER BILL",
    )):
        return DocumentType.WATER_BILL

    if any(k in text_upper for k in (
        "CEB", "LECO", "ELECTRICITY", "CEYLON ELECTRICITY",
        "KWH", "K.W.H", "KILOWATT", "GP-2", "G.P.-2", "GENERAL PURPOSE",
        "OUTSTANDING AMOUNT",  # CEB SMS reminder keyword
    )):
        return DocumentType.ELECTRICITY_BILL

    if any(k in text_upper for k in ("LITRO", "LAUGFS", "GAS", "LPG", "CYLINDER")):
        return DocumentType.LPG_RECEIPT

    if any(k in text_upper for k in (
        "DIESEL", "PETROL", "CEYPETCO", "LIOC", "SINOPEC", "FUEL", "OCTANE",
    )):
        return DocumentType.GENERATOR_FUEL

    if any(k in text_upper for k in ("METER", "DIAL", "READING")):
        return DocumentType.METER_READING

    # Default: electricity as primary MRV scope
    return DocumentType.ELECTRICITY_BILL
