"""FastAPI routes for Deliverable #5: Email Bill Ingestion.

Security & safety guarantees:
- Webhook intake (`POST /ingest/email`, `POST /ingest/email/eml`) requires a verified
  `X-Webhook-Secret` credential bound to explicit allowed property IDs (fails closed with
  HTTP 503 when unconfigured, HTTP 401 when invalid/missing, HTTP 403 for unauthorized property).
- Portal read & evidence routes (`GET /ingest/email/records`, `GET /ingest/email/records/{id}/evidence`)
  require a verified `EmailPortalAuthContext` (fails closed with HTTP 401 when unauthenticated,
  strictly property-scoped even when `property_id` filter is omitted).
- Enforces streaming whole-message size bounds (HTTP 413), attachment count limits (HTTP 422),
  magic-byte media sniffing (HTTP 415), and atomic evidence persistence (HTTP 503 on failure).
"""

from dataclasses import dataclass
from functools import lru_cache
import hmac
import json
import os
from typing import Annotated, FrozenSet, List, Optional

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    Response,
    Security,
    UploadFile,
    status,
)
from fastapi.security import APIKeyHeader
from pydantic import ValidationError

from app.email_ingest.evidence_store import EmailEvidenceStorageError
from app.email_ingest import repository as email_repo_module
from app.email_ingest.repository import (
    EmailIngestAuthorizationError,
    EmailIngestPayloadTooLargeError,
    EmailIngestRepositoryProtocol,
    EmailIngestUnsupportedMediaError,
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

EMAIL_WEBHOOK_SECRET_ENV = "EMAIL_INGEST_WEBHOOK_SECRET"
EMAIL_WEBHOOK_ID_ENV = "EMAIL_INGEST_WEBHOOK_ID"
EMAIL_WEBHOOK_ALLOWED_PROPERTIES_ENV = "EMAIL_INGEST_WEBHOOK_ALLOWED_PROPERTY_IDS"
EMAIL_WEBHOOK_KEYS_JSON_ENV = "EMAIL_INGEST_WEBHOOK_KEYS_JSON"

webhook_secret_header = APIKeyHeader(
    name="X-Webhook-Secret",
    scheme_name="EmailWebhookSecret",
    description="Shared secret supplied by the inbound mail webhook in `X-Webhook-Secret`.",
    auto_error=False,
)


@dataclass(frozen=True)
class EmailWebhookCredential:
    """Configured inbound mail webhook credential scoped to explicit properties."""

    webhook_id: str
    secret: str
    allowed_property_ids: FrozenSet[str]


@dataclass(frozen=True)
class EmailWebhookPrincipal:
    """Authenticated inbound webhook identity."""

    webhook_id: str
    allowed_property_ids: FrozenSet[str]

    def resolve_target_property_id(self, requested_property_id: str) -> str:
        cleaned = (requested_property_id or "").strip()
        if not cleaned:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="property_id cannot be blank.",
            )
        if not self.allowed_property_ids or cleaned not in self.allowed_property_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    f"Webhook '{self.webhook_id}' is not authorized to ingest bills "
                    f"for property '{cleaned}'."
                ),
            )
        return cleaned


@dataclass(frozen=True)
class EmailPortalAuthContext:
    """Verified portal user identity and authorized property memberships."""

    user_id: str
    role: str
    allowed_property_ids: FrozenSet[str]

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


def _parse_property_ids(raw: object) -> FrozenSet[str]:
    if isinstance(raw, str):
        return frozenset(p.strip() for p in raw.split(",") if p.strip())
    if isinstance(raw, (list, tuple, set, frozenset)):
        return frozenset(str(p).strip() for p in raw if isinstance(p, str) and p.strip())
    return frozenset()


def get_email_webhook_credentials() -> List[EmailWebhookCredential]:
    """Load configured webhook secrets and allowed properties from environment.

    Returns an empty list when unconfigured or malformed so webhook intake fails closed.
    """
    creds: List[EmailWebhookCredential] = []

    raw_json = os.getenv(EMAIL_WEBHOOK_KEYS_JSON_ENV, "").strip()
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
            secret = str(item.get("secret", "")).strip()
            if not secret:
                continue
            webhook_id = str(item.get("webhook_id", "")).strip() or f"webhook-{idx + 1}"
            allowed = _parse_property_ids(item.get("allowed_property_ids"))
            creds.append(
                EmailWebhookCredential(
                    webhook_id=webhook_id,
                    secret=secret,
                    allowed_property_ids=allowed,
                )
            )

    single_secret = os.getenv(EMAIL_WEBHOOK_SECRET_ENV, "").strip()
    if single_secret:
        webhook_id = os.getenv(EMAIL_WEBHOOK_ID_ENV, "").strip() or "configured-webhook"
        allowed = _parse_property_ids(os.getenv(EMAIL_WEBHOOK_ALLOWED_PROPERTIES_ENV, ""))
        creds.append(
            EmailWebhookCredential(
                webhook_id=webhook_id,
                secret=single_secret,
                allowed_property_ids=allowed,
            )
        )

    return creds


def verify_email_webhook_auth(
    provided_secret: Optional[str] = Security(webhook_secret_header),
    credentials: List[EmailWebhookCredential] = Depends(get_email_webhook_credentials),
) -> EmailWebhookPrincipal:
    """Authenticate inbound webhook secret in constant time; fails closed when unconfigured."""
    valid_creds = [c for c in credentials if c.secret and c.secret.strip()]
    if not valid_creds:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Email ingestion webhook authentication is not configured.",
        )

    candidate = provided_secret.strip() if provided_secret is not None else ""
    if not candidate:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid X-Webhook-Secret header.",
            headers={"WWW-Authenticate": "ApiKey"},
        )

    matched: Optional[EmailWebhookCredential] = None
    for cred in valid_creds:
        if hmac.compare_digest(candidate, cred.secret.strip()) and matched is None:
            matched = cred

    if matched is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid X-Webhook-Secret header.",
            headers={"WWW-Authenticate": "ApiKey"},
        )

    return EmailWebhookPrincipal(
        webhook_id=matched.webhook_id,
        allowed_property_ids=matched.allowed_property_ids,
    )


def get_email_portal_auth_context(request: Request) -> EmailPortalAuthContext:
    """Injectable portal authentication dependency — fails closed (HTTP 401) by default.

    Override via FastAPI `dependency_overrides` or verified session/JWT middleware.
    Never falls back to demo identities and never trusts raw client identity headers.
    """
    auth_header = request.headers.get("authorization")
    if auth_header is not None:
        stripped = auth_header.strip()
        if not stripped:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authorization header cannot be blank.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        parts = stripped.split(None, 1)
        if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Malformed Authorization header. Expected 'Bearer <token>'.",
                headers={"WWW-Authenticate": "Bearer"},
            )

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Authentication required to access email bill intake records.",
        headers={"WWW-Authenticate": "Bearer"},
    )


@lru_cache(maxsize=1)
def get_email_ingest_repository() -> EmailIngestRepositoryProtocol:
    """Singleton DI provider for the Email Ingestion repository."""
    return email_ingest_store


EmailIngestRepoDep = Annotated[
    EmailIngestRepositoryProtocol, Depends(get_email_ingest_repository)
]
EmailWebhookAuthDep = Annotated[EmailWebhookPrincipal, Depends(verify_email_webhook_auth)]
EmailPortalAuthDep = Annotated[EmailPortalAuthContext, Depends(get_email_portal_auth_context)]

router = APIRouter(prefix="/ingest/email", tags=["Email Ingestion"])


async def _read_bounded_request_body(request: Request, max_bytes: int) -> bytes:
    """Read request stream up to `max_bytes + 1` bytes before failing closed with HTTP 413."""
    content_length_raw = request.headers.get("content-length")
    if content_length_raw is not None:
        try:
            if int(content_length_raw.strip()) > max_bytes:
                raise HTTPException(
                    status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                    detail=f"Webhook payload exceeds maximum allowed size of {max_bytes} bytes.",
                )
        except ValueError:
            pass

    chunks: List[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"Webhook payload exceeds maximum allowed size of {max_bytes} bytes.",
            )
        chunks.append(chunk)
    return b"".join(chunks)


async def _read_bounded_upload(upload: UploadFile, max_bytes: int) -> bytes:
    """Read an uploaded `.eml` stream up to `max_bytes + 1` bytes before failing closed with HTTP 413."""
    chunks: List[bytes] = []
    total = 0
    chunk_size = min(64 * 1024, max_bytes + 1)
    while True:
        chunk = await upload.read(chunk_size)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"Uploaded .eml file exceeds maximum allowed size of {max_bytes} bytes.",
            )
        chunks.append(chunk)
    return b"".join(chunks)


def _translate_domain_error(exc: Exception) -> HTTPException:
    if isinstance(exc, EmailIngestPayloadTooLargeError):
        return HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=str(exc),
        )
    if isinstance(exc, EmailIngestUnsupportedMediaError):
        return HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=str(exc),
        )
    if isinstance(exc, EmailIngestAuthorizationError):
        return HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        )
    if isinstance(exc, EmailEvidenceStorageError):
        return HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        )
    if isinstance(exc, EmailIngestValidationError):
        return HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        )
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        detail=str(exc),
    )


@router.post(
    "",
    response_model=EmailIngestResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Ingest utility bill email webhook payload",
    description=(
        "Authenticated (`X-Webhook-Secret`) JSON webhook endpoint. Enforces pre-decode size "
        "and attachment count bounds, verifies magic-byte media formats (PDF/JPG/PNG), persists "
        "original attachment evidence atomically, computes SHA-256 hashes, and queues new bills "
        "in `pending_review` state (never auto-confirmed)."
    ),
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "application/json": {
                    "schema": EmailIngestRequest.model_json_schema(),
                }
            },
        }
    },
    responses={
        status.HTTP_401_UNAUTHORIZED: {"description": "Missing or invalid `X-Webhook-Secret` header."},
        status.HTTP_403_FORBIDDEN: {"description": "Webhook is not authorized for the target property."},
        status.HTTP_413_REQUEST_ENTITY_TOO_LARGE: {"description": "Message or attachment exceeds size bounds."},
        status.HTTP_415_UNSUPPORTED_MEDIA_TYPE: {"description": "Unsupported or mismatched attachment media type."},
        status.HTTP_503_SERVICE_UNAVAILABLE: {"description": "Webhook auth unconfigured or evidence storage failed."},
    },
)
async def ingest_email_webhook(
    request: Request,
    webhook: EmailWebhookAuthDep,
    repo: EmailIngestRepoDep,
) -> EmailIngestResponse:
    max_msg_bytes = email_repo_module.MAX_MESSAGE_BYTES
    max_attachments = email_repo_module.MAX_ATTACHMENTS

    raw_body = await _read_bounded_request_body(request, max_msg_bytes)
    try:
        parsed_json = json.loads(raw_body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Request body must be valid UTF-8 JSON.",
        ) from exc

    if not isinstance(parsed_json, dict):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Webhook payload must be a JSON object.",
        )

    # Enforce attachment count bound BEFORE Pydantic model construction / base64 decoding
    raw_attachments = parsed_json.get("attachments")
    if isinstance(raw_attachments, list) and len(raw_attachments) > max_attachments:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Email exceeds maximum allowed attachment count ({max_attachments}).",
        )

    try:
        payload = EmailIngestRequest.model_validate(parsed_json)
    except ValidationError as exc:
        first_err = exc.errors()[0] if exc.errors() else {}
        loc = ".".join(str(p) for p in first_err.get("loc", ()))
        msg_text = first_err.get("msg", "Invalid webhook payload.")
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Invalid field '{loc}': {msg_text}" if loc else msg_text,
        ) from exc

    authorized_property_id = webhook.resolve_target_property_id(payload.property_id)

    try:
        return repo.ingest_email(payload, authorized_property_id=authorized_property_id)
    except (
        EmailIngestValidationError,
        EmailIngestAuthorizationError,
        EmailEvidenceStorageError,
    ) as exc:
        raise _translate_domain_error(exc) from exc


@router.post(
    "/eml",
    response_model=EmailIngestResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Ingest raw .eml email file upload",
    description=(
        "Authenticated (`X-Webhook-Secret`) RFC-822 `.eml` intake endpoint. Streams up to the "
        "whole-message limit before parsing, validates attachment counts and media signatures, "
        "persists original attachment evidence atomically, and queues attachments as `pending_review`."
    ),
    responses={
        status.HTTP_401_UNAUTHORIZED: {"description": "Missing or invalid `X-Webhook-Secret` header."},
        status.HTTP_403_FORBIDDEN: {"description": "Webhook is not authorized for the target property."},
        status.HTTP_413_REQUEST_ENTITY_TOO_LARGE: {"description": "Uploaded `.eml` exceeds size bounds."},
        status.HTTP_415_UNSUPPORTED_MEDIA_TYPE: {"description": "Unsupported or mismatched attachment media type."},
        status.HTTP_503_SERVICE_UNAVAILABLE: {"description": "Webhook auth unconfigured or evidence storage failed."},
    },
)
async def ingest_eml_file(
    webhook: EmailWebhookAuthDep,
    repo: EmailIngestRepoDep,
    file: UploadFile = File(..., description="Raw .eml email file containing bill attachments."),
    property_id: str = Form(
        ...,
        min_length=1,
        max_length=64,
        description="Explicit authorized target property identifier (no hardcoded default).",
    ),
) -> EmailIngestResponse:
    authorized_property_id = webhook.resolve_target_property_id(property_id)
    raw_bytes = await _read_bounded_upload(file, email_repo_module.MAX_MESSAGE_BYTES)

    try:
        parsed_request = parse_eml_bytes(
            raw_bytes,
            property_id=authorized_property_id,
            max_message_bytes=email_repo_module.MAX_MESSAGE_BYTES,
            max_attachments=email_repo_module.MAX_ATTACHMENTS,
        )
        return repo.ingest_email(
            parsed_request,
            authorized_property_id=authorized_property_id,
        )
    except (
        EmailIngestValidationError,
        EmailIngestAuthorizationError,
        EmailEvidenceStorageError,
    ) as exc:
        raise _translate_domain_error(exc) from exc


@router.get(
    "/records",
    response_model=List[EmailIngestRecord],
    summary="List ingested email bill intake records",
    description=(
        "Returns ingested email bill records ordered newest first, strictly scoped to the "
        "authenticated caller's authorized property memberships even when `property_id` is omitted."
    ),
    responses={
        status.HTTP_401_UNAUTHORIZED: {"description": "Authentication required."},
        status.HTTP_403_FORBIDDEN: {"description": "Caller is not authorized for the requested property."},
    },
)
async def list_ingested_email_records(
    auth: EmailPortalAuthDep,
    repo: EmailIngestRepoDep,
    property_id: Optional[str] = Query(
        default=None,
        description="Optional property ID filter (must be within authenticated memberships).",
    ),
    record_status: Optional[EmailIngestStatus] = Query(
        default=None,
        alias="status",
        description="Filter by intake status (e.g. `pending_review`).",
    ),
) -> List[EmailIngestRecord]:
    allowed_scope = auth.resolve_read_scope(property_id)
    try:
        return repo.list_records(
            property_id=property_id.strip() if property_id else None,
            allowed_property_ids=allowed_scope,
            status=record_status,
        )
    except (EmailIngestValidationError, EmailIngestAuthorizationError) as exc:
        raise _translate_domain_error(exc) from exc


@router.get(
    "/records/{record_id}/evidence",
    summary="Retrieve persisted original attachment evidence for an intake record",
    description=(
        "Returns the exact persisted original attachment bytes and MIME type for an email intake "
        "record, strictly enforcing the authenticated caller's property memberships."
    ),
    responses={
        status.HTTP_200_OK: {
            "description": "Original attachment bytes.",
            "content": {
                "application/pdf": {},
                "image/png": {},
                "image/jpeg": {},
            },
        },
        status.HTTP_401_UNAUTHORIZED: {"description": "Authentication required."},
        status.HTTP_403_FORBIDDEN: {"description": "Caller is not authorized for the record's property."},
        status.HTTP_404_NOT_FOUND: {"description": "Record or evidence blob not found."},
    },
)
async def get_ingested_email_evidence(
    record_id: str,
    auth: EmailPortalAuthDep,
    repo: EmailIngestRepoDep,
) -> Response:
    allowed_scope = auth.resolve_read_scope(None)
    try:
        blob = repo.get_evidence(record_id, allowed_property_ids=allowed_scope)
    except EmailIngestAuthorizationError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc

    if blob is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Evidence for intake record '{record_id}' was not found.",
        )

    safe_filename = blob.file_name.replace('"', "")
    return Response(
        content=blob.data,
        media_type=blob.content_type,
        headers={
            "Content-Disposition": f'inline; filename="{safe_filename}"',
            "X-Evidence-SHA256": blob.file_hash,
            "X-Evidence-Ref": blob.evidence_ref,
        },
    )
