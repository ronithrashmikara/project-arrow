"""Pydantic schemas for Deliverable #8: LPG Cylinder Entry & TTVC Excel Import.

Aligned with:
- db/migrations/002_monthly_data_evidence.sql (`energy_entries`, `evidence`)
- db/migrations/005_verification_governance.sql (`import_jobs`)
"""

from datetime import date, datetime
from typing import Any, Dict, List, Optional, Union
from pydantic import BaseModel, Field


# ---------------------------------------------------------------------------
# LPG Cylinder Entry Schemas
# ---------------------------------------------------------------------------


class LpgEvidenceAttachment(BaseModel):
    """Optional receipt/invoice photo metadata aligned with `evidence`."""

    file_name: str = Field(..., min_length=1, max_length=255)
    file_hash: str = Field(..., min_length=8, max_length=64)
    file_url: Optional[str] = None
    mime_type: Optional[str] = Field(default=None, max_length=64)
    file_size_bytes: Optional[int] = Field(default=None, ge=0)
    uploaded_by: Optional[str] = Field(default=None, max_length=128)
    uploaded_at: datetime = Field(default_factory=datetime.utcnow)


class LpgEntryCreate(BaseModel):
    """Request payload to record an LPG cylinder refill entry."""

    property_id: Optional[str] = Field(
        default=None,
        min_length=1,
        max_length=64,
        description="Target property ID (validated against authenticated membership).",
    )
    operation_id: Optional[str] = Field(
        default=None,
        min_length=1,
        max_length=128,
        description="Optional client-generated idempotency key unique per (property_id, operation_id).",
    )
    submission_id: Optional[str] = Field(default=None, max_length=64)
    period: date = Field(..., description="Billing month date (YYYY-MM-01).")
    cylinder_size_kg: float = Field(..., description="Weight per cylinder in kg (e.g. 12.5, 37.5, 5).")
    cylinder_count: int = Field(..., description="Positive integer count of cylinders.")
    supplier: Optional[str] = Field(default=None, max_length=128)
    cost_lkr: Optional[float] = Field(default=None, description="Optional total cost in LKR (>= 0).")
    invoice_ref: Optional[str] = Field(default=None, max_length=128)
    notes: Optional[str] = Field(default=None, max_length=500)
    recorded_by: Optional[str] = Field(default="Representative", max_length=128)
    evidence: Optional[LpgEvidenceAttachment] = None


class LpgEntryResponse(BaseModel):
    """Persisted LPG cylinder entry returned by the API."""

    id: str
    property_id: str
    operation_id: Optional[str] = None
    submission_id: Optional[str] = None
    period: date
    cylinder_size_kg: float
    cylinder_count: int
    total_weight_kg: float
    unit: str = "kg"
    supplier: Optional[str] = None
    cost_lkr: Optional[float] = None
    invoice_ref: Optional[str] = None
    notes: Optional[str] = None
    recorded_by: Optional[str] = None
    evidence: Optional[LpgEvidenceAttachment] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)


# ---------------------------------------------------------------------------
# TTVC Excel Import & Validation Schemas
# ---------------------------------------------------------------------------


class TtvcRawRow(BaseModel):
    """Single parsed row submitted for TTVC validation or import."""

    row_number: int = Field(..., ge=1, description="1-based row number in the uploaded sheet.")
    period: Optional[str] = None
    property: Optional[str] = None
    category: Optional[str] = None
    quantity: Optional[Union[float, int, str]] = None
    unit: Optional[str] = None
    cost_lkr: Optional[Union[float, int, str]] = None
    scope: Optional[str] = None
    raw_details: Dict[str, Any] = Field(default_factory=dict)


class TtvcRowIssue(BaseModel):
    """Specific validation error tied to a row number and field."""

    row_number: int
    field: str
    code: str
    message: str


class TtvcValidatedRow(BaseModel):
    """Row enriched with validation status, normalized fields, and any issues."""

    row_number: int
    is_valid: bool
    period: str
    property: Optional[str] = None
    category: str
    quantity: Optional[float] = None
    unit: Optional[str] = None
    cost_lkr: Optional[float] = None
    scope: str
    display_value: str
    errors: List[TtvcRowIssue] = Field(default_factory=list)
    raw_details: Dict[str, Any] = Field(default_factory=dict)


class TtvcValidateRequest(BaseModel):
    """Payload to validate parsed TTVC workbook rows before importing."""

    property_id: Optional[str] = Field(
        default=None,
        min_length=1,
        max_length=64,
        description="Target property ID (validated against authenticated membership).",
    )
    file_name: str = Field(..., min_length=1, max_length=255)
    file_hash: Optional[str] = Field(default=None, max_length=64)
    headers: List[str] = Field(default_factory=list)
    is_matrix_format: bool = False
    rows: List[TtvcRawRow] = Field(default_factory=list)


class TtvcValidateResponse(BaseModel):
    """Validation breakdown returned by POST /api/v1/ttvc/validate."""

    property_id: str
    file_name: str
    total_rows: int
    valid_count: int
    invalid_count: int
    missing_columns: List[str] = Field(default_factory=list)
    valid_rows: List[TtvcValidatedRow]
    invalid_rows: List[TtvcValidatedRow]
    all_rows: List[TtvcValidatedRow]


class TtvcImportRequest(BaseModel):
    """Payload to commit validated TTVC rows."""

    property_id: Optional[str] = Field(
        default=None,
        min_length=1,
        max_length=64,
        description="Target property ID (validated against authenticated membership).",
    )
    file_name: str = Field(..., min_length=1, max_length=255)
    file_hash: Optional[str] = Field(default=None, max_length=64)
    imported_by: str = Field(default="Representative", min_length=1, max_length=128)
    headers: List[str] = Field(default_factory=list)
    is_matrix_format: bool = False
    skip_invalid: bool = True
    rows: List[TtvcRawRow] = Field(default_factory=list)


class TtvcImportResponse(BaseModel):
    """Import job outcome returned by POST /api/v1/ttvc/import."""

    import_job_id: str
    property_id: str
    file_name: str
    file_hash: Optional[str] = None
    status: str
    rows_imported: int
    rows_skipped: int
    imported_rows: List[TtvcValidatedRow]
    skipped_rows: List[TtvcValidatedRow]
    error_summary: List[TtvcRowIssue]
    imported_by: str
    completed_at: datetime = Field(default_factory=datetime.utcnow)
