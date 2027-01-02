"""FastAPI Application Entrypoint for Project Arrow Data Capture & Partner APIs."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.v1.router import api_router
from app.config import settings

OPENAPI_TAGS = [
    {
        "name": "Health",
        "description": "Service readiness, liveness, and runtime configuration checks.",
    },
    {
        "name": "OCR & Bills",
        "description": (
            "Utility bill image upload, dual-engine OCR extraction (PaddleOCR + TrOCR), "
            "draft retrieval, and mandatory Human-in-the-Loop (HITL) confirmation."
        ),
    },
    {
        "name": "Water Meters",
        "description": (
            "Property water meter registry, monthly dial readings, rollover volume "
            "calculation, and reading history."
        ),
    },
    {
        "name": "Scope 3",
        "description": (
            "Scope 3 hospitality activity capture covering Sri Lankan food purchases "
            "(30 categories), waste haulage, outsourced laundry, and guest transport."
        ),
    },
    {
        "name": "LPG & TTVC",
        "description": (
            "LPG cylinder refill tracking with automatic weight calculation and "
            "TTVC Resource Efficiency Excel workbook validation and import."
        ),
    },
    {
        "name": "Email Ingestion",
        "description": (
            "Inbound utility bill email webhook and `.eml` upload ingestion with "
            "SHA-256 deduplication, bill-type classification, and mandatory HITL review queue."
        ),
    },
    {
        "name": "Partner API",
        "description": (
            "Read-only, `X-API-Key`-protected endpoints for external sustainability "
            "partners, verifiers, and downstream reporting integrations."
        ),
    },
]

API_DESCRIPTION = """
**Project Arrow** provides Digital Measurement, Reporting & Verification (MRV) data capture
and integration APIs for Sri Lankan tourist accommodation properties.

### Core Modules
- **OCR & Bills (`/api/v1/ocr/*`):** Utility bill extraction (CEB/LECO, NWSDB, LPG/Fuel) with mandatory Human-in-the-Loop (HITL) verification before entering confirmed ledgers.
- **Water Meters (`/api/v1/water/*`):** Meter registration, monthly dial readings, and dial-rollover consumption calculation (`m³`).
- **Scope 3 (`/api/v1/scope3/*`):** Food purchases (30 Sri Lankan hospitality categories), waste haulage, outsourced laundry, and guest transport capture.
- **LPG & TTVC (`/api/v1/lpg/*`, `/api/v1/ttvc/*`):** LPG cylinder refill entries and row-validated TTVC Excel/CSV workbook imports.
- **Partner API (`/api/v1/partner/*`):** Read-only cross-module property summaries for external partners and auditors.

### Authentication Model
- **Partner API (`/api/v1/partner/*`):** Fail-closed `X-API-Key` authentication configured via `PARTNER_API_KEYS_JSON` or `PARTNER_API_KEY` + `PARTNER_ALLOWED_PROPERTY_IDS`. Unconfigured credentials return `503 Service Unavailable`; missing/invalid keys return `401 Unauthorized`; unauthorized property access returns `403 Forbidden`.
- **Internal Portal APIs (`/api/v1/ocr/*`, `/water/*`, `/scope3/*`, `/lpg/*`, `/ttvc/*`):** Protected by property-scoped authentication dependencies and deployment-level gateway/CORS controls for the Representative Portal.

### Response & Validation Conventions
- Billing periods strictly use real calendar dates in `YYYY-MM` or `YYYY-MM-DD` format (invalid dates or formats return `422 Unprocessable Entity`).
- Supporting evidence attachments carry SHA-256 hex digests (`file_hash`) for audit traceability.
- Domain validation errors return `422 Unprocessable Entity` with descriptive `detail` messages.
""".strip()


def create_app() -> FastAPI:
    """Application factory initializing FastAPI microservice with CORS, OpenAPI metadata, and routing."""
    application = FastAPI(
        title="Project Arrow — Data Capture & Partner API",
        description=API_DESCRIPTION,
        version=settings.SERVICE_VERSION,
        openapi_tags=OPENAPI_TAGS,
        docs_url="/docs",
        redoc_url="/redoc",
        openapi_url="/openapi.json",
    )

    # Enable CORS for React frontend & mobile Capacitor clients
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Mount API v1 router
    application.include_router(api_router, prefix=settings.API_V1_PREFIX)

    @application.get(
        f"{settings.API_V1_PREFIX}/openapi.json",
        include_in_schema=False,
    )
    async def versioned_openapi_alias():
        """Backward-compatible alias for the OpenAPI schema at /api/v1/openapi.json."""
        return JSONResponse(application.openapi())

    @application.get(
        "/",
        tags=["Health"],
        summary="Service root metadata",
        description="Returns high-level service identification, version, and interactive documentation links.",
    )
    async def root():
        """Microservice root metadata."""
        return {
            "service": settings.SERVICE_NAME,
            "version": settings.SERVICE_VERSION,
            "status": "online",
            "documentation": "/docs",
            "openapi": "/openapi.json",
            "api_prefix": settings.API_V1_PREFIX,
        }

    return application


app = create_app()
