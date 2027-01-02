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
import re
from typing import Annotated, FrozenSet, List, Optional
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status

from app.lpg_ttvc.repository import (
    LpgTtvcAuthorizationError,
    LpgTtvcIdempotencyConflictError,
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

LPG_TTVC_DEMO_MODE_ENV = "LPG_TTVC_DEMO_MODE"
LPG_TTVC_DEMO_PROPERTY_ID_ENV = "LPG_TTVC_DEMO_PROPERTY_ID"
_PERIOD_PATTERN = re.compile(r"^\d{4}-(0[1-9]|1[0-2])(?:-(0[1-9]|[12]\d|3[01]))?$")

router = APIRouter(tags=["LPG & TTVC"])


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

    def resolve_target_property_id(self, requested_property_id: Optional[str]) -> str:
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
                    detail=f"Access denied for property '{cleaned}'.",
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
    return os.getenv(LPG_TTVC_DEMO_MODE_ENV, "").strip().lower() == "true"


def get_lpg_ttvc_auth_context(request: Request) -> AuthenticatedPropertyContext:
    """Injectable auth dependency resolving verified property memberships.

    Fails closed with HTTP 401 Unauthorized unless either:
    1. Production auth middleware / FastAPI `dependency_overrides` binds verified
       JWT/session memberships from `property_users`, OR
    2. Explicit opt-in demo mode is enabled (`LPG_TTVC_DEMO_MODE=true` AND
       `LPG_TTVC_DEMO_PROPERTY_ID` is non-empty) and no unverified or malformed
       auth/identity headers are present on the request.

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
        demo_property_id = os.getenv(LPG_TTVC_DEMO_PROPERTY_ID_ENV, "").strip()
        if not demo_property_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Demo mode requires LPG_TTVC_DEMO_PROPERTY_ID to be explicitly configured.",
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
        detail="Authentication required to access LPG & TTVC endpoints.",
        headers={"WWW-Authenticate": "Bearer"},
    )


@lru_cache(maxsize=1)
def get_lpg_ttvc_repository() -> LpgTtvcRepositoryProtocol:
    """Singleton DI provider for the LPG & TTVC repository."""
    return lpg_ttvc_store


LpgTtvcRepoDep = Annotated[LpgTtvcRepositoryProtocol, Depends(get_lpg_ttvc_repository)]
LpgTtvcAuthDep = Annotated[AuthenticatedPropertyContext, Depends(get_lpg_ttvc_auth_context)]


@router.get(
    "/lpg/entries",
    response_model=List[LpgEntryResponse],
    summary="List LPG cylinder refill entries",
)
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
    cleaned_period: Optional[str] = None
    if period is not None:
        cleaned_period = period.strip()
        if not cleaned_period or not _PERIOD_PATTERN.match(cleaned_period):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="period filter must use YYYY-MM or YYYY-MM-DD format.",
            )
    try:
        return repo.list_lpg_entries(
            property_id=property_id.strip() if property_id else None,
            allowed_property_ids=allowed_scope,
            period=cleaned_period,
        )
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


@router.post(
    "/lpg/entries",
    response_model=LpgEntryResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Record an LPG cylinder refill entry",
)
def create_lpg_entry(
    payload: LpgEntryCreate,
    repo: LpgTtvcRepoDep,
    auth: LpgTtvcAuthDep,
    idempotency_key: Optional[str] = Header(
        default=None,
        alias="Idempotency-Key",
        description="Optional idempotency key matching payload.operation_id for safe retries.",
    ),
) -> LpgEntryResponse:
    """Validate and record a new LPG cylinder refill entry for an authorized property."""
    authorized_property_id = auth.resolve_target_property_id(payload.property_id)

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
        return repo.create_lpg_entry(
            effective_payload,
            authorized_property_id=authorized_property_id,
        )
    except LpgTtvcAuthorizationError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc
    except LpgTtvcIdempotencyConflictError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc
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
    except LpgTtvcValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc


@router.post(
    "/ttvc/import",
    response_model=TtvcImportResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Commit validated TTVC workbook rows",
)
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
