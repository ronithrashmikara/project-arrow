"""In-memory repository, bounded `.eml` parser, media sniffer, and atomic evidence intake
for Email Bill Ingestion.

Structured behind `EmailIngestRepositoryProtocol` and `EmailEvidenceStoreProtocol`
so deployments can swap in PostgreSQL + object storage without changing route handlers.
Enforces mandatory HITL review (all accepted attachments enter `pending_review`).
"""

from __future__ import annotations

import base64
import binascii
from datetime import datetime
from email import message_from_bytes, policy
from email.utils import parsedate_to_datetime
import hashlib
from typing import Collection, Dict, List, Optional, Protocol, Tuple, runtime_checkable
import uuid

from pydantic import ValidationError

from app.email_ingest.evidence_store import (
    EmailEvidenceStorageError,
    EmailEvidenceStoreProtocol,
    InMemoryEmailEvidenceStore,
    StoredEvidenceBlob,
)
from app.schemas.email_ingest import (
    DetectedBillType,
    EmailAttachmentInput,
    EmailIngestRecord,
    EmailIngestRequest,
    EmailIngestResponse,
    EmailIngestStatus,
)


class EmailIngestValidationError(ValueError):
    """Raised when an incoming email payload or attachment fails domain validation (HTTP 422)."""


class EmailIngestPayloadTooLargeError(EmailIngestValidationError):
    """Raised when a message or attachment exceeds size bounds (HTTP 413)."""


class EmailIngestUnsupportedMediaError(EmailIngestValidationError):
    """Raised when an attachment's declared or sniffed media format is unsupported/mismatched (HTTP 415)."""


class EmailIngestAuthorizationError(PermissionError):
    """Raised when a caller attempts to read or write outside authorized property memberships (HTTP 403)."""


ALLOWED_EXTENSIONS = {"pdf", "jpg", "jpeg", "png"}
EXTENSION_TO_MIME: Dict[str, str] = {
    "pdf": "application/pdf",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "png": "image/png",
}
ALLOWED_MIME_TYPES = {"application/pdf", "image/jpeg", "image/jpg", "image/png"}

MAX_MESSAGE_BYTES = 20 * 1024 * 1024  # 20 MB whole-message cap
MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024  # 15 MB per-attachment cap
MAX_ATTACHMENTS = 10


def _max_base64_chars_for_bytes(max_bytes: int) -> int:
    return ((max_bytes + 2) // 3) * 4 + 4096


def sniff_media_type(data: bytes) -> Optional[str]:
    """Inspect magic bytes to determine actual media format (PDF, PNG, or JPEG)."""
    if data.startswith(b"%PDF-"):
        return "application/pdf"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    return None


def detect_bill_type(
    sender: str,
    subject: str,
    body: str,
    file_name: str,
) -> DetectedBillType:
    """Infer likely Sri Lankan utility bill category from email metadata and filename."""
    combined = f"{sender} {subject} {body} {file_name}".lower()

    if any(
        kw in combined
        for kw in ("nwsdb", "waterboard", "water bill", "water supply", "m3", "cubic meter")
    ):
        return DetectedBillType.WATER

    if any(
        kw in combined
        for kw in ("litro", "laugfs", "lpg", "lp gas", "cylinder", "cooking gas")
    ):
        return DetectedBillType.LPG

    if any(
        kw in combined
        for kw in ("ceypetco", "lioc", "diesel", "petrol", "fuel", "generator fuel", "bowser")
    ):
        return DetectedBillType.FUEL

    return DetectedBillType.ELECTRICITY


def parse_eml_bytes(
    raw_bytes: bytes,
    property_id: str,
    *,
    max_message_bytes: Optional[int] = None,
    max_attachments: Optional[int] = None,
) -> EmailIngestRequest:
    """Parse a raw RFC-822 `.eml` email file into an EmailIngestRequest with strict bounds."""
    msg_limit = MAX_MESSAGE_BYTES if max_message_bytes is None else max_message_bytes
    att_limit = MAX_ATTACHMENTS if max_attachments is None else max_attachments

    if not raw_bytes:
        raise EmailIngestValidationError("Uploaded .eml file is empty.")
    if len(raw_bytes) > msg_limit:
        raise EmailIngestPayloadTooLargeError(
            f"Email message exceeds maximum allowed size of {msg_limit} bytes."
        )

    cleaned_property_id = (property_id or "").strip()
    if not cleaned_property_id:
        raise EmailIngestValidationError("property_id cannot be blank.")

    try:
        msg = message_from_bytes(raw_bytes, policy=policy.default)
    except Exception as exc:
        raise EmailIngestValidationError("Uploaded .eml file could not be parsed as RFC-822 email.") from exc

    sender = str(msg.get("From", "")).strip()
    subject = str(msg.get("Subject", "")).strip()

    received_at = datetime.utcnow()
    raw_date = msg.get("Date")
    if raw_date is not None:
        raw_date_str = str(raw_date).strip()
        if not raw_date_str or getattr(raw_date, "defects", None):
            raise EmailIngestValidationError("Email .eml file contains an invalid Date header.")
        try:
            parsed_dt = parsedate_to_datetime(raw_date_str)
            if parsed_dt is None:
                raise ValueError("Unparseable date")
            received_at = parsed_dt.replace(tzinfo=None) if parsed_dt.tzinfo else parsed_dt
        except Exception as exc:
            raise EmailIngestValidationError("Email .eml file contains an invalid Date header.") from exc

    if not sender or "@" not in sender:
        raise EmailIngestValidationError("Email .eml file is missing a valid From sender address.")
    if not subject:
        raise EmailIngestValidationError("Email .eml file is missing a Subject header.")
    if len(subject) > 500:
        raise EmailIngestValidationError("Email Subject exceeds maximum length of 500 characters.")

    body_parts: List[str] = []
    attachment_parts = []

    if msg.is_multipart():
        for part in msg.walk():
            disposition = (part.get_content_disposition() or "").lower()
            filename = part.get_filename()
            if disposition == "attachment" or filename:
                attachment_parts.append((part, filename))
                # Enforce attachment count bound BEFORE decoding attachment payloads
                if len(attachment_parts) > att_limit:
                    raise EmailIngestValidationError(
                        f"Email exceeds maximum allowed attachment count ({att_limit})."
                    )
            elif part.get_content_type() == "text/plain":
                try:
                    body_parts.append(part.get_content())
                except Exception:
                    pass
    else:
        try:
            body_parts.append(str(msg.get_content() or ""))
        except Exception:
            pass

    if not attachment_parts:
        raise EmailIngestValidationError("Email .eml file contains no bill attachments.")

    attachments: List[EmailAttachmentInput] = []
    for part, filename in attachment_parts:
        payload_bytes = part.get_payload(decode=True) or b""
        if len(payload_bytes) > MAX_ATTACHMENT_BYTES:
            raise EmailIngestPayloadTooLargeError(
                f"Attachment '{filename or 'attachment.bin'}' exceeds the maximum size limit."
            )
        attachments.append(
            EmailAttachmentInput(
                file_name=filename or "attachment.bin",
                content_type=part.get_content_type(),
                content_base64=base64.b64encode(payload_bytes).decode("ascii"),
            )
        )

    body_text = "\n".join(body_parts).strip()
    if len(body_text) > 20000:
        body_text = body_text[:20000]

    try:
        return EmailIngestRequest(
            property_id=cleaned_property_id,
            sender=sender,
            subject=subject,
            body=body_text,
            received_at=received_at,
            attachments=attachments,
        )
    except ValidationError as exc:
        first_err = exc.errors()[0] if exc.errors() else {}
        loc = ".".join(str(p) for p in first_err.get("loc", ()))
        msg_text = first_err.get("msg", "Invalid email metadata.")
        raise EmailIngestValidationError(
            f"Invalid email field '{loc}': {msg_text}" if loc else msg_text
        ) from exc


@runtime_checkable
class EmailIngestRepositoryProtocol(Protocol):
    """Contract for email bill intake persistence and evidence retrieval."""

    def ingest_email(
        self,
        payload: EmailIngestRequest,
        *,
        authorized_property_id: Optional[str] = None,
    ) -> EmailIngestResponse: ...

    def list_records(
        self,
        property_id: Optional[str] = None,
        allowed_property_ids: Optional[Collection[str]] = None,
        status: Optional[EmailIngestStatus] = None,
    ) -> List[EmailIngestRecord]: ...

    def get_record(self, record_id: str) -> Optional[EmailIngestRecord]: ...

    def get_evidence(
        self,
        record_id: str,
        *,
        allowed_property_ids: Collection[str],
    ) -> Optional[StoredEvidenceBlob]: ...


class InMemoryEmailIngestRepository(EmailIngestRepositoryProtocol):
    """Process-local repository storing email intake records and original attachment evidence."""

    def __init__(
        self,
        evidence_store: Optional[EmailEvidenceStoreProtocol] = None,
    ) -> None:
        self._evidence_store: EmailEvidenceStoreProtocol = (
            evidence_store if evidence_store is not None else InMemoryEmailEvidenceStore()
        )
        self._records: List[EmailIngestRecord] = []
        self._records_by_id: Dict[str, EmailIngestRecord] = {}
        self._hash_index: Dict[Tuple[str, str], str] = {}

    @property
    def evidence_store(self) -> EmailEvidenceStoreProtocol:
        return self._evidence_store

    def set_evidence_store(self, store: EmailEvidenceStoreProtocol) -> None:
        self._evidence_store = store

    def ingest_email(
        self,
        payload: EmailIngestRequest,
        *,
        authorized_property_id: Optional[str] = None,
    ) -> EmailIngestResponse:
        requested_prop = payload.property_id.strip()
        if not requested_prop:
            raise EmailIngestValidationError("property_id cannot be blank.")

        if authorized_property_id is not None:
            cleaned_auth_prop = authorized_property_id.strip()
            if requested_prop != cleaned_auth_prop:
                raise EmailIngestAuthorizationError(
                    f"Intake not authorized for property '{requested_prop}'."
                )
            effective_property_id = cleaned_auth_prop
        else:
            effective_property_id = requested_prop

        sender = payload.sender.strip()
        subject = payload.subject.strip()
        body = (payload.body or "").strip()

        if "@" not in sender:
            raise EmailIngestValidationError("sender must be a valid email address containing '@'.")
        if not subject:
            raise EmailIngestValidationError("subject is required.")
        if len(subject) > 500:
            raise EmailIngestValidationError("subject exceeds maximum length of 500 characters.")
        if not payload.attachments:
            raise EmailIngestValidationError("At least one bill attachment (PDF, JPG, PNG) is required.")
        if len(payload.attachments) > MAX_ATTACHMENTS:
            raise EmailIngestValidationError(
                f"Email exceeds maximum allowed attachment count ({MAX_ATTACHMENTS})."
            )

        # Validate & decode ALL attachments upfront before writing any evidence or mutating store
        decoded_items: List[Tuple[EmailAttachmentInput, bytes, str]] = []
        for att in payload.attachments:
            file_bytes, resolved_mime = self._validate_and_decode_attachment(att)
            decoded_items.append((att, file_bytes, resolved_mime))

        response_records: List[EmailIngestRecord] = []
        staged_new_records: List[Tuple[Tuple[str, str], EmailIngestRecord]] = []
        staged_hash_to_record: Dict[Tuple[str, str], EmailIngestRecord] = {}
        saved_new_evidence_refs: List[str] = []
        ingested_count = 0
        duplicate_count = 0

        try:
            for att, file_bytes, resolved_mime in decoded_items:
                file_hash = hashlib.sha256(file_bytes).hexdigest()
                bill_type = detect_bill_type(sender, subject, body, att.file_name)
                dedup_key = (effective_property_id, file_hash)
                now = datetime.utcnow()

                existing_record: Optional[EmailIngestRecord] = None
                if dedup_key in self._hash_index:
                    existing_record = self._records_by_id.get(self._hash_index[dedup_key])
                elif dedup_key in staged_hash_to_record:
                    existing_record = staged_hash_to_record[dedup_key]

                if existing_record is not None:
                    duplicate_count += 1
                    response_records.append(
                        EmailIngestRecord(
                            id=str(uuid.uuid4()),
                            property_id=effective_property_id,
                            sender=sender,
                            subject=subject,
                            received_at=payload.received_at,
                            file_name=att.file_name.strip(),
                            content_type=resolved_mime,
                            file_size_bytes=len(file_bytes),
                            file_hash=file_hash,
                            evidence_ref=existing_record.evidence_ref,
                            detected_bill_type=bill_type,
                            status=EmailIngestStatus.DUPLICATE,
                            is_duplicate=True,
                            duplicate_of_id=existing_record.id,
                            requires_human_confirmation=True,
                            ingested_at=now,
                        )
                    )
                    continue

                record_id = str(uuid.uuid4())
                # Persist original bytes BEFORE creating/committing intake record or reserving hash
                evidence_ref = self._evidence_store.save(
                    property_id=effective_property_id,
                    record_id=record_id,
                    file_name=att.file_name.strip(),
                    content_type=resolved_mime,
                    file_hash=file_hash,
                    data=file_bytes,
                )
                saved_new_evidence_refs.append(evidence_ref)

                record = EmailIngestRecord(
                    id=record_id,
                    property_id=effective_property_id,
                    sender=sender,
                    subject=subject,
                    received_at=payload.received_at,
                    file_name=att.file_name.strip(),
                    content_type=resolved_mime,
                    file_size_bytes=len(file_bytes),
                    file_hash=file_hash,
                    evidence_ref=evidence_ref,
                    detected_bill_type=bill_type,
                    status=EmailIngestStatus.PENDING_REVIEW,
                    is_duplicate=False,
                    duplicate_of_id=None,
                    requires_human_confirmation=True,
                    ingested_at=now,
                )
                staged_new_records.append((dedup_key, record))
                staged_hash_to_record[dedup_key] = record
                response_records.append(record)
                ingested_count += 1
        except Exception as exc:
            # Atomic abort: delete any blobs saved during this failed batch; reserve zero hashes
            for ref in saved_new_evidence_refs:
                try:
                    self._evidence_store.delete(ref)
                except Exception:
                    pass
            if isinstance(exc, EmailEvidenceStorageError):
                raise
            raise EmailEvidenceStorageError(
                f"Failed to persist attachment evidence: {exc}"
            ) from exc

        # Commit staged records and hashes only after all evidence blobs succeeded
        for dedup_key, record in staged_new_records:
            self._records.append(record)
            self._records_by_id[record.id] = record
            self._hash_index[dedup_key] = record.id

        overall_status = (
            EmailIngestStatus.PENDING_REVIEW
            if ingested_count > 0
            else EmailIngestStatus.DUPLICATE
        )

        return EmailIngestResponse(
            property_id=effective_property_id,
            sender=sender,
            subject=subject,
            status=overall_status,
            ingested_count=ingested_count,
            duplicate_count=duplicate_count,
            requires_human_confirmation=True,
            records=response_records,
        )

    def list_records(
        self,
        property_id: Optional[str] = None,
        allowed_property_ids: Optional[Collection[str]] = None,
        status: Optional[EmailIngestStatus] = None,
    ) -> List[EmailIngestRecord]:
        items = list(self._records)
        cleaned_prop = property_id.strip() if property_id is not None else None
        if property_id is not None and not cleaned_prop:
            raise EmailIngestValidationError("property_id filter cannot be blank.")

        if allowed_property_ids is not None:
            allowed_set = {p.strip() for p in allowed_property_ids if p and p.strip()}
            if cleaned_prop and cleaned_prop not in allowed_set:
                raise EmailIngestAuthorizationError(
                    f"Read access denied for property '{cleaned_prop}'."
                )
            items = [r for r in items if r.property_id in allowed_set]

        if cleaned_prop:
            items = [r for r in items if r.property_id == cleaned_prop]
        if status is not None:
            items = [r for r in items if r.status == status]
        items.sort(key=lambda r: (r.ingested_at, r.received_at), reverse=True)
        return items

    def get_record(self, record_id: str) -> Optional[EmailIngestRecord]:
        return self._records_by_id.get(record_id)

    def get_evidence(
        self,
        record_id: str,
        *,
        allowed_property_ids: Collection[str],
    ) -> Optional[StoredEvidenceBlob]:
        record = self._records_by_id.get(record_id)
        if record is None:
            return None
        allowed_set = {p.strip() for p in allowed_property_ids if p and p.strip()}
        if record.property_id not in allowed_set:
            raise EmailIngestAuthorizationError(
                f"Evidence access denied for property '{record.property_id}'."
            )
        return self._evidence_store.get(record.evidence_ref)

    def clear(self) -> None:
        self._records.clear()
        self._records_by_id.clear()
        self._hash_index.clear()
        self._evidence_store.clear()

    def _validate_and_decode_attachment(
        self, att: EmailAttachmentInput
    ) -> Tuple[bytes, str]:
        filename = att.file_name.strip()
        if not filename:
            raise EmailIngestValidationError("Attachment file_name cannot be blank.")

        ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
        if ext not in ALLOWED_EXTENSIONS:
            raise EmailIngestUnsupportedMediaError(
                f"Unsupported attachment type '{filename}'. Allowed formats: PDF, JPG, PNG."
            )
        ext_mime = EXTENSION_TO_MIME[ext]

        if att.content_type:
            mime = att.content_type.split(";")[0].strip().lower()
            if mime not in ALLOWED_MIME_TYPES:
                raise EmailIngestUnsupportedMediaError(
                    f"Unsupported attachment MIME type '{mime}' for '{filename}'. Allowed: PDF, JPG, PNG."
                )
            resolved_mime = "image/jpeg" if mime == "image/jpg" else mime
            if resolved_mime != ext_mime:
                raise EmailIngestUnsupportedMediaError(
                    f"Attachment '{filename}' declared MIME type '{resolved_mime}' does not match extension '.{ext}'."
                )
        else:
            resolved_mime = ext_mime

        # Pre-decode base64 length bound before allocating decoded bytes
        if len(att.content_base64) > _max_base64_chars_for_bytes(MAX_ATTACHMENT_BYTES):
            raise EmailIngestPayloadTooLargeError(
                f"Attachment '{filename}' exceeds the maximum allowed size limit."
            )

        try:
            file_bytes = base64.b64decode(att.content_base64, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise EmailIngestValidationError(
                f"Attachment '{filename}' contains invalid base64 content."
            ) from exc

        if not file_bytes:
            raise EmailIngestValidationError(f"Attachment '{filename}' is empty.")
        if len(file_bytes) > MAX_ATTACHMENT_BYTES:
            raise EmailIngestPayloadTooLargeError(
                f"Attachment '{filename}' exceeds the maximum allowed size limit."
            )

        # Verify actual media signature (magic bytes) matches declared MIME & extension
        sniffed_mime = sniff_media_type(file_bytes)
        if sniffed_mime is None or sniffed_mime != resolved_mime:
            raise EmailIngestUnsupportedMediaError(
                f"Attachment '{filename}' actual media format ({sniffed_mime or 'unknown'}) "
                f"does not match declared type '{resolved_mime}'."
            )

        return file_bytes, resolved_mime


email_ingest_store = InMemoryEmailIngestRepository()
