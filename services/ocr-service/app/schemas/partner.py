"""Pydantic schemas for the Project Arrow read-only Partner API."""

from datetime import datetime
from typing import Dict, List, Optional
from pydantic import BaseModel, Field


class PartnerStatusResponse(BaseModel):
    """Operational status and capability metadata for partner integrations."""

    status: str = Field(..., examples=["operational"])
    service: str = Field(..., examples=["arrow-ocr-service"])
    api_version: str = Field(..., examples=["0.1.0"])
    schema_version: str = Field(..., examples=["2026.1"])
    auth_scheme: str = Field(default="X-API-Key")
    supported_modules: List[str] = Field(
        default_factory=lambda: [
            "ocr_bills",
            "water_meters",
            "scope3_capture",
            "lpg_cylinders",
            "ttvc_import",
            "partner_api",
        ]
    )
    timestamp: datetime = Field(default_factory=datetime.utcnow)


class PartnerWaterSummary(BaseModel):
    """Aggregated read-only water meter metrics for a property."""

    registered_meters_count: int = Field(..., ge=0)
    active_meters_count: int = Field(..., ge=0)
    readings_count: int = Field(..., ge=0)
    total_volume_m3: float = Field(..., ge=0)
    rollover_readings_count: int = Field(..., ge=0)


class PartnerScope3Summary(BaseModel):
    """Aggregated read-only Scope 3 activity metrics for a property."""

    entries_count: int = Field(..., ge=0)
    counts_by_category: Dict[str, int] = Field(default_factory=dict)
    total_food_kg: float = Field(..., ge=0)
    total_waste_kg: float = Field(..., ge=0)
    total_laundry_kg: float = Field(..., ge=0)
    total_transport_km: float = Field(..., ge=0)
    estimated_food_co2e_kg: float = Field(..., ge=0)


class PartnerLpgTtvcSummary(BaseModel):
    """Aggregated read-only LPG cylinder and TTVC workbook import metrics."""

    lpg_entries_count: int = Field(..., ge=0)
    total_lpg_cylinders: int = Field(..., ge=0)
    total_lpg_weight_kg: float = Field(..., ge=0)
    total_lpg_cost_lkr: float = Field(..., ge=0)
    ttvc_imported_rows_count: int = Field(..., ge=0)
    ttvc_import_jobs_count: int = Field(
        ...,
        ge=0,
        description=(
            "Distinct TTVC import jobs contributing rows in the requested period "
            "(or all distinct import jobs when no period filter is applied)."
        ),
    )
    ttvc_lifetime_import_jobs_count: int = Field(
        ...,
        ge=0,
        description="Total distinct TTVC import jobs ever recorded for this property.",
    )


class PartnerPropertySummaryResponse(BaseModel):
    """Cross-module read-only sustainability data summary for a property."""

    property_id: str
    period: Optional[str] = Field(
        default=None,
        description="Applied billing month filter (YYYY-MM), or null if all periods included.",
    )
    schema_version: str = Field(default="2026.1")
    total_records_count: int = Field(..., ge=0)
    water: PartnerWaterSummary
    scope3: PartnerScope3Summary
    lpg_ttvc: PartnerLpgTtvcSummary
    generated_at: datetime = Field(default_factory=datetime.utcnow)
