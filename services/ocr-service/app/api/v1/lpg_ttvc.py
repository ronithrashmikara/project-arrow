"""FastAPI routes for Deliverable #8: LPG Cylinder Entry & TTVC Excel Import."""

from functools import lru_cache
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.lpg_ttvc.repository import (
    LpgTtvcRepositoryProtocol,
    LpgTtvcValidationError,
    lpg_ttvc_store,
)
from app.schemas.lpg_ttvc import (
    LpgEntryCreate,
    LpgEntryResponse,
    TtvcImportRequest,
    TtvcImportResponse,
    TtvcValidateRequest,
    TtvcValidateResponse,
)

router = APIRouter(tags=["LPG & TTVC"])


@lru_cache(maxsize=1)
def get_lpg_ttvc_repository() -> LpgTtvcRepositoryProtocol:
    """Singleton DI provider for the LPG & TTVC repository."""
    return lpg_ttvc_store


@router.get(
    "/lpg/entries",
    response_model=List[LpgEntryResponse],
    summary="List LPG cylinder refill entries",
)
def list_lpg_entries(
    property_id: Optional[str] = Query(default=None, description="Filter by property ID."),
    period: Optional[str] = Query(default=None, description="Filter by billing month (YYYY-MM)."),
    repo: LpgTtvcRepositoryProtocol = Depends(get_lpg_ttvc_repository),
) -> List[LpgEntryResponse]:
    """List recorded LPG cylinder entries, newest first."""
    return repo.list_lpg_entries(property_id=property_id, period=period)


@router.post(
    "/lpg/entries",
    response_model=LpgEntryResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Record an LPG cylinder refill entry",
)
def create_lpg_entry(
    payload: LpgEntryCreate,
    repo: LpgTtvcRepositoryProtocol = Depends(get_lpg_ttvc_repository),
) -> LpgEntryResponse:
    """Validate and record a new LPG cylinder refill entry."""
    try:
        return repo.create_lpg_entry(payload)
    except LpgTtvcValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc


@router.post(
    "/ttvc/validate",
    response_model=TtvcValidateResponse,
    summary="Validate parsed TTVC workbook rows",
)
def validate_ttvc_import(
    payload: TtvcValidateRequest,
    repo: LpgTtvcRepositoryProtocol = Depends(get_lpg_ttvc_repository),
) -> TtvcValidateResponse:
    """Validate parsed TTVC workbook rows and return valid vs. invalid row breakdown."""
    return repo.validate_ttvc_rows(payload)


@router.post(
    "/ttvc/import",
    response_model=TtvcImportResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Commit validated TTVC workbook rows",
)
def commit_ttvc_import(
    payload: TtvcImportRequest,
    repo: LpgTtvcRepositoryProtocol = Depends(get_lpg_ttvc_repository),
) -> TtvcImportResponse:
    """Validate and persist accepted TTVC workbook rows."""
    try:
        return repo.import_ttvc_rows(payload)
    except LpgTtvcValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
