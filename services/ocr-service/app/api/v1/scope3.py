"""Scope 3 Capture API endpoints (Food Purchases, Waste Haulage, Laundry, Guest Transport).

Enforces property-scoped authorization on both reads and writes via an injectable
`get_scope3_auth_context` dependency supporting single or multiple property memberships.
"""

from dataclasses import dataclass
from functools import lru_cache
import os
from typing import Annotated, FrozenSet, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.schemas.scope3 import (
    FoodCategoryItem,
    Scope3Category,
    Scope3EntryCreate,
    Scope3EntryResponse,
)
from app.scope3.repository import (
    Scope3AuthorizationError,
    Scope3RepositoryProtocol,
    Scope3ValidationError,
    scope3_store,
)

DEFAULT_DEV_AUTH_PROPERTY_ID = "prop-cinnamon-wild-yala"

router = APIRouter(prefix="/scope3", tags=["Scope 3 Capture"])


@dataclass(frozen=True)
class AuthenticatedPropertyContext:
    """Authenticated user identity and authorized property memberships.

    Supports both single-property representatives and multi-property managers.
    """

    user_id: str
    role: str
    allowed_property_ids: FrozenSet[str]
    default_property_id: Optional[str] = None

    def resolve_read_scope(self, requested_property_id: Optional[str]) -> FrozenSet[str]:
        """Validate optional property filter against authenticated memberships."""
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

    def resolve_write_property_id(self, requested_property_id: Optional[str]) -> str:
        """Derive or validate the target property_id against authenticated memberships."""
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
                    detail=f"Write access denied for property '{requested_property_id}'.",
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


def get_scope3_auth_context() -> AuthenticatedPropertyContext:
    """Injectable auth dependency resolving authenticated property memberships.

    In production, override via FastAPI `dependency_overrides` or wire to JWT/session
    claims backed by `property_users`. The local dev fallback is strictly pinned to
    a server-configured property ID (never expanded from client-supplied fields).
    """
    raw_allowed = os.getenv("SCOPE3_AUTH_PROPERTY_IDS", "").strip()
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
def get_scope3_repository() -> Scope3RepositoryProtocol:
    """Shared singleton Scope 3 repository (swappable for PostgreSQL via dependency_overrides)."""
    return scope3_store


Scope3RepositoryDep = Annotated[Scope3RepositoryProtocol, Depends(get_scope3_repository)]
Scope3AuthDep = Annotated[AuthenticatedPropertyContext, Depends(get_scope3_auth_context)]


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
    summary="List Scope 3 activity entries (scoped to authenticated properties)",
)
async def list_scope3_entries(
    repo: Scope3RepositoryDep,
    auth: Scope3AuthDep,
    category: Optional[Scope3Category] = Query(
        None,
        description="Filter by category (food, waste, laundry, transport).",
    ),
    property_id: Optional[str] = Query(
        None,
        description="Optional property ID filter (must be within authenticated memberships).",
    ),
    period: Optional[str] = Query(
        None,
        description="Filter by billing month (YYYY-MM or YYYY-MM-01).",
    ),
) -> List[Scope3EntryResponse]:
    allowed_scope = auth.resolve_read_scope(property_id)
    try:
        return repo.list_entries(
            category=category,
            property_id=property_id.strip() if property_id else None,
            allowed_property_ids=allowed_scope,
            period=period,
        )
    except Scope3AuthorizationError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc


@router.post(
    "/entries",
    response_model=Scope3EntryResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Record a Scope 3 activity entry (scoped to authenticated properties)",
)
async def create_scope3_entry(
    payload: Scope3EntryCreate,
    repo: Scope3RepositoryDep,
    auth: Scope3AuthDep,
) -> Scope3EntryResponse:
    authorized_property_id = auth.resolve_write_property_id(payload.property_id)
    try:
        return repo.create_entry(payload, authorized_property_id=authorized_property_id)
    except Scope3AuthorizationError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc
    except Scope3ValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
