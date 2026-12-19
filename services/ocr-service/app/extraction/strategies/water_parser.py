"""Water bill strategy — NWSDB printed / handwritten bills, e-Bills and SMS.

Account number : slash-formatted "42/24/731/266/19" (prefers "ACCT NO", ignores "METER NO").
Units (m3)     : SMS "Consumption : 1096 - 1071 = 25" (takes the final value),
                 e-Bill "Consumption (m3)", printed "Consump. M3" — ignoring
                 "Average Consumption" and "Extra Consumption" lines.
Billing period : "Bill Month" / "Inv/No." / "Bill Ref" (e.g. "2026/10").
Total amount   : "Charges This Month" first (Total Amount Due can be negative when
                 prepaid), then "Cur. Month Charge (Rs)", "Monthly Charges : Rs.",
                 "Total Due (Rs)".
"""

from __future__ import annotations

import re
from typing import Dict, List, Optional, Tuple

from app.extraction.strategies.base import BillParserStrategy
from app.extraction.validators import parse_float_safely
from app.schemas.ocr import DocumentType, ExtractedField


# ---------------------------------------------------------------------------
# Account-number helpers — NWSDB
# ---------------------------------------------------------------------------

# NWSDB slash-delimited format: "42/24/731/266/19" (variable segment lengths)
_NWSDB_SLASH_ACCOUNT: re.Pattern = re.compile(
    r"\b([0-9]{1,4}(?:/[0-9]{1,4}){3,6})\b"
)

# Labels on NWSDB bills that must be ignored when extracting account numbers
_NWSDB_IGNORED_LABELS: re.Pattern = re.compile(
    r"\bMETER\s*(?:NO\.?|NUMBER|SERIAL\s*NO\.?)",
    re.IGNORECASE,
)

# NWSDB label anchors on printed bills, e-Bills, and SMS
_NWSDB_ACCOUNT_ANCHOR: re.Pattern = re.compile(
    r"(?:ACCT\s*(?:NO\.?|NUMBER)|A/?C\s*(?:NO\.?|NUMBER)|ACCOUNT\s*(?:NO\.?|NUMBER)|"
    r"CUST(?:OMER)?\s*(?:NO\.?|NUMBER)|SERVICE\s*(?:NO\.?|NUMBER))",
    re.IGNORECASE,
)


def _extract_nwsdb_account_number(text: str) -> Optional[str]:
    """Extract NWSDB account number.

    Priority:
      1. Slash-formatted account number near "ACCT NO" / "A/C No." / "Account Number"
      2. Any slash-formatted account number anywhere in the document (e.g. "42/24/731/266/19")
      3. Plain 8–12 digit number near an account anchor (ignoring "METER NO")
      4. Any 8–12 digit number not on a "METER NO" line
    """
    lines = text.splitlines()

    # Pass 1 — look for slash-formatted account near an account label
    for i, line in enumerate(lines):
        if _NWSDB_ACCOUNT_ANCHOR.search(line):
            window = " ".join(lines[i: i + 3])
            m = _NWSDB_SLASH_ACCOUNT.search(window)
            if m:
                return m.group(1)

    # Pass 2 — any slash-formatted account anywhere in the document
    m = _NWSDB_SLASH_ACCOUNT.search(text)
    if m:
        return m.group(1)

    # Pass 3 — plain digits near an account anchor (skipping METER NO)
    for i, line in enumerate(lines):
        if _NWSDB_ACCOUNT_ANCHOR.search(line) and not _NWSDB_IGNORED_LABELS.search(line):
            window = " ".join(
                ln for ln in lines[i: i + 3] if not _NWSDB_IGNORED_LABELS.search(ln)
            )
            m2 = re.search(r"\b([0-9]{8,12})\b", window)
            if m2:
                return m2.group(1)

    # Pass 4 — any 8–12 digit number not on a METER NO line (last resort)
    for line in lines:
        if _NWSDB_IGNORED_LABELS.search(line):
            continue
        m = re.search(r"\b([0-9]{8,12})\b", line)
        if m:
            return m.group(1)

    return None


# ---------------------------------------------------------------------------
# Water-unit helpers
# ---------------------------------------------------------------------------

def _extract_nwsdb_units_m3(text: str) -> Optional[Tuple[float, str]]:
    """Extract water consumption in cubic metres from NWSDB bills, e-Bills, and SMS.

    Supported formats (highest priority first):
    1. SMS diff formula:       "Consumption : 1096 - 1071 = 25"
    2. e-Bill label:           "Consumption (m3)" / "Consumption (m³)"
                               (ignoring "Average Consumption for 30 Days" & "Extra Consumption (m3)")
    3. Printed bill column:    "Consump. M3  28" or "Consump. M³  28"
    4. Generic label:          "Consumption  25" (excluding Average/Extra lines)
    5. Number before unit:     "25 M3" / "25 m³"
    """
    # Filter out lines that report average or extra consumption so they never shadow actual usage
    filtered_lines = [
        ln for ln in text.splitlines()
        if not re.search(r"(?:AVERAGE\s+CONSUMPTION|EXTRA\s+CONSUMPTION)", ln, re.IGNORECASE)
    ]
    filtered_text = "\n".join(filtered_lines)

    # 1. SMS difference formula — take the final RHS value
    m = re.search(
        r"Consumption\s*[:\-]\s*[0-9]+\s*[-–]\s*[0-9]+\s*=\s*([0-9]+(?:\.[0-9]+)?)",
        filtered_text,
        re.IGNORECASE,
    )
    if m:
        return parse_float_safely(m.group(1)), m.group(1)

    # 2. e-Bill "Consumption (m3)" / "Consumption (m³)"
    m = re.search(
        r"Consumption\s*\(\s*m[3³]\s*\)\s*[:\-]?\s*([0-9]+(?:\.[0-9]+)?)",
        filtered_text,
        re.IGNORECASE,
    )
    if m:
        return parse_float_safely(m.group(1)), m.group(1)

    # 3. "Consump. M3" / "Consump. M³" column on printed bill
    m = re.search(
        r"Consump\.?\s*M[3³]\s*[:\-]?\s*([0-9]+(?:\.[0-9]+)?)",
        filtered_text,
        re.IGNORECASE,
    )
    if m:
        return parse_float_safely(m.group(1)), m.group(1)

    # 4. Generic consumption label (not Average/Extra)
    m = re.search(
        r"(?:CONSUMPTION|USAGE|UNITS?\s*M[3³]|WATER\s*UNITS?)\s*[:\-]?\s*([0-9]+(?:\.[0-9]+)?)",
        filtered_text,
        re.IGNORECASE,
    )
    if m:
        return parse_float_safely(m.group(1)), m.group(1)

    # 5. Bare number followed by m3 / m³
    m = re.search(r"([0-9]+(?:\.[0-9]+)?)\s*M[3³]\b", filtered_text, re.IGNORECASE)
    if m:
        return parse_float_safely(m.group(1)), m.group(1)

    return None


# ---------------------------------------------------------------------------
# Billing-period helpers
# ---------------------------------------------------------------------------

def _extract_nwsdb_billing_period(text: str) -> Optional[str]:
    """Extract billing period from NWSDB bills and SMS.

    Supported formats (highest priority first):
    1. "Bill Month  2026/11"  or  "Bill Month  2026/10"
    2. "Inv/No.  26/INV/..."  — take the YYYY/MM at the start
    3. "Bill Ref  2026/10/..."
    4. SMS "month of OCT 2026"  / "2026 OCT"
    5. Generic YYYY-MM or YYYY/MM
    """
    # 1. "Bill Month" label
    m = re.search(
        r"BILL\s*MONTH\s*[:\-]?\s*([0-9]{4}[/\-][0-9]{1,2})",
        text, re.IGNORECASE,
    )
    if m:
        return m.group(1).strip()

    # 2. "Inv/No." — first YYYY/MM immediately after label
    m = re.search(
        r"INV(?:OICE)?[/\-]?NO\.?\s*[:\-]?\s*([0-9]{4}[/\-][0-9]{1,2})",
        text, re.IGNORECASE,
    )
    if m:
        return m.group(1).strip()

    # 3. "Bill Ref" label
    m = re.search(
        r"BILL\s*REF\.?\s*[:\-]?\s*([0-9]{4}[/\-][0-9]{1,2})",
        text, re.IGNORECASE,
    )
    if m:
        return m.group(1).strip()

    # 4. SMS "month of OCT 2026"
    m = re.search(
        r"month\s+of\s+((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+20[0-9]{2})",
        text, re.IGNORECASE,
    )
    if m:
        return m.group(1).strip()

    # 5. Generic YYYY/MM or YYYY-MM
    m = re.search(r"\b(20[0-9]{2}[/\-][0-9]{1,2})\b", text)
    if m:
        return m.group(1).strip()

    return None


# ---------------------------------------------------------------------------
# Total-amount helpers
# ---------------------------------------------------------------------------

def _extract_nwsdb_total_amount(text: str) -> Optional[str]:
    """Extract total charge from NWSDB bills, e-Bills, and SMS.

    Priority order:
    1. "Charges This Month" (e-Bill — prioritised over Total Amount Due which can be negative if prepaid)
    2. "Cur. Month Charge (Rs)" / "Current Month Charge"
    3. "Monthly Charges : Rs."
    4. "Total Due (Rs)" / "Total Due"
    5. Generic "Total Payable / Total Amount / Amount Due"
    6. Bare "Rs." prefix
    """
    for pattern in (
        r"CHARGES?\s*THIS\s*MONTH(?:\s*\(RS\.?\))?[:\-\s]*(?:RS\.?\s*)?([0-9,]+(?:\.[0-9]{1,2})?)",
        r"CUR(?:RENT)?\.?\s*MONTH\s*CHARGE(?:\s*\(RS\.?\))?[:\-\s]*([0-9,]+(?:\.[0-9]{1,2})?)",
        r"MONTHLY\s*CHARGES?\s*[:\-]?\s*RS\.?\s*([0-9,]+(?:\.[0-9]{1,2})?)",
        r"TOTAL\s*DUE(?:\s*\(RS\.?\))?[:\-\s]*([0-9,]+(?:\.[0-9]{1,2})?)",
        r"(?:TOTAL\s*(?:AMOUNT\s*)?PAYABLE|TOTAL\s*AMOUNT|NET\s*AMOUNT|AMOUNT\s*DUE)"
        r"[:\-\s]*([0-9,]+(?:\.[0-9]{1,2})?)",
        r"(?:RS\.?|LKR)\s*([0-9,]+(?:\.[0-9]{1,2})?)",
    ):
        m = re.search(pattern, text, re.IGNORECASE)
        if m:
            return m.group(1)

    return None


# ---------------------------------------------------------------------------
# Strategy
# ---------------------------------------------------------------------------

class WaterBillParser(BillParserStrategy):
    """Parses NWSDB water bills (printed, handwritten, e-Bill) and SMS screenshots."""

    document_types = (DocumentType.WATER_BILL,)

    def parse(
        self,
        tokens: List[ExtractedField],
        text: str,
        doc_type: Optional[DocumentType] = None,
    ) -> Dict[str, ExtractedField]:
        return {
            "account_number": self._account_number(tokens, text),
            "units_m3": self._units_m3(tokens, text),
            "total_amount": self.builder.build_amount_field(
                tokens, _extract_nwsdb_total_amount(text)
            ),
            "billing_period": self._billing_period(tokens, text),
        }

    # -- individual fields --------------------------------------------------

    def _account_number(self, tokens: List[ExtractedField], text: str) -> ExtractedField:
        acc_val = _extract_nwsdb_account_number(text)
        if not acc_val:
            return self.builder.missing_field("account_number")
        return self.builder.build_field(
            tokens, "account_number", raw=acc_val, norm=acc_val, unit=None,
            probe=re.sub(r"[^0-9]", "", acc_val), is_numeric=False,
        )

    def _units_m3(self, tokens: List[ExtractedField], text: str) -> ExtractedField:
        result = _extract_nwsdb_units_m3(text)
        if result is None:
            return self.builder.missing_field("units_m3", unit="m3")
        u_val, u_raw = result
        return self.builder.build_field(
            tokens, "units_m3", raw=u_raw, norm=u_val, unit="m3",
        )

    def _billing_period(self, tokens: List[ExtractedField], text: str) -> ExtractedField:
        bp_raw = _extract_nwsdb_billing_period(text)
        if not bp_raw:
            return self.builder.missing_field("billing_period")
        return self.builder.build_field(
            tokens, "billing_period", raw=bp_raw, norm=bp_raw, unit=None, is_numeric=False,
        )
