"""Read-only Partner API endpoints protected by fail-closed X-API-Key authentication
and per-partner property membership authorization.
"""

from dataclasses import dataclass
from datetime import date, datetime
import hmac
import json
import os
import re
from typing import Annotated, FrozenSet, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Security, status
from fastapi.security import APIKeyHeader

from app.api.v1.lpg_ttvc import get_lpg_ttvc_repository
from app.api.v1.scope3 import get_scope3_repository
from app.api.v1.water import get_water_repository
from app.config import settings
from app.lpg_ttvc.repository import LpgTtvcRepositoryProtocol
from app.schemas.partner import (
    PartnerLpgTtvcSummary,
    PartnerPropertySummaryResponse,
    PartnerScope3Summary,
    PartnerStatusResponse,
    PartnerWaterSummary,
)
from app.schemas.scope3 import Scope3Category
from app.scope3.repository import Scope3RepositoryProtocol
from app.water.repository import WaterRepositoryProtocol

PARTNER_SCHEMA_VERSION = "2026.1"
PARTNER_API_KEY_ENV = "PARTNER_API_KEY"
PARTNER_ID_ENV = "PARTNER_ID"
PARTNER_ALLOWED_PROPERTY_IDS_ENV = "PARTNER_ALLOWED_PROPERTY_IDS"
PARTNER_API_KEYS_JSON_ENV = "PARTNER_API_KEYS_JSON"

_STRICT_PERIOD_REGEX = re.compile(r"^(\d{4})-(\d{2})(?:-(\d{2}))?$")

api_key_header = APIKeyHeader(
    name="X-API-Key",
    scheme_name="PartnerApiKey",
    description="Partner integration API key supplied in the `X-API-Key` request header.",
    auto_error=False,
)


@dataclass(frozen=True)
class PartnerCredential:
    """Configured partner API credential bound to an explicit set of allowed properties."""

    partner_id: str
    api_key: str
    allowed_property_ids: FrozenSet[str]


@dataclass(frozen=True)
class PartnerIdentity:
    """Authenticated partner principal resolved from a verified X-API-Key credential."""

    partner_id: str
    allowed_property_ids: FrozenSet[str]

    def ensure_property_allowed(self, property_id: str) -> str:
        """Validate property_id format and enforce partner property membership."""
        cleaned = property_id.strip()
        if not cleaned:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="property_id cannot be blank.",
            )
        if not self.allowed_property_ids or cleaned not in self.allowed_property_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    f"Partner '{self.partner_id}' is not authorized to access "
                    f"property '{cleaned}'."
                ),
            )
        return cleaned


def _parse_property_ids(raw_values: object) -> FrozenSet[str]:
    if isinstance(raw_values, str):
        return frozenset(p.strip() for p in raw_values.split(",") if p.strip())
    if isinstance(raw_values, (list, tuple, set, frozenset)):
        return frozenset(
            str(p).strip() for p in raw_values if isinstance(p, str) and p.strip()
        )
    return frozenset()


def get_partner_credentials() -> List[PartnerCredential]:
    """Load configured partner API credentials from environment configuration.

    Supports either:
    - `PARTNER_API_KEYS_JSON`: JSON array of
      `{"partner_id": "...", "api_key": "...", "allowed_property_ids": ["..."]}`
    - `PARTNER_API_KEY` (+ optional `PARTNER_ID` and `PARTNER_ALLOWED_PROPERTY_IDS`)

    Returns an empty list when unconfigured or malformed so callers fail closed.
    Override this dependency in production (e.g., secret manager / DB) or tests.
    """
    credentials: List[PartnerCredential] = []

    raw_json = os.getenv(PARTNER_API_KEYS_JSON_ENV, "").strip()
    if raw_json:
        try:
            parsed = json.loads(raw_json)
        except json.JSONDecodeError:
            return []
        if not isinstance(parsed, list):
            return []
        for idx, item in enumerate(parsed):
            if not isinstance(item, dict):
                continue
            api_key = str(item.get("api_key", "")).strip()
            if not api_key:
                continue
            partner_id = str(item.get("partner_id", "")).strip() or f"partner-{idx + 1}"
            allowed = _parse_property_ids(item.get("allowed_property_ids"))
            credentials.append(
                PartnerCredential(
                    partner_id=partner_id,
                    api_key=api_key,
                    allowed_property_ids=allowed,
                )
            )

    single_key = os.getenv(PARTNER_API_KEY_ENV, "").strip()
    if single_key:
        partner_id = os.getenv(PARTNER_ID_ENV, "").strip() or "configured-partner"
        allowed = _parse_property_ids(os.getenv(PARTNER_ALLOWED_PROPERTY_IDS_ENV, ""))
        credentials.append(
            PartnerCredential(
                partner_id=partner_id,
                api_key=single_key,
                allowed_property_ids=allowed,
            )
        )

    return credentials


def verify_partner_identity(
    provided_key: Optional[str] = Security(api_key_header),
    credentials: List[PartnerCredential] = Depends(get_partner_credentials),
) -> PartnerIdentity:
    """Authenticate X-API-Key in constant time and resolve PartnerIdentity.

    Fails closed when partner credentials are not configured (HTTP 503) or when
    the X-API-Key header is missing, blank, or does not match (HTTP 401).
    """
    valid_credentials = [c for c in credentials if c.api_key and c.api_key.strip()]
    if not valid_credentials:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Partner API authentication is not configured.",
        )

    candidate = provided_key.strip() if provided_key is not None else ""
    if not candidate:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-API-Key header.",
            headers={"WWW-Authenticate": "ApiKey"},
        )

    matched: Optional[PartnerCredential] = None
    for cred in valid_credentials:
        if hmac.compare_digest(candidate, cred.api_key.strip()) and matched is None:
            matched = cred

    if matched is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-API-Key header.",
            headers={"WWW-Authenticate": "ApiKey"},
        )

    return PartnerIdentity(
        partner_id=matched.partner_id,
        allowed_property_ids=matched.allowed_property_ids,
    )


def parse_strict_period(period: Optional[str]) -> Optional[str]:
    """Strictly validate `period` in `YYYY-MM` or `YYYY-MM-DD` format without truncation.

    Verifies real calendar month/day validity and normalizes to `YYYY-MM`.
    Rejects blank/whitespace strings, impossible calendar dates, and trailing garbage with HTTP 422.
    """
    if period is None:
        return None

    if not period or period != period.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid period format. Expected real calendar date in 'YYYY-MM' or 'YYYY-MM-DD' format.",
        )

    match = _STRICT_PERIOD_REGEX.fullmatch(period)
    if not match:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid period format. Expected real calendar date in 'YYYY-MM' or 'YYYY-MM-DD' format.",
        )

    year = int(match.group(1))
    month = int(match.group(2))
    day = int(match.group(3)) if match.group(3) is not None else 1

    try:
        validated = date(year, month, day)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Invalid calendar date in period '{period}'.",
        ) from exc

    return f"{validated.year:04d}-{validated.month:02d}"


PartnerAuthDep = Annotated[PartnerIdentity, Depends(verify_partner_identity)]
WaterRepoDep = Annotated[WaterRepositoryProtocol, Depends(get_water_repository)]
Scope3RepoDep = Annotated[Scope3RepositoryProtocol, Depends(get_scope3_repository)]
LpgTtvcRepoDep = Annotated[LpgTtvcRepositoryProtocol, Depends(get_lpg_ttvc_repository)]

router = APIRouter(
    prefix="/partner",
    tags=["Partner API"],
    responses={
        status.HTTP_401_UNAUTHORIZED: {
            "description": "Missing or invalid `X-API-Key` header.",
        },
        status.HTTP_503_SERVICE_UNAVAILABLE: {
            "description": "Partner API credentials are not configured on the server.",
        },
    },
)


@router.get(
    "/status",
    response_model=PartnerStatusResponse,
    status_code=status.HTTP_200_OK,
    summary="Get Partner API service status & capabilities",
    description=(
        "Returns operational readiness, API version, database/contract schema version, "
        "and supported Project Arrow capture modules. Requires a valid `X-API-Key` header."
    ),
)
async def get_partner_status(
    _partner: PartnerAuthDep,
) -> PartnerStatusResponse:
    return PartnerStatusResponse(
        status="operational",
        service=settings.SERVICE_NAME,
        api_version=settings.SERVICE_VERSION,
        schema_version=PARTNER_SCHEMA_VERSION,
        auth_scheme="X-API-Key",
        timestamp=datetime.utcnow(),
    )


@router.get(
    "/properties/{property_id}/summary",
    response_model=PartnerPropertySummaryResponse,
    status_code=status.HTTP_200_OK,
    summary="Get aggregated read-only sustainability summary for a property",
    description=(
        "Aggregates read-only sustainability capture totals across Water Meters, "
        "Scope 3 (food, waste, laundry, guest transport), LPG Cylinder refills, and "
        "TTVC Excel imports for an authorized `property_id`, optionally filtered by a "
        "strictly validated billing period (`YYYY-MM` or `YYYY-MM-DD`)."
    ),
    responses={
        status.HTTP_403_FORBIDDEN: {
            "description": "Authenticated partner is not authorized to access the requested property.",
        },
        status.HTTP_422_UNPROCESSABLE_ENTITY: {
            "description": "Blank `property_id` or invalid `period` format/calendar date.",
        },
    },
)
async def get_partner_property_summary(
    property_id: str,
    partner: PartnerAuthDep,
    water_repo: WaterRepoDep,
    scope3_repo: Scope3RepoDep,
    lpg_ttvc_repo: LpgTtvcRepoDep,
    period: Optional[str] = Query(
        default=None,
        description="Optional billing period filter strictly in `YYYY-MM` or `YYYY-MM-DD` format.",
        examples=["2026-10"],
    ),
) -> PartnerPropertySummaryResponse:
    # Enforce partner property authorization BEFORE querying any repository
    authorized_property_id = partner.ensure_property_allowed(property_id)
    normalized_period = parse_strict_period(period)

    # 1. Water Meters aggregation
    meters = water_repo.list_meters(property_id=authorized_property_id)
    readings = water_repo.list_readings(property_id=authorized_property_id)
    if normalized_period:
        readings = [r for r in readings if r.period.isoformat().startswith(normalized_period)]

    water_summary = PartnerWaterSummary(
        registered_meters_count=len(meters),
        active_meters_count=sum(1 for m in meters if m.is_active),
        readings_count=len(readings),
        total_volume_m3=round(sum(r.volume_m3 for r in readings), 4),
        rollover_readings_count=sum(1 for r in readings if r.is_rollover),
    )

    # 2. Scope 3 aggregation
    scope3_entries = scope3_repo.list_entries(
        property_id=authorized_property_id,
        period=normalized_period,
    )
    counts_by_category = {
        cat.value: sum(1 for e in scope3_entries if e.category == cat)
        for cat in Scope3Category
    }
    scope3_summary = PartnerScope3Summary(
        entries_count=len(scope3_entries),
        counts_by_category=counts_by_category,
        total_food_kg=round(
            sum(e.quantity for e in scope3_entries if e.category == Scope3Category.FOOD), 4
        ),
        total_waste_kg=round(
            sum(e.quantity for e in scope3_entries if e.category == Scope3Category.WASTE), 4
        ),
        total_laundry_kg=round(
            sum(e.quantity for e in scope3_entries if e.category == Scope3Category.LAUNDRY), 4
        ),
        total_transport_km=round(
            sum(e.quantity for e in scope3_entries if e.category == Scope3Category.TRANSPORT), 4
        ),
        estimated_food_co2e_kg=round(
            sum(e.estimated_co2e_kg or 0.0 for e in scope3_entries), 4
        ),
    )

    # 3. LPG & TTVC aggregation
    lpg_entries = lpg_ttvc_repo.list_lpg_entries(
        property_id=authorized_property_id,
        period=normalized_period,
    )
    ttvc_rows = lpg_ttvc_repo.list_imported_ttvc_rows(
        property_id=authorized_property_id,
        period=normalized_period,
    )
    all_ttvc_jobs = lpg_ttvc_repo.list_import_jobs(property_id=authorized_property_id)
    lifetime_job_ids = {job.import_job_id for job in all_ttvc_jobs}

    if normalized_period:
        period_job_ids = {
            job.import_job_id
            for job in all_ttvc_jobs
            if any(row.period == normalized_period for row in job.imported_rows)
        }
    else:
        period_job_ids = lifetime_job_ids

    lpg_ttvc_summary = PartnerLpgTtvcSummary(
        lpg_entries_count=len(lpg_entries),
        total_lpg_cylinders=sum(e.cylinder_count for e in lpg_entries),
        total_lpg_weight_kg=round(sum(e.total_weight_kg for e in lpg_entries), 4),
        total_lpg_cost_lkr=round(sum(e.cost_lkr or 0.0 for e in lpg_entries), 2),
        ttvc_imported_rows_count=len(ttvc_rows),
        ttvc_import_jobs_count=len(period_job_ids),
        ttvc_lifetime_import_jobs_count=len(lifetime_job_ids),
    )

    total_records = (
        water_summary.readings_count
        + scope3_summary.entries_count
        + lpg_ttvc_summary.lpg_entries_count
        + lpg_ttvc_summary.ttvc_imported_rows_count
    )

    return PartnerPropertySummaryResponse(
        property_id=authorized_property_id,
        period=normalized_period,
        schema_version=PARTNER_SCHEMA_VERSION,
        total_records_count=total_records,
        water=water_summary,
        scope3=scope3_summary,
        lpg_ttvc=lpg_ttvc_summary,
        generated_at=datetime.utcnow(),
    )
