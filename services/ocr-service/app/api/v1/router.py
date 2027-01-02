"""Central API v1 router unifying health, extraction, and confirmation routes."""

from fastapi import APIRouter
from app.api.v1.health import router as health_router
from app.api.v1.extract import router as extract_router
from app.api.v1.confirm import router as confirm_router
from app.api.v1.water import router as water_router
from app.api.v1.scope3 import router as scope3_router
from app.api.v1.lpg_ttvc import router as lpg_ttvc_router
from app.api.v1.partner import router as partner_router
from app.api.v1.email_ingest import router as email_ingest_router

api_router = APIRouter()
api_router.include_router(health_router)
api_router.include_router(extract_router)
api_router.include_router(confirm_router)
api_router.include_router(water_router)
api_router.include_router(scope3_router)
api_router.include_router(lpg_ttvc_router)
api_router.include_router(partner_router)
api_router.include_router(email_ingest_router)
