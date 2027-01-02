"""Scope 3 Capture API endpoints (Food Purchases, Waste Haulage, Laundry, Guest Transport).

Enforces property-scoped authorization on both reads and writes via an injectable
`get_scope3_auth_context` dependency supporting single or multiple property memberships.
"""

from dataclasses import dataclass
from functools import lru_cache
import os
import re
from typing import Annotated, FrozenSet, List, Optional
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status

from app.schemas.scope3 import (
    FoodCategoryItem,
    Scope3Category,
    Scope3EntryCreate,
    Scope3EntryResponse,
)
from app.scope3.repository import (
    Scope3AuthorizationError,
    Scope3IdempotencyConflictError,
    Scope3RepositoryProtocol,
    Scope3ValidationError,
    scope3_store,
)

SCOPE3_DEMO_MODE_ENV = "SCOPE3_DEMO_MODE"
SCOPE3_DEMO_PROPERTY_ID_ENV = "SCOPE3_DEMO_PROPERTY_ID"
_PERIOD_PATTERN = re.compile(r"^\d{4}-(0[1-9]|1[0-2])(?:-(0[1-9]|[12]\d|3[01]))?$")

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
            if not cleaned:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="property_id filter cannot be blank.",
                )
            if cleaned not in self.allowed_property_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Access denied for property '{cleaned}'.",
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
            if not cleaned:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="property_id cannot be blank.",
                )
            if cleaned not in self.allowed_property_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Write access denied for property '{cleaned}'.",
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


def _is_explicit_demo_mode_enabled() -> bool:
    """Demo mode is strictly OFF by default and requires explicit 'true' opt-in."""
    return os.getenv(SCOPE3_DEMO_MODE_ENV, "").strip().lower() == "true"


def get_scope3_auth_context(request: Request) -> AuthenticatedPropertyContext:
    """Injectable auth dependency resolving verified property memberships.

    Fails closed with HTTP 401 Unauthorized unless either:
    1. Verified authentication middleware / FastAPI `dependency_overrides` supplies an
       `AuthenticatedPropertyContext` backed by verified session/JWT claims, OR
    2. Explicit opt-in demo mode is enabled (`SCOPE3_DEMO_MODE=true` AND
       `SCOPE3_DEMO_PROPERTY_ID` is non-empty) and the request carries no unverified
       or malformed auth/identity headers.

    Never falls back to a shared default identity and never trusts raw client headers.
    """
    auth_header = request.headers.get("authorization")
    if auth_header is not None:
        stripped_auth = auth_header.strip()
        if not stripped_auth:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authorization header cannot be blank.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        parts = stripped_auth.split(None, 1)
        if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Malformed Authorization header. Expected 'Bearer <token>'.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unable to verify bearer credentials. Configure authenticated session verification.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    for header_name in ("x-user-id", "x-property-memberships", "x-property-id"):
        if header_name in request.headers:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Unverified identity headers are not accepted. Authentication required.",
                headers={"WWW-Authenticate": "Bearer"},
            )

    if _is_explicit_demo_mode_enabled():
        demo_property_id = os.getenv(SCOPE3_DEMO_PROPERTY_ID_ENV, "").strip()
        if not demo_property_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Demo mode requires SCOPE3_DEMO_PROPERTY_ID to be explicitly configured.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return AuthenticatedPropertyContext(
            user_id="demo-rep-local",
            role="demo_representative",
            allowed_property_ids=frozenset({demo_property_id}),
            default_property_id=demo_property_id,
        )

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Authentication required to access Scope 3 endpoints.",
        headers={"WWW-Authenticate": "Bearer"},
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
    cleaned_period: Optional[str] = None
    if period is not None:
        cleaned_period = period.strip()
        if not cleaned_period or not _PERIOD_PATTERN.match(cleaned_period):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="period filter must use YYYY-MM or YYYY-MM-DD format.",
            )
    try:
        return repo.list_entries(
            category=category,
            property_id=property_id.strip() if property_id else None,
            allowed_property_ids=allowed_scope,
            period=cleaned_period,
        )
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
    idempotency_key: Optional[str] = Header(
        default=None,
        alias="Idempotency-Key",
        description="Optional idempotency key matching payload.operation_id for safe retries.",
    ),
) -> Scope3EntryResponse:
    authorized_property_id = auth.resolve_write_property_id(payload.property_id)

    cleaned_payload_op: Optional[str] = None
    if payload.operation_id is not None:
        cleaned_payload_op = payload.operation_id.strip()
        if not cleaned_payload_op:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="operation_id cannot be blank.",
            )

    cleaned_header_op: Optional[str] = None
    if idempotency_key is not None:
        cleaned_header_op = idempotency_key.strip()
        if not cleaned_header_op:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Idempotency-Key header cannot be blank.",
            )

    if cleaned_payload_op and cleaned_header_op and cleaned_payload_op != cleaned_header_op:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="operation_id and Idempotency-Key header must match when both are provided.",
        )

    effective_op_id = cleaned_payload_op or cleaned_header_op
    effective_payload = (
        payload.model_copy(update={"operation_id": effective_op_id})
        if effective_op_id != payload.operation_id
        else payload
    )

    try:
        return repo.create_entry(
            effective_payload,
            authorized_property_id=authorized_property_id,
        )
    except Scope3AuthorizationError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc
    except Scope3IdempotencyConflictError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc
    except Scope3ValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
