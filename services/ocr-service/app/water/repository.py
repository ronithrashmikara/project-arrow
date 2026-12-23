"""In-memory repository for water meters and monthly readings.

Structured behind a Protocol so it can be swapped for a PostgreSQL / Supabase
repository backed by db/migrations/002_monthly_data_evidence.sql without
changing route handlers.
"""

from __future__ import annotations

from datetime import datetime
from typing import Dict, List, Optional, Protocol, runtime_checkable
import uuid

from app.schemas.water import (
    WaterMeterCreate,
    WaterMeterResponse,
    WaterMeterUpdate,
    WaterReadingCreate,
    WaterReadingResponse,
)
from app.water.calculator import calculate_water_volume


class WaterMeterNotFoundError(LookupError):
    """Raised when a water meter ID does not exist."""


@runtime_checkable
class WaterRepositoryProtocol(Protocol):
    """Contract for water meter & reading persistence."""

    def create_meter(self, payload: WaterMeterCreate) -> WaterMeterResponse: ...
    def list_meters(
        self, property_id: Optional[str] = None, active_only: bool = False
    ) -> List[WaterMeterResponse]: ...
    def get_meter(self, meter_id: str) -> Optional[WaterMeterResponse]: ...
    def update_meter(self, meter_id: str, payload: WaterMeterUpdate) -> WaterMeterResponse: ...
    def create_reading(self, payload: WaterReadingCreate) -> WaterReadingResponse: ...
    def list_readings(
        self, property_id: Optional[str] = None, meter_id: Optional[str] = None
    ) -> List[WaterReadingResponse]: ...


class InMemoryWaterRepository(WaterRepositoryProtocol):
    """Process-local repository storing registered water meters and readings."""

    def __init__(self) -> None:
        self._meters: Dict[str, WaterMeterResponse] = {}
        self._readings: List[WaterReadingResponse] = []

    def _enrich_meter(self, meter: WaterMeterResponse) -> WaterMeterResponse:
        meter_readings = [r for r in self._readings if r.meter_id == meter.id]
        if not meter_readings:
            return meter.model_copy(update={"latest_reading": None, "latest_reading_period": None})
        latest = max(meter_readings, key=lambda r: (r.period, r.created_at))
        return meter.model_copy(
            update={
                "latest_reading": latest.current_reading,
                "latest_reading_period": latest.period,
            }
        )

    def create_meter(self, payload: WaterMeterCreate) -> WaterMeterResponse:
        meter = WaterMeterResponse(
            id=str(uuid.uuid4()),
            property_id=payload.property_id,
            name=payload.name.strip(),
            source=payload.source,
            meter_number=payload.meter_number.strip() if payload.meter_number else None,
            max_reading=payload.max_reading,
            is_active=payload.is_active,
            created_at=datetime.utcnow(),
        )
        self._meters[meter.id] = meter
        return meter

    def list_meters(
        self, property_id: Optional[str] = None, active_only: bool = False
    ) -> List[WaterMeterResponse]:
        items = list(self._meters.values())
        if property_id:
            items = [m for m in items if m.property_id == property_id]
        if active_only:
            items = [m for m in items if m.is_active]
        items.sort(key=lambda m: m.created_at, reverse=True)
        return [self._enrich_meter(m) for m in items]

    def get_meter(self, meter_id: str) -> Optional[WaterMeterResponse]:
        meter = self._meters.get(meter_id)
        return self._enrich_meter(meter) if meter else None

    def update_meter(self, meter_id: str, payload: WaterMeterUpdate) -> WaterMeterResponse:
        meter = self._meters.get(meter_id)
        if not meter:
            raise WaterMeterNotFoundError(f"Water meter '{meter_id}' was not found.")

        updates = payload.model_dump(exclude_unset=True)
        if "name" in updates and updates["name"] is not None:
            updates["name"] = updates["name"].strip()
        if "meter_number" in updates and updates["meter_number"] is not None:
            updates["meter_number"] = updates["meter_number"].strip() or None

        updated = meter.model_copy(update=updates)
        self._meters[meter_id] = updated
        return self._enrich_meter(updated)

    def create_reading(self, payload: WaterReadingCreate) -> WaterReadingResponse:
        meter = self.get_meter(payload.meter_id)
        if not meter:
            raise WaterMeterNotFoundError(f"Water meter '{payload.meter_id}' was not found.")

        prev = (
            payload.previous_reading
            if payload.previous_reading is not None
            else (meter.latest_reading if meter.latest_reading is not None else 0.0)
        )

        volume_m3, formula = calculate_water_volume(
            previous_reading=prev,
            current_reading=payload.current_reading,
            is_rollover=payload.is_rollover,
            max_reading=meter.max_reading,
        )

        reading = WaterReadingResponse(
            id=str(uuid.uuid4()),
            submission_id=payload.submission_id,
            property_id=payload.property_id,
            meter_id=meter.id,
            meter_name=meter.name,
            period=payload.period,
            previous_reading=prev,
            current_reading=payload.current_reading,
            volume_m3=volume_m3,
            is_rollover=payload.is_rollover,
            formula_used=formula,
            notes=payload.notes.strip() if payload.notes else None,
            recorded_by=payload.recorded_by,
            evidence=payload.evidence,
            created_at=datetime.utcnow(),
        )
        self._readings.append(reading)
        return reading

    def list_readings(
        self, property_id: Optional[str] = None, meter_id: Optional[str] = None
    ) -> List[WaterReadingResponse]:
        items = list(self._readings)
        if property_id:
            items = [r for r in items if r.property_id == property_id]
        if meter_id:
            items = [r for r in items if r.meter_id == meter_id]
        items.sort(key=lambda r: (r.period, r.created_at), reverse=True)
        return items

    def clear(self) -> None:
        self._meters.clear()
        self._readings.clear()


water_store = InMemoryWaterRepository()
