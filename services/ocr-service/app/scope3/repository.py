"""In-memory repository for Scope 3 activity capture.

Structured behind Scope3RepositoryProtocol so it can be replaced by a
PostgreSQL / Supabase implementation backed by `food_categories`,
`food_purchases`, `waste_entries`, and `manual_activity_entries`.
"""

from __future__ import annotations

from datetime import date, datetime
import math
from typing import Collection, Dict, List, Optional, Protocol, Tuple, runtime_checkable
import uuid

from app.schemas.scope3 import (
    FoodCategoryItem,
    Scope3Category,
    Scope3EntryCreate,
    Scope3EntryResponse,
)
from app.scope3.catalog import FOOD_CATEGORIES, FOOD_CATEGORY_BY_ID


class Scope3ValidationError(ValueError):
    """Raised when a Scope 3 entry violates domain validation rules."""


class Scope3AuthorizationError(PermissionError):
    """Raised when a caller attempts to read or write outside authorized property memberships."""


@runtime_checkable
class Scope3RepositoryProtocol(Protocol):
    """Contract for Scope 3 persistence."""

    def list_food_categories(self) -> List[FoodCategoryItem]: ...
    def create_entry(
        self,
        payload: Scope3EntryCreate,
        *,
        authorized_property_id: Optional[str] = None,
    ) -> Scope3EntryResponse: ...
    def list_entries(
        self,
        category: Optional[Scope3Category] = None,
        property_id: Optional[str] = None,
        allowed_property_ids: Optional[Collection[str]] = None,
        period: Optional[str] = None,
    ) -> List[Scope3EntryResponse]: ...


class InMemoryScope3Repository(Scope3RepositoryProtocol):
    """Process-local repository for Scope 3 activity entries."""

    def __init__(self) -> None:
        self._entries: List[Scope3EntryResponse] = []
        self._operation_index: Dict[Tuple[str, str], Scope3EntryResponse] = {}

    def list_food_categories(self) -> List[FoodCategoryItem]:
        return list(FOOD_CATEGORIES)

    def create_entry(
        self,
        payload: Scope3EntryCreate,
        *,
        authorized_property_id: Optional[str] = None,
    ) -> Scope3EntryResponse:
        if authorized_property_id is not None:
            cleaned_auth_prop = authorized_property_id.strip()
            if not cleaned_auth_prop:
                raise Scope3ValidationError("authorized_property_id cannot be blank.")
            if payload.property_id is not None:
                cleaned_payload_prop = payload.property_id.strip()
                if not cleaned_payload_prop:
                    raise Scope3ValidationError("property_id cannot be blank.")
                if cleaned_payload_prop != cleaned_auth_prop:
                    raise Scope3AuthorizationError(
                        f"Write access denied for property '{cleaned_payload_prop}'."
                    )
            effective_property_id = cleaned_auth_prop
        else:
            if not payload.property_id or not payload.property_id.strip():
                raise Scope3ValidationError("property_id is required.")
            effective_property_id = payload.property_id.strip()

        cleaned_operation_id: Optional[str] = None
        if payload.operation_id is not None:
            cleaned_operation_id = payload.operation_id.strip()
            if not cleaned_operation_id:
                raise Scope3ValidationError("operation_id cannot be blank.")
            if len(cleaned_operation_id) > 128:
                raise Scope3ValidationError("operation_id exceeds maximum length of 128 characters.")

        scoped_payload = payload.model_copy(
            update={
                "property_id": effective_property_id,
                "operation_id": cleaned_operation_id,
            }
        )

        if scoped_payload.category == Scope3Category.FOOD:
            entry = self._build_food_entry(scoped_payload)
        elif scoped_payload.category == Scope3Category.WASTE:
            entry = self._build_waste_entry(scoped_payload)
        elif scoped_payload.category == Scope3Category.LAUNDRY:
            entry = self._build_laundry_entry(scoped_payload)
        elif scoped_payload.category == Scope3Category.TRANSPORT:
            entry = self._build_transport_entry(scoped_payload)
        else:
            raise Scope3ValidationError(f"Unsupported Scope 3 category: {scoped_payload.category}")

        # Enforce idempotency per (authorized property_id, operation_id)
        if cleaned_operation_id is not None:
            op_key = (effective_property_id, cleaned_operation_id)
            existing = self._operation_index.get(op_key)
            if existing is not None:
                return existing
            self._operation_index[op_key] = entry

        self._entries.append(entry)
        return entry

    def list_entries(
        self,
        category: Optional[Scope3Category] = None,
        property_id: Optional[str] = None,
        allowed_property_ids: Optional[Collection[str]] = None,
        period: Optional[str] = None,
    ) -> List[Scope3EntryResponse]:
        items = list(self._entries)
        cleaned_property_id = property_id.strip() if property_id is not None else None
        if property_id is not None and not cleaned_property_id:
            raise Scope3ValidationError("property_id filter cannot be blank.")
        if allowed_property_ids is not None:
            allowed_set = {p.strip() for p in allowed_property_ids if p and p.strip()}
            if cleaned_property_id and cleaned_property_id not in allowed_set:
                raise Scope3AuthorizationError(
                    f"Read access denied for property '{cleaned_property_id}'."
                )
            items = [e for e in items if e.property_id in allowed_set]
        if category is not None:
            items = [e for e in items if e.category == category]
        if cleaned_property_id:
            items = [e for e in items if e.property_id == cleaned_property_id]
        if period is not None:
            normalized_period = period.strip()[:7]
            if not normalized_period:
                raise Scope3ValidationError("period filter cannot be blank.")
            items = [e for e in items if e.period.isoformat().startswith(normalized_period)]
        items.sort(key=lambda e: (e.period, e.created_at), reverse=True)
        return items

    def clear(self) -> None:
        self._entries.clear()
        self._operation_index.clear()

    # -- category builders & validation ------------------------------------

    def _build_food_entry(self, payload: Scope3EntryCreate) -> Scope3EntryResponse:
        if payload.food_category_id is None or payload.food_category_id not in FOOD_CATEGORY_BY_ID:
            raise Scope3ValidationError("A valid food_category_id is required for food purchases.")
        if (
            payload.quantity_kg is None
            or not math.isfinite(payload.quantity_kg)
            or payload.quantity_kg <= 0
        ):
            raise Scope3ValidationError("quantity_kg must be a finite number greater than zero.")
        if payload.cost_lkr is not None and (
            not math.isfinite(payload.cost_lkr) or payload.cost_lkr < 0
        ):
            raise Scope3ValidationError("cost_lkr must be a finite non-negative number.")

        cat = FOOD_CATEGORY_BY_ID[payload.food_category_id]
        qty = round(float(payload.quantity_kg), 4)
        est_co2e = round(qty * cat.default_factor_kg_co2e, 4)
        supplier = payload.supplier.strip() if payload.supplier else None

        return Scope3EntryResponse(
            id=str(uuid.uuid4()),
            property_id=payload.property_id,
            operation_id=payload.operation_id,
            submission_id=payload.submission_id,
            category=Scope3Category.FOOD,
            period=payload.period,
            quantity=qty,
            unit="kg",
            display_label=cat.name,
            sub_label=supplier or "Food Purchase",
            estimated_co2e_kg=est_co2e,
            food_category_id=cat.id,
            food_category_name=cat.name,
            supplier=supplier,
            cost_lkr=round(float(payload.cost_lkr), 2) if payload.cost_lkr is not None else None,
            notes=payload.notes.strip() if payload.notes else None,
            recorded_by=payload.recorded_by,
            evidence=payload.evidence,
            created_at=datetime.utcnow(),
        )

    def _build_waste_entry(self, payload: Scope3EntryCreate) -> Scope3EntryResponse:
        if payload.waste_stream is None:
            raise Scope3ValidationError("waste_stream is required for waste haulage.")
        if payload.disposal_route is None:
            raise Scope3ValidationError("disposal_route is required for waste haulage.")
        if (
            payload.weight_kg is None
            or not math.isfinite(payload.weight_kg)
            or payload.weight_kg <= 0
        ):
            raise Scope3ValidationError("weight_kg must be a finite number greater than zero.")

        qty = round(float(payload.weight_kg), 4)
        contractor = payload.contractor_name.strip() if payload.contractor_name else None
        stream_label = payload.waste_stream.value.replace("_", " ").title()
        route_label = payload.disposal_route.value.replace("_", " ").title()

        return Scope3EntryResponse(
            id=str(uuid.uuid4()),
            property_id=payload.property_id,
            operation_id=payload.operation_id,
            submission_id=payload.submission_id,
            category=Scope3Category.WASTE,
            period=payload.period,
            quantity=qty,
            unit="kg",
            display_label=f"{stream_label} Waste",
            sub_label=f"{route_label}" + (f" · {contractor}" if contractor else ""),
            waste_stream=payload.waste_stream,
            disposal_route=payload.disposal_route,
            contractor_name=contractor,
            notes=payload.notes.strip() if payload.notes else None,
            recorded_by=payload.recorded_by,
            evidence=payload.evidence,
            created_at=datetime.utcnow(),
        )

    def _build_laundry_entry(self, payload: Scope3EntryCreate) -> Scope3EntryResponse:
        if (
            payload.linen_weight_kg is None
            or not math.isfinite(payload.linen_weight_kg)
            or payload.linen_weight_kg <= 0
        ):
            raise Scope3ValidationError("linen_weight_kg must be a finite number greater than zero.")
        vendor = payload.vendor_name.strip() if payload.vendor_name else ""
        if not vendor:
            raise Scope3ValidationError("vendor_name is required for outsourced laundry.")

        qty = round(float(payload.linen_weight_kg), 4)
        return Scope3EntryResponse(
            id=str(uuid.uuid4()),
            property_id=payload.property_id,
            operation_id=payload.operation_id,
            submission_id=payload.submission_id,
            category=Scope3Category.LAUNDRY,
            period=payload.period,
            quantity=qty,
            unit="kg",
            display_label="Outsourced Laundry",
            sub_label=vendor,
            vendor_name=vendor,
            notes=payload.notes.strip() if payload.notes else None,
            recorded_by=payload.recorded_by,
            evidence=payload.evidence,
            created_at=datetime.utcnow(),
        )

    def _build_transport_entry(self, payload: Scope3EntryCreate) -> Scope3EntryResponse:
        if payload.transport_type is None:
            raise Scope3ValidationError("transport_type is required for guest transport.")
        if payload.vehicle_fuel is None:
            raise Scope3ValidationError("vehicle_fuel is required for guest transport.")
        if (
            payload.distance_km is None
            or not math.isfinite(payload.distance_km)
            or payload.distance_km <= 0
        ):
            raise Scope3ValidationError("distance_km must be a finite number greater than zero.")
        if payload.passenger_count is not None and payload.passenger_count <= 0:
            raise Scope3ValidationError("passenger_count must be greater than zero when provided.")

        qty = round(float(payload.distance_km), 4)
        mode_label = payload.transport_type.value.replace("_", " ").title()
        fuel_label = payload.vehicle_fuel.value.upper() if payload.vehicle_fuel.value == "ev" else payload.vehicle_fuel.value.title()

        return Scope3EntryResponse(
            id=str(uuid.uuid4()),
            property_id=payload.property_id,
            operation_id=payload.operation_id,
            submission_id=payload.submission_id,
            category=Scope3Category.TRANSPORT,
            period=payload.period,
            quantity=qty,
            unit="km",
            display_label=mode_label,
            sub_label=f"{fuel_label}" + (f" · {payload.passenger_count} guests" if payload.passenger_count else ""),
            transport_type=payload.transport_type,
            vehicle_fuel=payload.vehicle_fuel,
            passenger_count=payload.passenger_count,
            notes=payload.notes.strip() if payload.notes else None,
            recorded_by=payload.recorded_by,
            evidence=payload.evidence,
            created_at=datetime.utcnow(),
        )


scope3_store = InMemoryScope3Repository()
