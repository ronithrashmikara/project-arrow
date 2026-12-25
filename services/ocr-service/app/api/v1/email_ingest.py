"""FastAPI routes for Deliverable #5: Email Bill Ingestion."""

from functools import lru_cache
from typing import Annotated, List, Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status

from app.email_ingest.repository import (
    EmailIngestRepositoryProtocol,
    EmailIngestValidationError,
    email_ingest_store,
    parse_eml_bytes,
)
from app.schemas.email_ingest import (
    EmailIngestRecord,
    EmailIngestRequest,
    EmailIngestResponse,
    EmailIngestStatus,
)

router = APIRouter(prefix="/ingest/email", tags=["Email Ingestion"])


@lru_cache(maxsize=1)
def get_email_ingest_repository() -> EmailIngestRepositoryProtocol:
    """Singleton DI provider for the Email Ingestion repository."""
    return email_ingest_store


EmailIngestRepoDep = Annotated[
    EmailIngestRepositoryProtocol, Depends(get_email_ingest_repository)
]


@router.post(
    "",
    response_model=EmailIngestResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Ingest utility bill email webhook payload",
    description=(
        "Validates an incoming utility bill email JSON webhook (`sender`, `subject`, `body`, "
        "`received_at`, and base64 PDF/JPG/PNG attachments), computes SHA-256 hashes, classifies "
        "likely bill type (`electricity`, `water`, `lpg`, `fuel`), detects duplicate attachments, "
        "and queues new bills in `pending_review` state (never auto-confirmed)."
    ),
)
async def ingest_email_webhook(
    payload: EmailIngestRequest,
    repo: EmailIngestRepoDep,
) -> EmailIngestResponse:
    try:
        return repo.ingest_email(payload)
    except EmailIngestValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc


@router.post(
    "/eml",
    response_model=EmailIngestResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Ingest raw .eml email file upload",
    description=(
        "Parses a raw RFC-822 `.eml` file upload, extracts supported PDF/JPG/PNG bill attachments, "
        "computes SHA-256 hashes, detects bill type, and queues each attachment as `pending_review`."
    ),
)
async def ingest_eml_file(
    repo: EmailIngestRepoDep,
    file: UploadFile = File(..., description="Raw .eml email file containing bill attachments."),
    property_id: str = Form(
        default="prop-cinnamon-wild-yala",
        description="Target property identifier.",
    ),
) -> EmailIngestResponse:
    raw_bytes = await file.read()
    try:
        parsed_request = parse_eml_bytes(raw_bytes, property_id=property_id)
        return repo.ingest_email(parsed_request)
    except EmailIngestValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc


@router.get(
    "/records",
    response_model=List[EmailIngestRecord],
    summary="List ingested email bill intake records",
    description="Returns ingested email bill records ordered newest first, with optional property and status filters.",
)
async def list_ingested_email_records(
    repo: EmailIngestRepoDep,
    property_id: Optional[str] = Query(default=None, description="Filter by property ID."),
    record_status: Optional[EmailIngestStatus] = Query(
        default=None,
        alias="status",
        description="Filter by intake status (e.g. `pending_review`).",
    ),
) -> List[EmailIngestRecord]:
    return repo.list_records(property_id=property_id, status=record_status)
