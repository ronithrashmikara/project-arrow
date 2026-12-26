"""FastAPI routes for Deliverable #8: LPG Cylinder Entry & TTVC Excel Import.

Enforces authenticated property membership across all four operations:
- GET /api/v1/lpg/entries (listing, including unfiltered reads)
- POST /api/v1/lpg/entries (creation)
- POST /api/v1/ttvc/validate (validation)
- POST /api/v1/ttvc/import (import)
"""

from dataclasses import dataclass
from functools import lru_cache
import os
from typing import Annotated, FrozenSet, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.lpg_ttvc.repository import (
    LpgTtvcAuthorizationError,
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

DEFAULT_DEV_AUTH_PROPERTY_ID = "prop-cinnamon-wild-yala"

router = APIRouter(tags=["LPG & TTVC Import"])


@dataclass(frozen=True)
class AuthenticatedPropertyContext:
    """Authenticated caller identity and authorized property memberships."""

    user_id: str
    role: str
    allowed_property_ids: FrozenSet[str]
    default_property_id: Optional[str] = None

    def resolve_read_scope(self, requested_property_id: Optional[str]) -> FrozenSet[str]:
        if not self.allowed_property_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Authenticated user has no authorized property memberships.",
            )
        if requested_property_id is not None:
            cleaned = requested_property_id.strip()
            if not cleaned or cleaned not in self.allowed_property_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Access denied for property '{requested_property_id}'.",
                )
            return frozenset({cleaned})
        return self.allowed_property_ids

    def resolve_target_property_id(self, requested_property_id: Optional[str]) -> str:
        if not self.allowed_property_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Authenticated user has no authorized property memberships.",
            )
        if requested_property_id is not None:
            cleaned = requested_property_id.strip()
            if not cleaned or cleaned not in self.allowed_property_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Access denied for property '{requested_property_id}'.",
                )
            return cleaned

        if len(self.allowed_property_ids) == 1:
            return next(iter(self.allowed_property_ids))

        if self.default_property_id and self.default_property_id in self.allowed_property_ids:
            return self.default_property_id

        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="property_id is required when the authenticated user belongs to multiple properties.",
        )


def get_lpg_ttvc_auth_context() -> AuthenticatedPropertyContext:
    """Injectable auth dependency resolving authorized property memberships.

    Override via FastAPI `dependency_overrides` in production/tests to bind
    authenticated JWT/session memberships from `property_users`.
    """
    raw_allowed = os.getenv("LPG_TTVC_AUTH_PROPERTY_IDS", "").strip()
    if raw_allowed:
        memberships = frozenset(p.strip() for p in raw_allowed.split(",") if p.strip())
    else:
        memberships = frozenset(
            {os.getenv("DEFAULT_AUTH_PROPERTY_ID", DEFAULT_DEV_AUTH_PROPERTY_ID).strip()}
        )

    default_prop = next(iter(memberships)) if len(memberships) == 1 else None
    return AuthenticatedPropertyContext(
        user_id="dev-rep-local",
        role="representative",
        allowed_property_ids=memberships,
        default_property_id=default_prop,
    )


@lru_cache(maxsize=1)
def get_lpg_ttvc_repository() -> LpgTtvcRepositoryProtocol:
    """Singleton DI provider for the LPG & TTVC repository."""
    return lpg_ttvc_store


LpgTtvcRepoDep = Annotated[LpgTtvcRepositoryProtocol, Depends(get_lpg_ttvc_repository)]
LpgTtvcAuthDep = Annotated[AuthenticatedPropertyContext, Depends(get_lpg_ttvc_auth_context)]


@router.get("/lpg/entries", response_model=List[LpgEntryResponse])
def list_lpg_entries(
    repo: LpgTtvcRepoDep,
    auth: LpgTtvcAuthDep,
    property_id: Optional[str] = Query(
        default=None,
        description="Optional property ID filter (must be within authenticated memberships).",
    ),
    period: Optional[str] = Query(default=None, description="Filter by billing month (YYYY-MM)."),
) -> List[LpgEntryResponse]:
    """List recorded LPG cylinder entries scoped to authenticated property memberships."""
    allowed_scope = auth.resolve_read_scope(property_id)
    try:
        return repo.list_lpg_entries(
            property_id=property_id.strip() if property_id else None,
            allowed_property_ids=allowed_scope,
            period=period,
        )
    except LpgTtvcAuthorizationError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc


@router.post("/lpg/entries", response_model=LpgEntryResponse, status_code=status.HTTP_201_CREATED)
def create_lpg_entry(
    payload: LpgEntryCreate,
    repo: LpgTtvcRepoDep,
    auth: LpgTtvcAuthDep,
) -> LpgEntryResponse:
    """Validate and record a new LPG cylinder refill entry for an authorized property."""
    authorized_property_id = auth.resolve_target_property_id(payload.property_id)
    try:
        return repo.create_lpg_entry(payload, authorized_property_id=authorized_property_id)
    except LpgTtvcAuthorizationError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc
    except LpgTtvcValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc


@router.post("/ttvc/validate", response_model=TtvcValidateResponse)
def validate_ttvc_import(
    payload: TtvcValidateRequest,
    repo: LpgTtvcRepoDep,
    auth: LpgTtvcAuthDep,
) -> TtvcValidateResponse:
    """Validate parsed TTVC workbook rows for an authorized property."""
    authorized_property_id = auth.resolve_target_property_id(payload.property_id)
    try:
        return repo.validate_ttvc_rows(payload, authorized_property_id=authorized_property_id)
    except LpgTtvcAuthorizationError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc


@router.post("/ttvc/import", response_model=TtvcImportResponse, status_code=status.HTTP_201_CREATED)
def commit_ttvc_import(
    payload: TtvcImportRequest,
    repo: LpgTtvcRepoDep,
    auth: LpgTtvcAuthDep,
) -> TtvcImportResponse:
    """Validate and persist accepted TTVC workbook rows for an authorized property."""
    authorized_property_id = auth.resolve_target_property_id(payload.property_id)
    try:
        return repo.import_ttvc_rows(payload, authorized_property_id=authorized_property_id)
    except LpgTtvcAuthorizationError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc
    except LpgTtvcValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
