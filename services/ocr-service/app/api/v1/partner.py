"""Read-only Partner API endpoints protected by X-API-Key authentication."""

import hmac
import os
from datetime import datetime
from typing import Annotated, Optional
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
DEV_FALLBACK_PARTNER_API_KEY = "arrow-partner-dev-key"

api_key_header = APIKeyHeader(
    name="X-API-Key",
    scheme_name="PartnerApiKey",
    description="Partner integration API key supplied in the `X-API-Key` request header.",
    auto_error=False,
)


def _get_expected_partner_api_key() -> str:
    """Resolve the active partner API key from environment with safe dev/test fallback."""
    configured = os.getenv("PARTNER_API_KEY", "").strip()
    return configured if configured else DEV_FALLBACK_PARTNER_API_KEY


def verify_partner_api_key(
    provided_key: Optional[str] = Security(api_key_header),
) -> str:
    """Validate the X-API-Key header in constant time."""
    expected_key = _get_expected_partner_api_key()
    if not provided_key or not hmac.compare_digest(provided_key.strip(), expected_key):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-API-Key header.",
            headers={"WWW-Authenticate": "ApiKey"},
        )
    return provided_key


PartnerAuthDep = Annotated[str, Depends(verify_partner_api_key)]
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
    _api_key: PartnerAuthDep,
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
        "TTVC Excel imports for a given `property_id`, optionally filtered by billing month (`YYYY-MM`)."
    ),
)
async def get_partner_property_summary(
    property_id: str,
    _api_key: PartnerAuthDep,
    water_repo: WaterRepoDep,
    scope3_repo: Scope3RepoDep,
    lpg_ttvc_repo: LpgTtvcRepoDep,
    period: Optional[str] = Query(
        default=None,
        description="Optional billing month filter in `YYYY-MM` or `YYYY-MM-01` format.",
        examples=["2026-10"],
    ),
) -> PartnerPropertySummaryResponse:
    normalized_period = period.strip()[:7] if period and period.strip() else None

    # 1. Water Meters aggregation
    meters = water_repo.list_meters(property_id=property_id)
    readings = water_repo.list_readings(property_id=property_id)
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
        property_id=property_id,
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
        property_id=property_id,
        period=normalized_period,
    )
    ttvc_rows = lpg_ttvc_repo.list_imported_ttvc_rows(
        property_id=property_id,
        period=normalized_period,
    )
    ttvc_jobs = lpg_ttvc_repo.list_import_jobs(property_id=property_id)

    lpg_ttvc_summary = PartnerLpgTtvcSummary(
        lpg_entries_count=len(lpg_entries),
        total_lpg_cylinders=sum(e.cylinder_count for e in lpg_entries),
        total_lpg_weight_kg=round(sum(e.total_weight_kg for e in lpg_entries), 4),
        total_lpg_cost_lkr=round(sum(e.cost_lkr or 0.0 for e in lpg_entries), 2),
        ttvc_imported_rows_count=len(ttvc_rows),
        ttvc_import_jobs_count=len(ttvc_jobs),
    )

    total_records = (
        water_summary.readings_count
        + scope3_summary.entries_count
        + lpg_ttvc_summary.lpg_entries_count
        + lpg_ttvc_summary.ttvc_imported_rows_count
    )

    return PartnerPropertySummaryResponse(
        property_id=property_id,
        period=normalized_period,
        schema_version=PARTNER_SCHEMA_VERSION,
        total_records_count=total_records,
        water=water_summary,
        scope3=scope3_summary,
        lpg_ttvc=lpg_ttvc_summary,
        generated_at=datetime.utcnow(),
    )
