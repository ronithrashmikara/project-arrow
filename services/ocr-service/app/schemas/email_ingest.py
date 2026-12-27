"""Pydantic schemas for Deliverable #5: Email Bill Ingestion."""

from datetime import datetime
from enum import Enum
from typing import List, Optional
from pydantic import BaseModel, Field


class DetectedBillType(str, Enum):
    """Supported utility bill categories inferred from email content and attachments."""

    ELECTRICITY = "electricity"
    WATER = "water"
    LPG = "lpg"
    FUEL = "fuel"


class EmailIngestStatus(str, Enum):
    """Intake status for an ingested email bill attachment (HITL enforced)."""

    PENDING_REVIEW = "pending_review"
    DUPLICATE = "duplicate"
    CONFIRMED = "confirmed"
    REJECTED = "rejected"


class EmailAttachmentInput(BaseModel):
    """Single base64-encoded email attachment in a webhook payload."""

    file_name: str = Field(..., min_length=1, max_length=255, examples=["ceb_bill_2026_10.pdf"])
    content_type: Optional[str] = Field(
        default=None,
        max_length=128,
        examples=["application/pdf"],
    )
    content_base64: str = Field(
        ...,
        min_length=1,
        description="Base64-encoded attachment bytes (PDF, JPG, or PNG).",
    )


class EmailIngestRequest(BaseModel):
    """Structured JSON webhook payload representing an incoming utility bill email."""

    property_id: str = Field(
        ...,
        min_length=1,
        max_length=64,
        description="Explicit authorized target property identifier (no hardcoded default).",
        examples=["prop-yala-001"],
    )
    sender: str = Field(..., min_length=3, max_length=255, examples=["ebill@ceb.lk"])
    subject: str = Field(
        ...,
        min_length=1,
        max_length=500,
        examples=["CEB Monthly Electricity e-Bill - October 2026"],
    )
    body: Optional[str] = Field(
        default="",
        max_length=20000,
        description="Plain-text email body used to assist bill type classification.",
    )
    received_at: datetime = Field(default_factory=datetime.utcnow)
    attachments: List[EmailAttachmentInput] = Field(
        ...,
        min_length=1,
        description="One or more PDF/JPG/PNG bill attachments.",
    )


class EmailIngestRecord(BaseModel):
    """Persisted email bill intake record queued for mandatory human review."""

    id: str
    property_id: str
    sender: str
    subject: str
    received_at: datetime
    file_name: str
    content_type: str
    file_size_bytes: int = Field(..., ge=0)
    file_hash: str = Field(..., min_length=64, max_length=64, description="SHA-256 hex digest.")
    evidence_ref: str = Field(
        ...,
        min_length=1,
        description="Retrievable reference to the persisted original attachment bytes.",
    )
    detected_bill_type: DetectedBillType
    status: EmailIngestStatus = Field(default=EmailIngestStatus.PENDING_REVIEW)
    is_duplicate: bool = Field(default=False)
    duplicate_of_id: Optional[str] = None
    requires_human_confirmation: bool = Field(
        default=True,
        description="Always true under Project Arrow HITL policy — never auto-confirmed.",
    )
    ingested_at: datetime = Field(default_factory=datetime.utcnow)


class EmailIngestResponse(BaseModel):
    """Response returned by POST /api/v1/ingest/email and /api/v1/ingest/email/eml."""

    property_id: str
    sender: str
    subject: str
    status: EmailIngestStatus
    ingested_count: int = Field(..., ge=0)
    duplicate_count: int = Field(..., ge=0)
    requires_human_confirmation: bool = True
    records: List[EmailIngestRecord]
