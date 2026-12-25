"""Scope 3 Capture API endpoints (Food Purchases, Waste Haulage, Laundry, Guest Transport)."""

from functools import lru_cache
from typing import Annotated, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.schemas.scope3 import (
    FoodCategoryItem,
    Scope3Category,
    Scope3EntryCreate,
    Scope3EntryResponse,
)
from app.scope3.repository import (
    Scope3RepositoryProtocol,
    Scope3ValidationError,
    scope3_store,
)

router = APIRouter(prefix="/scope3", tags=["Scope 3 Capture"])


@lru_cache(maxsize=1)
def get_scope3_repository() -> Scope3RepositoryProtocol:
    """Shared singleton Scope 3 repository (swappable for PostgreSQL via dependency_overrides)."""
    return scope3_store


Scope3RepositoryDep = Annotated[Scope3RepositoryProtocol, Depends(get_scope3_repository)]


@router.get(
    "/food-categories",
    response_model=List[FoodCategoryItem],
    summary="List Sri Lankan hotel food purchase categories",
)
async def list_food_categories(
    repo: Scope3RepositoryDep,
) -> List[FoodCategoryItem]:
    return repo.list_food_categories()


@router.get(
    "/entries",
    response_model=List[Scope3EntryResponse],
    summary="List Scope 3 activity entries",
)
async def list_scope3_entries(
    repo: Scope3RepositoryDep,
    category: Optional[Scope3Category] = Query(None, description="Filter by category (food, waste, laundry, transport)."),
    property_id: Optional[str] = Query(None, description="Filter by property ID."),
    period: Optional[str] = Query(None, description="Filter by billing month (YYYY-MM or YYYY-MM-01)."),
) -> List[Scope3EntryResponse]:
    return repo.list_entries(category=category, property_id=property_id, period=period)


@router.post(
    "/entries",
    response_model=Scope3EntryResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Record a Scope 3 activity entry",
)
async def create_scope3_entry(
    payload: Scope3EntryCreate,
    repo: Scope3RepositoryDep,
) -> Scope3EntryResponse:
    try:
        return repo.create_entry(payload)
    except Scope3ValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        )
