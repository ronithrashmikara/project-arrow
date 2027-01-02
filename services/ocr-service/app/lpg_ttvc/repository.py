"""In-memory repository and validation engine for LPG Cylinder Entry & TTVC Import.

Structured behind LpgTtvcRepositoryProtocol so it can be swapped cleanly for a
PostgreSQL / Supabase repository backed by `energy_entries`, `evidence`, and
`import_jobs`.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
import hashlib
import json
import math
import re
import threading
from typing import Any, Collection, Dict, List, Optional, Protocol, Set, Tuple, Union, runtime_checkable
import uuid

from app.schemas.lpg_ttvc import (
    LpgEntryCreate,
    LpgEntryResponse,
    LpgEvidenceAttachment,
    TtvcImportRequest,
    TtvcImportResponse,
    TtvcRawRow,
    TtvcRowIssue,
    TtvcValidatedRow,
    TtvcValidateRequest,
    TtvcValidateResponse,
)


class LpgTtvcValidationError(ValueError):
    """Raised when an LPG entry or TTVC import violates domain validation rules."""


class LpgTtvcAuthorizationError(PermissionError):
    """Raised when a caller attempts to access or modify an unauthorized property."""


class LpgTtvcIdempotencyConflictError(RuntimeError):
    """Raised when an LPG operation_id is reused for the same property with a different payload."""


@dataclass(frozen=True)
class _RecordedLpgOperation:
    """Stored LPG idempotency record pairing a deterministic payload fingerprint with its entry."""

    fingerprint: str
    entry: LpgEntryResponse


def _normalize_optional_text(value: Optional[str]) -> Optional[str]:
    """Normalize optional text by collapsing whitespace and lowercasing; blank becomes None."""
    if value is None:
        return None
    normalized = " ".join(value.strip().split()).lower()
    return normalized or None


def _normalize_number(value: Optional[float], *, decimals: int = 4) -> Optional[str]:
    """Normalize finite numbers so 12.5, 12.50, and 12.5000 produce identical canonical strings."""
    if value is None:
        return None
    rounded = round(float(value), decimals)
    if rounded == 0:
        return "0"
    formatted = f"{rounded:.{decimals}f}".rstrip("0").rstrip(".")
    return formatted or "0"


def _normalize_lpg_evidence(
    evidence: Optional[LpgEvidenceAttachment],
) -> Optional[Dict[str, Any]]:
    """Normalize evidence identity fields (excluding server-default uploaded_at timestamps)."""
    if evidence is None:
        return None
    cleaned_url = evidence.file_url.strip() if evidence.file_url is not None else None
    return {
        "file_hash": _normalize_optional_text(evidence.file_hash),
        "file_name": _normalize_optional_text(evidence.file_name),
        "file_size_bytes": (
            int(evidence.file_size_bytes) if evidence.file_size_bytes is not None else None
        ),
        "file_url": cleaned_url or None,
        "mime_type": _normalize_optional_text(evidence.mime_type),
        "uploaded_by": _normalize_optional_text(evidence.uploaded_by),
    }


def _compute_lpg_payload_fingerprint(
    payload: LpgEntryCreate,
    effective_property_id: str,
) -> str:
    """Compute a deterministic SHA-256 fingerprint for a normalized LPG create payload."""
    recorded_by_effective = (
        payload.recorded_by.strip()
        if payload.recorded_by and payload.recorded_by.strip()
        else "Representative"
    )
    canonical: Dict[str, Any] = {
        "cost_lkr": _normalize_number(payload.cost_lkr, decimals=2),
        "cylinder_count": int(payload.cylinder_count),
        "cylinder_size_kg": _normalize_number(payload.cylinder_size_kg, decimals=4),
        "evidence": _normalize_lpg_evidence(payload.evidence),
        "invoice_ref": _normalize_optional_text(payload.invoice_ref),
        "notes": _normalize_optional_text(payload.notes),
        "period": payload.period.isoformat(),
        "property_id": effective_property_id,
        "recorded_by": _normalize_optional_text(recorded_by_effective),
        "submission_id": _normalize_optional_text(payload.submission_id),
        "supplier": _normalize_optional_text(payload.supplier),
    }
    serialized = json.dumps(
        canonical,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()


MONTH_NAME_TO_NUM: Dict[str, int] = {
    "jan": 1,
    "feb": 2,
    "mar": 3,
    "apr": 4,
    "may": 5,
    "jun": 6,
    "jul": 7,
    "aug": 8,
    "sep": 9,
    "oct": 10,
    "nov": 11,
    "dec": 12,
}

CATEGORY_HEADER_KEYS = ("category", "utility", "source", "type", "activity", "item")
PERIOD_HEADER_KEYS = ("month", "period", "date", "year")
QUANTITY_HEADER_KEYS = (
    "quantity",
    "qty",
    "usage",
    "consumption",
    "kwh",
    "m3",
    "kg",
    "liters",
    "litres",
    "amount",
    "value",
)


def infer_scope(category: str, unit: str) -> str:
    """Infer GHG scope from category and unit labels."""
    combined = f"{category} {unit}".upper()
    if any(
        token in combined
        for token in ("FUEL", "LPG", "DIESEL", "PETROL", "GENERATOR", "GAS")
    ):
        return "Scope 1"
    if any(
        token in combined
        for token in ("ELECTRICITY", "KWH", "UTILITIES · ELECTRICITY", "GRID")
    ):
        return "Scope 2"
    return "Scope 3"


def normalize_period_string(raw_period: Optional[str]) -> Optional[str]:
    """Normalize supported billing month formats to `YYYY-MM`, or return None if invalid."""
    if raw_period is None:
        return None
    text = str(raw_period).strip()
    if not text:
        return None

    # YYYY-MM or YYYY/MM or YYYY-MM-DD or YYYY/MM/DD
    iso_match = re.match(r"^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?$", text)
    if iso_match:
        year = int(iso_match.group(1))
        month = int(iso_match.group(2))
        day = int(iso_match.group(3)) if iso_match.group(3) else 1
        if 2000 <= year <= 2100 and 1 <= month <= 12 and 1 <= day <= 31:
            return f"{year:04d}-{month:02d}"
        return None

    # "2025 Jul" or "2025 July"
    ym_match = re.match(r"^(\d{4})\s+([A-Za-z]{3,9})$", text)
    if ym_match:
        year = int(ym_match.group(1))
        month = MONTH_NAME_TO_NUM.get(ym_match.group(2)[:3].lower())
        if month and 2000 <= year <= 2100:
            return f"{year:04d}-{month:02d}"
        return None

    # "Jul 2025" or "July-2025"
    my_match = re.match(r"^([A-Za-z]{3,9})[\s\-/]+(\d{4})$", text)
    if my_match:
        month = MONTH_NAME_TO_NUM.get(my_match.group(1)[:3].lower())
        year = int(my_match.group(2))
        if month and 2000 <= year <= 2100:
            return f"{year:04d}-{month:02d}"
        return None

    return None


def parse_numeric_value(raw: Optional[Union[float, int, str]]) -> Tuple[Optional[float], bool]:
    """Parse a raw value into a finite float.

    Returns (parsed_value, is_missing).
    If the value is non-empty but unparseable, returns (None, False).
    """
    if raw is None:
        return None, True
    if isinstance(raw, bool):
        return None, False
    if isinstance(raw, (int, float)):
        val = float(raw)
        return (val, False) if math.isfinite(val) else (None, False)

    text = str(raw).strip()
    if not text:
        return None, True
    cleaned = text.replace(",", "")
    try:
        val = float(cleaned)
        return (val, False) if math.isfinite(val) else (None, False)
    except ValueError:
        return None, False


def detect_missing_flat_columns(headers: List[str]) -> List[str]:
    """Check whether a flat CSV/XLSX header row is missing core required columns."""
    if not headers:
        return []
    lowered = [h.strip().lower() for h in headers if h and h.strip()]
    missing: List[str] = []
    if not any(any(k in h for k in CATEGORY_HEADER_KEYS) for h in lowered):
        missing.append("Category")
    if not any(any(k in h for k in PERIOD_HEADER_KEYS) for h in lowered):
        missing.append("Period / Billing Month")
    if not any(any(k in h for k in QUANTITY_HEADER_KEYS) for h in lowered):
        missing.append("Quantity / Value")
    return missing


@runtime_checkable
class LpgTtvcRepositoryProtocol(Protocol):
    """Contract for LPG cylinder and TTVC Excel import persistence."""

    def create_lpg_entry(
        self,
        payload: LpgEntryCreate,
        *,
        authorized_property_id: Optional[str] = None,
    ) -> LpgEntryResponse: ...

    def list_lpg_entries(
        self,
        property_id: Optional[str] = None,
        allowed_property_ids: Optional[Collection[str]] = None,
        period: Optional[str] = None,
    ) -> List[LpgEntryResponse]: ...

    def validate_ttvc_rows(
        self,
        payload: TtvcValidateRequest,
        *,
        authorized_property_id: Optional[str] = None,
    ) -> TtvcValidateResponse: ...

    def import_ttvc_rows(
        self,
        payload: TtvcImportRequest,
        *,
        authorized_property_id: Optional[str] = None,
    ) -> TtvcImportResponse: ...

    def list_imported_ttvc_rows(
        self,
        property_id: Optional[str] = None,
        period: Optional[str] = None,
    ) -> List[TtvcValidatedRow]: ...

    def list_import_jobs(
        self,
        property_id: Optional[str] = None,
    ) -> List[TtvcImportResponse]: ...


class InMemoryLpgTtvcRepository(LpgTtvcRepositoryProtocol):
    """Process-local repository for LPG cylinder refills and TTVC workbook imports."""

    def __init__(self) -> None:
        self._lpg_lock = threading.Lock()
        self._lpg_entries: List[LpgEntryResponse] = []
        self._lpg_operation_index: Dict[Tuple[str, str], _RecordedLpgOperation] = {}
        self._imported_ttvc_rows: List[Tuple[str, TtvcValidatedRow]] = []
        self._imported_fingerprints: Set[Tuple[str, str, str, str, float]] = set()
        self._import_jobs: List[TtvcImportResponse] = []

    @staticmethod
    def _resolve_property_id(
        requested_property_id: Optional[str],
        authorized_property_id: Optional[str],
    ) -> str:
        if authorized_property_id is not None:
            cleaned_auth = authorized_property_id.strip()
            if not cleaned_auth:
                raise LpgTtvcValidationError("authorized_property_id cannot be blank.")
            if requested_property_id is not None:
                cleaned_req = requested_property_id.strip()
                if not cleaned_req:
                    raise LpgTtvcValidationError("property_id cannot be blank.")
                if cleaned_req != cleaned_auth:
                    raise LpgTtvcAuthorizationError(
                        f"Access denied for property '{cleaned_req}'."
                    )
            return cleaned_auth
        if not requested_property_id or not requested_property_id.strip():
            raise LpgTtvcValidationError("property_id is required.")
        return requested_property_id.strip()

    # ------------------------------------------------------------------
    # LPG Cylinder Entries
    # ------------------------------------------------------------------

    def create_lpg_entry(
        self,
        payload: LpgEntryCreate,
        *,
        authorized_property_id: Optional[str] = None,
    ) -> LpgEntryResponse:
        effective_property_id = self._resolve_property_id(
            payload.property_id, authorized_property_id
        )

        cleaned_operation_id: Optional[str] = None
        if payload.operation_id is not None:
            cleaned_operation_id = payload.operation_id.strip()
            if not cleaned_operation_id:
                raise LpgTtvcValidationError("operation_id cannot be blank.")
            if len(cleaned_operation_id) > 128:
                raise LpgTtvcValidationError("operation_id exceeds maximum length of 128 characters.")

        if not math.isfinite(payload.cylinder_size_kg) or payload.cylinder_size_kg <= 0:
            raise LpgTtvcValidationError("cylinder_size_kg must be greater than zero.")
        if payload.cylinder_size_kg > 5000:
            raise LpgTtvcValidationError("cylinder_size_kg exceeds realistic cylinder size limits.")
        if payload.cylinder_count <= 0:
            raise LpgTtvcValidationError("cylinder_count must be an integer greater than zero.")
        if payload.cost_lkr is not None:
            if not math.isfinite(payload.cost_lkr) or payload.cost_lkr < 0:
                raise LpgTtvcValidationError("cost_lkr cannot be negative.")

        size_kg = round(float(payload.cylinder_size_kg), 4)
        total_weight_kg = round(size_kg * int(payload.cylinder_count), 4)
        recorded_by = (
            payload.recorded_by.strip()
            if payload.recorded_by and payload.recorded_by.strip()
            else "Representative"
        )

        entry = LpgEntryResponse(
            id=str(uuid.uuid4()),
            property_id=effective_property_id,
            operation_id=cleaned_operation_id,
            submission_id=payload.submission_id,
            period=payload.period,
            cylinder_size_kg=size_kg,
            cylinder_count=int(payload.cylinder_count),
            total_weight_kg=total_weight_kg,
            unit="kg",
            supplier=payload.supplier.strip() if payload.supplier else None,
            cost_lkr=round(float(payload.cost_lkr), 2) if payload.cost_lkr is not None else None,
            invoice_ref=payload.invoice_ref.strip() if payload.invoice_ref else None,
            notes=payload.notes.strip() if payload.notes else None,
            recorded_by=recorded_by,
            evidence=payload.evidence,
            created_at=datetime.utcnow(),
        )

        # Atomic per-(authorized property_id, operation_id) deduplication with payload verification
        with self._lpg_lock:
            if cleaned_operation_id is not None:
                op_key = (effective_property_id, cleaned_operation_id)
                payload_fingerprint = _compute_lpg_payload_fingerprint(
                    payload, effective_property_id
                )
                existing = self._lpg_operation_index.get(op_key)
                if existing is not None:
                    if existing.fingerprint == payload_fingerprint:
                        return existing.entry
                    raise LpgTtvcIdempotencyConflictError(
                        f"Idempotency conflict for operation_id '{cleaned_operation_id}': "
                        "a different LPG payload was already recorded with this key."
                    )
                self._lpg_operation_index[op_key] = _RecordedLpgOperation(
                    fingerprint=payload_fingerprint,
                    entry=entry,
                )

            self._lpg_entries.append(entry)
            return entry

    def list_lpg_entries(
        self,
        property_id: Optional[str] = None,
        allowed_property_ids: Optional[Collection[str]] = None,
        period: Optional[str] = None,
    ) -> List[LpgEntryResponse]:
        with self._lpg_lock:
            items = list(self._lpg_entries)
        cleaned_property_id = property_id.strip() if property_id is not None else None
        if property_id is not None and not cleaned_property_id:
            raise LpgTtvcValidationError("property_id filter cannot be blank.")
        if allowed_property_ids is not None:
            allowed_set = {p.strip() for p in allowed_property_ids if p and p.strip()}
            if cleaned_property_id and cleaned_property_id not in allowed_set:
                raise LpgTtvcAuthorizationError(
                    f"Read access denied for property '{cleaned_property_id}'."
                )
            items = [e for e in items if e.property_id in allowed_set]
        if cleaned_property_id:
            items = [e for e in items if e.property_id == cleaned_property_id]
        if period is not None:
            normalized = period.strip()[:7]
            if not normalized:
                raise LpgTtvcValidationError("period filter cannot be blank.")
            items = [e for e in items if e.period.isoformat().startswith(normalized)]
        items.sort(key=lambda e: (e.period, e.created_at), reverse=True)
        return items

    # ------------------------------------------------------------------
    # TTVC Excel Validation & Import
    # ------------------------------------------------------------------

    def validate_ttvc_rows(
        self,
        payload: TtvcValidateRequest,
        *,
        authorized_property_id: Optional[str] = None,
    ) -> TtvcValidateResponse:
        effective_property_id = self._resolve_property_id(
            payload.property_id, authorized_property_id
        )
        if not payload.file_name or not payload.file_name.strip():
            raise LpgTtvcValidationError("file_name cannot be blank.")
        missing_columns = (
            [] if payload.is_matrix_format else detect_missing_flat_columns(payload.headers)
        )

        seen_in_batch: Dict[Tuple[str, str, str, float], int] = {}
        all_rows: List[TtvcValidatedRow] = []
        valid_rows: List[TtvcValidatedRow] = []
        invalid_rows: List[TtvcValidatedRow] = []

        for raw in payload.rows:
            validated = self._validate_single_row(
                raw=raw,
                property_id=effective_property_id,
                missing_columns=missing_columns,
                seen_in_batch=seen_in_batch,
            )
            all_rows.append(validated)
            if validated.is_valid:
                valid_rows.append(validated)
            else:
                invalid_rows.append(validated)

        return TtvcValidateResponse(
            property_id=effective_property_id,
            file_name=payload.file_name,
            total_rows=len(all_rows),
            valid_count=len(valid_rows),
            invalid_count=len(invalid_rows),
            missing_columns=missing_columns,
            valid_rows=valid_rows,
            invalid_rows=invalid_rows,
            all_rows=all_rows,
        )

    def import_ttvc_rows(
        self,
        payload: TtvcImportRequest,
        *,
        authorized_property_id: Optional[str] = None,
    ) -> TtvcImportResponse:
        effective_property_id = self._resolve_property_id(
            payload.property_id, authorized_property_id
        )
        validation = self.validate_ttvc_rows(
            TtvcValidateRequest(
                property_id=effective_property_id,
                file_name=payload.file_name,
                file_hash=payload.file_hash,
                headers=payload.headers,
                is_matrix_format=payload.is_matrix_format,
                rows=payload.rows,
            ),
            authorized_property_id=effective_property_id,
        )

        if not payload.skip_invalid and validation.invalid_count > 0:
            raise LpgTtvcValidationError(
                f"Import rejected: {validation.invalid_count} row(s) failed validation."
            )

        if validation.valid_count == 0:
            raise LpgTtvcValidationError(
                "No valid rows available to import. Please fix the flagged spreadsheet errors."
            )

        for row in validation.valid_rows:
            if row.quantity is not None:
                fp = (
                    effective_property_id,
                    row.period,
                    row.category.lower(),
                    (row.unit or "").lower(),
                    round(row.quantity, 4),
                )
                self._imported_fingerprints.add(fp)
            self._imported_ttvc_rows.append((effective_property_id, row))

        error_summary: List[TtvcRowIssue] = []
        for bad_row in validation.invalid_rows:
            error_summary.extend(bad_row.errors)

        job = TtvcImportResponse(
            import_job_id=str(uuid.uuid4()),
            property_id=effective_property_id,
            file_name=payload.file_name,
            file_hash=payload.file_hash,
            status="completed",
            rows_imported=validation.valid_count,
            rows_skipped=validation.invalid_count,
            imported_rows=validation.valid_rows,
            skipped_rows=validation.invalid_rows,
            error_summary=error_summary,
            imported_by=payload.imported_by.strip() or "Representative",
            completed_at=datetime.utcnow(),
        )
        self._import_jobs.append(job)
        return job

    def list_imported_ttvc_rows(
        self,
        property_id: Optional[str] = None,
        period: Optional[str] = None,
    ) -> List[TtvcValidatedRow]:
        normalized = period.strip()[:7] if period and period.strip() else None
        results: List[TtvcValidatedRow] = []
        for prop_id, row in self._imported_ttvc_rows:
            if property_id and prop_id != property_id:
                continue
            if normalized and not row.period.startswith(normalized):
                continue
            results.append(row)
        return results

    def list_import_jobs(
        self,
        property_id: Optional[str] = None,
    ) -> List[TtvcImportResponse]:
        if not property_id:
            return list(self._import_jobs)
        return [job for job in self._import_jobs if job.property_id == property_id]

    def clear(self) -> None:
        with self._lpg_lock:
            self._lpg_entries.clear()
            self._lpg_operation_index.clear()
        self._imported_ttvc_rows.clear()
        self._imported_fingerprints.clear()
        self._import_jobs.clear()

    # ------------------------------------------------------------------
    # Row Validation Helper
    # ------------------------------------------------------------------

    def _validate_single_row(
        self,
        raw: TtvcRawRow,
        property_id: str,
        missing_columns: List[str],
        seen_in_batch: Dict[Tuple[str, str, str, float], int],
    ) -> TtvcValidatedRow:
        issues: List[TtvcRowIssue] = []
        row_num = raw.row_number

        for col in missing_columns:
            issues.append(
                TtvcRowIssue(
                    row_number=row_num,
                    field=col.lower(),
                    code="missing_column",
                    message=f"Missing required column: {col}.",
                )
            )

        category = (raw.category or "").strip()
        if not category:
            issues.append(
                TtvcRowIssue(
                    row_number=row_num,
                    field="category",
                    code="missing_required",
                    message="Category is required.",
                )
            )

        raw_period_text = (raw.period or "").strip()
        normalized_period = normalize_period_string(raw_period_text)
        if not normalized_period:
            issues.append(
                TtvcRowIssue(
                    row_number=row_num,
                    field="period",
                    code="invalid_period",
                    message=(
                        f"Invalid billing month '{raw_period_text}' (expected YYYY-MM)."
                        if raw_period_text
                        else "Billing month / period is required."
                    ),
                )
            )

        parsed_qty, qty_missing = parse_numeric_value(raw.quantity)
        if qty_missing:
            issues.append(
                TtvcRowIssue(
                    row_number=row_num,
                    field="quantity",
                    code="missing_required",
                    message="Quantity value is required.",
                )
            )
        elif parsed_qty is None:
            issues.append(
                TtvcRowIssue(
                    row_number=row_num,
                    field="quantity",
                    code="non_numeric",
                    message=f"Quantity '{raw.quantity}' is not a valid number.",
                )
            )
        elif parsed_qty < 0:
            issues.append(
                TtvcRowIssue(
                    row_number=row_num,
                    field="quantity",
                    code="negative_value",
                    message=f"Quantity cannot be negative ({parsed_qty}).",
                )
            )

        parsed_cost, cost_missing = parse_numeric_value(raw.cost_lkr)
        if not cost_missing:
            if parsed_cost is None:
                issues.append(
                    TtvcRowIssue(
                        row_number=row_num,
                        field="cost_lkr",
                        code="non_numeric",
                        message=f"Cost '{raw.cost_lkr}' is not a valid number.",
                    )
                )
            elif parsed_cost < 0:
                issues.append(
                    TtvcRowIssue(
                        row_number=row_num,
                        field="cost_lkr",
                        code="negative_value",
                        message=f"Cost (LKR) cannot be negative ({parsed_cost}).",
                    )
                )

        unit = (raw.unit or "").strip() or None
        prop = (raw.property or "").strip() or None

        # Duplicate detection (only when core key fields are present and valid)
        if normalized_period and category and parsed_qty is not None and parsed_qty >= 0:
            rounded_qty = round(parsed_qty, 4)
            batch_key = (
                normalized_period,
                category.lower(),
                (unit or "").lower(),
                rounded_qty,
            )
            if batch_key in seen_in_batch:
                first_row = seen_in_batch[batch_key]
                issues.append(
                    TtvcRowIssue(
                        row_number=row_num,
                        field="row",
                        code="duplicate_row",
                        message=f"Duplicate entry matching row {first_row}.",
                    )
                )
            else:
                seen_in_batch[batch_key] = row_num

            stored_fp = (
                property_id,
                normalized_period,
                category.lower(),
                (unit or "").lower(),
                rounded_qty,
            )
            if stored_fp in self._imported_fingerprints:
                issues.append(
                    TtvcRowIssue(
                        row_number=row_num,
                        field="row",
                        code="already_imported",
                        message="This entry was already imported previously for this property.",
                    )
                )

        scope = (
            raw.scope.strip()
            if raw.scope and raw.scope.strip() in ("Scope 1", "Scope 2", "Scope 3")
            else infer_scope(category, unit or "")
        )

        if parsed_qty is not None:
            formatted_qty = (
                f"{int(parsed_qty):,}" if parsed_qty.is_integer() else f"{parsed_qty:,.2f}"
            )
            display_value = f"{formatted_qty} {unit}" if unit else formatted_qty
        else:
            display_value = str(raw.quantity).strip() if raw.quantity not in (None, "") else "—"

        return TtvcValidatedRow(
            row_number=row_num,
            is_valid=len(issues) == 0,
            period=normalized_period or raw_period_text or "—",
            property=prop,
            category=category or "—",
            quantity=round(parsed_qty, 4) if parsed_qty is not None else None,
            unit=unit,
            cost_lkr=round(parsed_cost, 2) if parsed_cost is not None else None,
            scope=scope,
            display_value=display_value,
            errors=issues,
            raw_details=raw.raw_details,
        )


lpg_ttvc_store = InMemoryLpgTtvcRepository()
