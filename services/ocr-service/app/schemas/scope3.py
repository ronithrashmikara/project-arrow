"""Pydantic schemas for the Project Arrow Scope 3 Capture Module.

Mirrors the PostgreSQL tables in db/migrations/002_monthly_data_evidence.sql
(`food_categories`, `food_purchases`, `waste_entries`, `evidence`) and
db/migrations/003_ocr_and_activity_capture.sql (`manual_activity_entries`).
"""

from datetime import date, datetime
from enum import Enum
from typing import Optional
from pydantic import BaseModel, Field


class Scope3Category(str, Enum):
    """Supported Scope 3 capture categories."""

    FOOD = "food"
    WASTE = "waste"
    LAUNDRY = "laundry"
    TRANSPORT = "transport"


class WasteStream(str, Enum):
    """Allowed waste streams matching chk_waste_entries_stream."""

    ORGANIC = "organic"
    FOOD = "food"
    PLASTIC = "plastic"
    GLASS = "glass"
    PAPER_CARDBOARD = "paper_cardboard"
    METAL = "metal"
    E_WASTE = "e_waste"
    HAZARDOUS = "hazardous"
    GENERAL_MIXED = "general_mixed"
    GARDEN = "garden"
    OTHER = "other"


class WasteDisposalRoute(str, Enum):
    """Allowed disposal routes matching chk_waste_entries_disposal_route."""

    COMPOSTING = "composting"
    BIOGAS = "biogas"
    RECYCLING = "recycling"
    REUSE_DONATION = "reuse_donation"
    MUNICIPAL_LANDFILL = "municipal_landfill"
    INCINERATION = "incineration"
    LICENSED_CONTRACTOR = "licensed_contractor"
    OTHER = "other"


class TransportType(str, Enum):
    """Hospitality guest transport modes."""

    AIRPORT_TRANSFER = "airport_transfer"
    SAFARI_JEEP = "safari_jeep"
    TOUR_VAN = "tour_van"
    BOAT = "boat"
    TUK_TUK = "tuk_tuk"
    SHUTTLE_BUS = "shuttle_bus"
    OTHER = "other"


class VehicleFuel(str, Enum):
    """Vehicle powertrain / fuel types for guest transport."""

    PETROL = "petrol"
    DIESEL = "diesel"
    HYBRID = "hybrid"
    EV = "ev"


class FoodCategoryItem(BaseModel):
    """Reference food category item matching `food_categories`."""

    id: int
    name: str
    default_factor_kg_co2e: float = Field(..., ge=0)


class Scope3EvidenceAttachment(BaseModel):
    """Optional receipt/invoice photo metadata aligned with `evidence`."""

    file_name: str = Field(..., min_length=1, max_length=255)
    file_hash: str = Field(..., min_length=8, max_length=64)
    file_url: Optional[str] = None
    mime_type: Optional[str] = Field(default=None, max_length=64)
    file_size_bytes: Optional[int] = Field(default=None, ge=0)
    uploaded_by: Optional[str] = Field(default=None, max_length=128)
    uploaded_at: datetime = Field(default_factory=datetime.utcnow)


class Scope3EntryCreate(BaseModel):
    """Request payload to create a Scope 3 activity entry."""

    property_id: Optional[str] = Field(
        default=None,
        min_length=1,
        max_length=64,
        description="Target property ID (validated against authenticated membership; derived automatically for single-property users when omitted).",
    )
    operation_id: Optional[str] = Field(
        default=None,
        min_length=1,
        max_length=128,
        description="Optional client-generated idempotency key unique per (property_id, operation_id).",
    )
    submission_id: Optional[str] = Field(default=None, max_length=64)
    category: Scope3Category
    period: date = Field(..., description="Billing month date (YYYY-MM-01).")

    # Food Purchases (`food_purchases`)
    food_category_id: Optional[int] = None
    quantity_kg: Optional[float] = None
    supplier: Optional[str] = Field(default=None, max_length=128)
    cost_lkr: Optional[float] = None

    # Waste Haulage (`waste_entries`)
    waste_stream: Optional[WasteStream] = None
    disposal_route: Optional[WasteDisposalRoute] = None
    weight_kg: Optional[float] = None
    contractor_name: Optional[str] = Field(default=None, max_length=128)

    # Outsourced Laundry (`manual_activity_entries`)
    linen_weight_kg: Optional[float] = None
    vendor_name: Optional[str] = Field(default=None, max_length=128)

    # Guest Transport (`manual_activity_entries`)
    transport_type: Optional[TransportType] = None
    vehicle_fuel: Optional[VehicleFuel] = None
    distance_km: Optional[float] = None
    passenger_count: Optional[int] = None

    # Shared metadata
    notes: Optional[str] = Field(default=None, max_length=500)
    recorded_by: Optional[str] = Field(default="Representative", max_length=128)
    evidence: Optional[Scope3EvidenceAttachment] = None


class Scope3EntryResponse(BaseModel):
    """Persisted Scope 3 entry returned by the API."""

    id: str
    property_id: str
    operation_id: Optional[str] = None
    submission_id: Optional[str] = None
    category: Scope3Category
    period: date
    quantity: float
    unit: str
    display_label: str
    sub_label: Optional[str] = None
    estimated_co2e_kg: Optional[float] = None

    # Category-specific metadata
    food_category_id: Optional[int] = None
    food_category_name: Optional[str] = None
    supplier: Optional[str] = None
    cost_lkr: Optional[float] = None
    waste_stream: Optional[WasteStream] = None
    disposal_route: Optional[WasteDisposalRoute] = None
    contractor_name: Optional[str] = None
    vendor_name: Optional[str] = None
    transport_type: Optional[TransportType] = None
    vehicle_fuel: Optional[VehicleFuel] = None
    passenger_count: Optional[int] = None

    notes: Optional[str] = None
    recorded_by: Optional[str] = None
    evidence: Optional[Scope3EvidenceAttachment] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)
