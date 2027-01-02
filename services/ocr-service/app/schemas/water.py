"""Pydantic schemas for the Project Arrow Water Meter Reading Module.

Mirrors the PostgreSQL schema defined in db/migrations/002_monthly_data_evidence.sql
(`water_meters`, `water_entries`, and `evidence`).
"""

from datetime import date, datetime
from enum import Enum
from typing import Optional
from pydantic import BaseModel, Field


class WaterMeterSource(str, Enum):
    """Allowed water meter sources matching chk_water_meters_source."""

    NWSDB = "nwsdb"
    BOREHOLE = "borehole"
    WELL = "well"
    BOWSER = "bowser"
    RAINWATER = "rainwater"
    DESALINATION = "desalination"
    SUB_METER = "sub_meter"
    OTHER = "other"


class WaterMeterCreate(BaseModel):
    """Request payload to register a water meter for a property."""

    property_id: str = Field(..., min_length=1, max_length=64, description="Property UUID or identifier.")
    name: str = Field(..., min_length=1, max_length=128, description="Human-friendly meter label (e.g. Main NWSDB Gate Meter).")
    source: WaterMeterSource = Field(default=WaterMeterSource.NWSDB, description="Water supply source.")
    meter_number: Optional[str] = Field(default=None, max_length=64, description="Physical serial or account meter number.")
    max_reading: Optional[float] = Field(
        default=None,
        gt=0,
        description="Maximum dial value before rollover to 0 (e.g. 99999 for a 5-digit meter).",
    )
    is_active: bool = Field(default=True, description="Whether the meter is active for monthly readings.")


class WaterMeterUpdate(BaseModel):
    """Partial update for an existing water meter."""

    name: Optional[str] = Field(default=None, min_length=1, max_length=128)
    source: Optional[WaterMeterSource] = None
    meter_number: Optional[str] = Field(default=None, max_length=64)
    max_reading: Optional[float] = Field(default=None, gt=0)
    is_active: Optional[bool] = None


class WaterMeterResponse(BaseModel):
    """Registered water meter enriched with its latest recorded reading."""

    id: str
    property_id: str
    name: str
    source: WaterMeterSource
    meter_number: Optional[str] = None
    max_reading: Optional[float] = None
    is_active: bool = True
    created_at: datetime = Field(default_factory=datetime.utcnow)
    latest_reading: Optional[float] = None
    latest_reading_period: Optional[date] = None


class WaterEvidenceAttachment(BaseModel):
    """Optional meter dial photo metadata aligned with the `evidence` table."""

    file_name: str = Field(..., min_length=1, max_length=255)
    file_hash: str = Field(..., min_length=8, max_length=64, description="SHA-256 digest of the meter photo.")
    file_url: Optional[str] = Field(default=None, description="Storage URL or preview reference.")
    mime_type: Optional[str] = Field(default=None, max_length=64)
    file_size_bytes: Optional[int] = Field(default=None, ge=0)
    uploaded_by: Optional[str] = Field(default=None, max_length=128)
    uploaded_at: datetime = Field(default_factory=datetime.utcnow)


class WaterReadingCreate(BaseModel):
    """Request payload to record a monthly water meter reading."""

    property_id: str = Field(..., min_length=1, max_length=64)
    submission_id: Optional[str] = Field(default=None, max_length=64)
    meter_id: str = Field(..., min_length=1, max_length=64)
    period: date = Field(..., description="Billing month date (typically YYYY-MM-01).")
    previous_reading: Optional[float] = Field(
        default=None,
        description="Previous dial reading; auto-filled from last entry when omitted.",
    )
    current_reading: float = Field(..., description="Current dial reading.")
    is_rollover: bool = Field(
        default=False,
        description="Set true if the meter dial wrapped past max_reading back to 0.",
    )
    notes: Optional[str] = Field(default=None, max_length=500)
    recorded_by: Optional[str] = Field(default="Representative", max_length=128)
    evidence: Optional[WaterEvidenceAttachment] = None


class WaterReadingResponse(BaseModel):
    """Saved monthly water meter reading with auto-calculated volume_m3."""

    id: str
    submission_id: Optional[str] = None
    property_id: str
    meter_id: str
    meter_name: str
    period: date
    previous_reading: float
    current_reading: float
    volume_m3: float
    is_rollover: bool = False
    formula_used: str
    notes: Optional[str] = None
    recorded_by: Optional[str] = None
    evidence: Optional[WaterEvidenceAttachment] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)
