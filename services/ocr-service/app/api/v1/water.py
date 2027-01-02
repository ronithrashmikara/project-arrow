"""Water Meter Registration & Monthly Reading API endpoints."""

from functools import lru_cache
from typing import Annotated, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.schemas.water import (
    WaterMeterCreate,
    WaterMeterResponse,
    WaterMeterUpdate,
    WaterReadingCreate,
    WaterReadingResponse,
)
from app.water.calculator import WaterReadingValidationError
from app.water.repository import (
    WaterMeterNotFoundError,
    WaterRepositoryProtocol,
    water_store,
)

router = APIRouter(prefix="/water", tags=["Water Meters"])


@lru_cache(maxsize=1)
def get_water_repository() -> WaterRepositoryProtocol:
    """Shared singleton water repository (swappable for PostgreSQL via dependency_overrides)."""
    return water_store


WaterRepositoryDep = Annotated[WaterRepositoryProtocol, Depends(get_water_repository)]


@router.get(
    "/meters",
    response_model=List[WaterMeterResponse],
    summary="List registered water meters",
)
async def list_water_meters(
    repo: WaterRepositoryDep,
    property_id: Optional[str] = Query(None, description="Filter by property ID."),
    active_only: bool = Query(False, description="Return only active meters."),
) -> List[WaterMeterResponse]:
    return repo.list_meters(property_id=property_id, active_only=active_only)


@router.post(
    "/meters",
    response_model=WaterMeterResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register a new water meter",
)
async def create_water_meter(
    payload: WaterMeterCreate,
    repo: WaterRepositoryDep,
) -> WaterMeterResponse:
    return repo.create_meter(payload)


@router.patch(
    "/meters/{meter_id}",
    response_model=WaterMeterResponse,
    summary="Update a water meter (e.g. active toggle or max_reading)",
)
async def update_water_meter(
    meter_id: str,
    payload: WaterMeterUpdate,
    repo: WaterRepositoryDep,
) -> WaterMeterResponse:
    try:
        return repo.update_meter(meter_id, payload)
    except WaterMeterNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))


@router.get(
    "/readings",
    response_model=List[WaterReadingResponse],
    summary="List water meter reading history",
)
async def list_water_readings(
    repo: WaterRepositoryDep,
    property_id: Optional[str] = Query(None, description="Filter by property ID."),
    meter_id: Optional[str] = Query(None, description="Filter by meter ID."),
) -> List[WaterReadingResponse]:
    return repo.list_readings(property_id=property_id, meter_id=meter_id)


@router.post(
    "/readings",
    response_model=WaterReadingResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Record a monthly water meter reading (with rollover calculation)",
)
async def create_water_reading(
    payload: WaterReadingCreate,
    repo: WaterRepositoryDep,
) -> WaterReadingResponse:
    try:
        return repo.create_reading(payload)
    except WaterMeterNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except WaterReadingValidationError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))
