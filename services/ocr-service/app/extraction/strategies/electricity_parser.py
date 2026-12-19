"""Electricity bill strategy — CEB / LECO printed bills, commercial G.P.-2 TOU and SMS.

Account number : 10-digit, anchored near "Account Number" / "A/C No." — explicitly
                 ignores "Old Ac/No", "VAT Reg.No", "Invoice Number".
Units (kWh)    : commercial G.P.-2 -> kWh [peak] + kWh [day] + kWh [off peak];
                 domestic / LECO   -> single kWh figure;
                 SMS reminders     -> no kWh on the document, left missing so
                                      staff must enter it (needs_review=True).
Billing period : "Billing Month" ("2025 Jul"), YYYY-MM(-DD) ranges, SMS "month of OCT 2026".
Total amount   : "Total Amount Payable" / "Charge for this month" / "outstanding amount".
"""

from __future__ import annotations

import re
from typing import Dict, List, Optional, Tuple

from app.extraction.strategies.base import BillParserStrategy
from app.extraction.strategies.helpers import strip_commas
from app.extraction.validators import parse_float_safely
from app.schemas.ocr import DocumentType, ExtractedField


# ---------------------------------------------------------------------------
# Account-number helpers — CEB / LECO
# ---------------------------------------------------------------------------

# Labels that look like account numbers but must be ignored on CEB bills
_IGNORED_ACCOUNT_LABELS: re.Pattern = re.compile(
    r"(?:OLD\s+AC(?:COUNT)?(?:/NO)?|VAT\s*REG(?:ISTRATION)?\.?\s*NO|INVOICE\s*(?:NO|NUMBER)|"
    r"METER\s*(?:SERIAL\s*)?NO)",
    re.IGNORECASE,
)

# Anchors that indicate the *real* account number field on CEB/LECO bills
_ACCOUNT_ANCHOR: re.Pattern = re.compile(
    r"(?:ACCOUNT\s*(?:NO\.?|NUMBER)|A/?C\s*(?:NO\.?|NUMBER)|CUSTOMER\s*(?:NO\.?|NUMBER)|"
    r"ගිණුම්\s*අංකය)",
    re.IGNORECASE,
)


def _extract_ceb_account_number(text: str) -> Optional[str]:
    """Extract the 10-digit CEB/LECO account number.

    Priority:
    1. Find an "Account Number" anchor and grab the 10-digit number that
       follows it on the same or next two lines.
    2. Fall back to the first standalone 10-digit number that does NOT
       appear immediately after an ignored label.
    """
    lines = text.splitlines()

    # Pass 1 — anchor-based
    for i, line in enumerate(lines):
        if _ACCOUNT_ANCHOR.search(line):
            search_window = " ".join(lines[i: i + 3])
            search_window_clean = _IGNORED_ACCOUNT_LABELS.sub(" ", search_window)
            m = re.search(r"\b([0-9]{10})\b", search_window_clean)
            if m:
                return m.group(1)

    # Pass 2 — first clean 10-digit number not following an ignored label
    prev_ignored = False
    for line in lines:
        if _IGNORED_ACCOUNT_LABELS.search(line):
            prev_ignored = True
            continue
        if prev_ignored:
            prev_ignored = False
            continue
        m = re.search(r"\b([0-9]{10})\b", line)
        if m:
            return m.group(1)

    return None


# ---------------------------------------------------------------------------
# TOU (commercial) units helpers — CEB GP-2
# ---------------------------------------------------------------------------

_TOU_LINE_PATTERN: re.Pattern = re.compile(
    r"kwh\s*\[(?P<tier>peak|day|off[\s\-]?peak)\].*?\b(?P<units>[0-9]{1,6})\b",
    re.IGNORECASE,
)
_TOU_ROW_PATTERN: re.Pattern = re.compile(
    r"kwh\s*\[(?P<tier>peak|day|off[\s\-]?peak)\]"
    r".*?\b(?P<units>[0-9]{1,6})\b",
    re.IGNORECASE | re.DOTALL,
)


def _extract_commercial_tou_units(text: str) -> Optional[Tuple[float, str]]:
    """Sum peak + day + off-peak kWh rows on a commercial CEB GP-2 bill.

    Returns ``(total_kwh, raw_expression)`` or ``None`` if fewer than
    2 TOU tiers found (domestic/SMS bill → caller falls back to single-figure).
    """
    tier_values: Dict[str, float] = {}

    for line in text.splitlines():
        m = _TOU_LINE_PATTERN.search(line)
        if m:
            tier = re.sub(r"[\s\-]+", "_", m.group("tier").lower())
            if tier not in tier_values:
                tier_values[tier] = float(m.group("units"))

    if not tier_values:
        for m in _TOU_ROW_PATTERN.finditer(text):
            tier = re.sub(r"[\s\-]+", "_", m.group("tier").lower())
            if tier not in tier_values:
                tier_values[tier] = float(m.group("units"))

    if len(tier_values) < 2:
        return None

    total = sum(tier_values.values())
    raw_parts = " + ".join(f"{int(v)}" for v in tier_values.values())
    return total, f"{raw_parts} = {int(total)}"


# ---------------------------------------------------------------------------
# Billing-period helper (extended for SMS)
# ---------------------------------------------------------------------------

def _extract_ceb_billing_period(text: str) -> Optional[str]:
    """Extract billing period from CEB/LECO bills and SMS reminders."""
    for pattern in (
        # GP-2 "Billing Month: 2025 Jul"
        r"BILLING\s*MONTH[:.|\s-]*([0-9]{4}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*)",
        r"BILLING\s*MONTH[:.|\s-]*([0-9]{4}[-/][0-9]{2})",
        # Generic period / month labels
        r"(?:BILLING\s*PERIOD|BILL\s*(?:PERIOD|MONTH)|PERIOD\s*OF\s*SUPPLY)"
        r"[:.|\s-]*([0-9]{4}[-/][0-9]{2}[-/][0-9]{2}"
        r"(?:\s*TO\s*[0-9]{4}[-/][0-9]{2}[-/][0-9]{2})?)",
        # SMS reminder: "month of OCT 2026"
        r"month\s+of\s+((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+20[0-9]{2})",
        # Month-name + year standalone (e.g. "July 2025" or "2025 July")
        r"\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+20[0-9]{2})\b",
        r"\b(20[0-9]{2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*)\b",
    ):
        m = re.search(pattern, text, re.IGNORECASE)
        if m:
            return m.group(1).strip()
    return None


# ---------------------------------------------------------------------------
# Total-amount helper (extended for SMS)
# ---------------------------------------------------------------------------

def _extract_ceb_total_amount(text: str) -> Optional[str]:
    """Extract total charge from CEB/LECO bills and SMS reminders."""
    for pattern in (
        # GP-2 / printed bills
        r"TOTAL\s*AMOUNT\s*PAYABLE[:.|\s-]*([0-9,]+(?:\.[0-9]{1,2})?)",
        r"CHARGE\s*FOR\s*THIS\s*MONTH[:.|\s-]*([0-9,]+(?:\.[0-9]{1,2})?)",
        # SMS "outstanding amount of Rs. 3,297.63"
        r"outstanding\s+amount\s+of\s+Rs\.?\s*([0-9,]+(?:\.[0-9]{1,2})?)",
        # Generic
        r"(?:TOTAL\s*PAYABLE|NET\s*AMOUNT|AMOUNT\s*DUE|CURRENT\s*CHARGES)"
        r"[:.|\s-]*([0-9,]+(?:\.[0-9]{1,2})?)",
        # Bare RS./LKR prefix
        r"(?:RS\.?|LKR)\s*([0-9,]+(?:\.[0-9]{1,2})?)",
    ):
        m = re.search(pattern, text, re.IGNORECASE)
        if m:
            return m.group(1)
    return None


# ---------------------------------------------------------------------------
# Strategy
# ---------------------------------------------------------------------------

class ElectricityBillParser(BillParserStrategy):
    """Parses CEB / LECO electricity bills, commercial TOU bills and SMS reminders."""

    document_types = (DocumentType.ELECTRICITY_BILL,)

    def parse(
        self,
        tokens: List[ExtractedField],
        text: str,
        doc_type: Optional[DocumentType] = None,
    ) -> Dict[str, ExtractedField]:
        return {
            "account_number": self._account_number(tokens, text),
            "units_kwh": self._units_kwh(tokens, text),
            "total_amount": self._total_amount(tokens, text),
            "billing_period": self._billing_period(tokens, text),
        }

    # -- individual fields --------------------------------------------------

    def _account_number(self, tokens: List[ExtractedField], text: str) -> ExtractedField:
        acc_val = _extract_ceb_account_number(text)
        if not acc_val:
            return self.builder.missing_field("account_number")
        return self.builder.build_field(
            tokens, "account_number", raw=acc_val, norm=acc_val, unit=None, is_numeric=False,
        )

    def _units_kwh(self, tokens: List[ExtractedField], text: str) -> ExtractedField:
        # Priority A: commercial TOU — sum peak + day + off-peak rows
        tou_result = _extract_commercial_tou_units(text)
        if tou_result is not None:
            total_kwh, raw_expr = tou_result
            return self.builder.build_field(
                tokens, "units_kwh", raw=raw_expr, norm=total_kwh, unit="kWh",
                probe=str(int(total_kwh)), default_conf=0.88,  # calculated sum
            )

        # Priority B: single kWh figure on a domestic / LECO bill
        units_match = re.search(
            r"(?:UNITS|CONSUMPTION|USAGE|KWH|DIFF(?:ERENCE)?|TOTAL\s*UNITS)"
            r"[:.|\s-]*([0-9]+(?:\.[0-9]+)?)",
            text, re.IGNORECASE,
        )
        if not units_match:
            # Priority C: number followed by a kWh unit token
            units_match = re.search(
                r"([0-9]+(?:\.[0-9]+)?)\s*(?:KWH|UNITS)\b",
                text, re.IGNORECASE,
            )

        if units_match:
            u_raw = units_match.group(1)
            return self.builder.build_field(
                tokens, "units_kwh", raw=u_raw, norm=parse_float_safely(u_raw), unit="kWh",
            )

        # SMS reminders / no kWh on the document -> missing, staff must enter it
        return self.builder.missing_field("units_kwh", unit="kWh")

    def _total_amount(self, tokens: List[ExtractedField], text: str) -> ExtractedField:
        amt_raw = _extract_ceb_total_amount(text)
        if amt_raw:
            return self.builder.build_amount_field(tokens, amt_raw)

        # Fallback: highest currency-formatted number (d,ddd.dd pattern)
        candidates = re.findall(r"\b([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2}))\b", text)
        if not candidates:
            return self.builder.missing_field("total_amount", unit="LKR")

        best_raw = max(candidates, key=lambda c: parse_float_safely(strip_commas(c)) or 0.0)
        return self.builder.build_field(
            tokens, "total_amount", raw=best_raw,
            norm=parse_float_safely(strip_commas(best_raw)), unit="LKR",
            probe=strip_commas(best_raw), default_conf=0.70,
        )

    def _billing_period(self, tokens: List[ExtractedField], text: str) -> ExtractedField:
        bp_raw = _extract_ceb_billing_period(text)
        if not bp_raw:
            return self.builder.missing_field("billing_period")
        return self.builder.build_field(
            tokens, "billing_period", raw=bp_raw, norm=bp_raw, unit=None, is_numeric=False,
        )
