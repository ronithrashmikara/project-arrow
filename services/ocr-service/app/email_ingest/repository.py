"""In-memory repository and parser for Email Bill Ingestion.

Structured behind EmailIngestRepositoryProtocol so it can be replaced with a
PostgreSQL / Supabase implementation without changing route handlers.
Enforces mandatory HITL review (all accepted attachments enter `pending_review`).
"""

from __future__ import annotations

import base64
import binascii
from datetime import datetime
from email import message_from_bytes, policy
from email.utils import parsedate_to_datetime
import hashlib
from typing import Dict, List, Optional, Protocol, Tuple, runtime_checkable
import uuid

from app.schemas.email_ingest import (
    DetectedBillType,
    EmailAttachmentInput,
    EmailIngestRecord,
    EmailIngestRequest,
    EmailIngestResponse,
    EmailIngestStatus,
)


class EmailIngestValidationError(ValueError):
    """Raised when an incoming email payload or attachment fails validation."""


ALLOWED_EXTENSIONS = {"pdf", "jpg", "jpeg", "png"}
EXTENSION_TO_MIME: Dict[str, str] = {
    "pdf": "application/pdf",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "png": "image/png",
}
ALLOWED_MIME_TYPES = {"application/pdf", "image/jpeg", "image/jpg", "image/png"}
MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024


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


def parse_eml_bytes(raw_bytes: bytes, property_id: str) -> EmailIngestRequest:
    """Parse a raw RFC-822 `.eml` email file into an EmailIngestRequest."""
    if not raw_bytes:
        raise EmailIngestValidationError("Uploaded .eml file is empty.")

    msg = message_from_bytes(raw_bytes, policy=policy.default)
    sender = str(msg.get("From", "")).strip()
    subject = str(msg.get("Subject", "")).strip()

    received_at = datetime.utcnow()
    raw_date = msg.get("Date")
    if raw_date:
        try:
            parsed_dt = parsedate_to_datetime(str(raw_date))
            received_at = parsed_dt.replace(tzinfo=None) if parsed_dt.tzinfo else parsed_dt
        except Exception:
            pass

    body_parts: List[str] = []
    attachments: List[EmailAttachmentInput] = []

    if msg.is_multipart():
        for part in msg.walk():
            disposition = (part.get_content_disposition() or "").lower()
            filename = part.get_filename()
            if disposition == "attachment" or filename:
                payload_bytes = part.get_payload(decode=True) or b""
                attachments.append(
                    EmailAttachmentInput(
                        file_name=filename or "attachment.bin",
                        content_type=part.get_content_type(),
                        content_base64=base64.b64encode(payload_bytes).decode("ascii"),
                    )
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

    if not sender or "@" not in sender:
        raise EmailIngestValidationError("Email .eml file is missing a valid From sender address.")
    if not subject:
        raise EmailIngestValidationError("Email .eml file is missing a Subject header.")
    if not attachments:
        raise EmailIngestValidationError("Email .eml file contains no bill attachments.")

    return EmailIngestRequest(
        property_id=property_id,
        sender=sender,
        subject=subject,
        body="\n".join(body_parts).strip(),
        received_at=received_at,
        attachments=attachments,
    )


@runtime_checkable
class EmailIngestRepositoryProtocol(Protocol):
    """Contract for email bill intake persistence."""

    def ingest_email(self, payload: EmailIngestRequest) -> EmailIngestResponse: ...

    def list_records(
        self,
        property_id: Optional[str] = None,
        status: Optional[EmailIngestStatus] = None,
    ) -> List[EmailIngestRecord]: ...


class InMemoryEmailIngestRepository(EmailIngestRepositoryProtocol):
    """Process-local repository storing email bill intake records pending HITL review."""

    def __init__(self) -> None:
        self._records: List[EmailIngestRecord] = []
        self._hash_index: Dict[Tuple[str, str], str] = {}

    def ingest_email(self, payload: EmailIngestRequest) -> EmailIngestResponse:
        sender = payload.sender.strip()
        subject = payload.subject.strip()
        body = (payload.body or "").strip()

        if "@" not in sender:
            raise EmailIngestValidationError("sender must be a valid email address containing '@'.")
        if not subject:
            raise EmailIngestValidationError("subject is required.")
        if not payload.attachments:
            raise EmailIngestValidationError("At least one bill attachment (PDF, JPG, PNG) is required.")

        # Validate all attachments upfront before mutating store
        decoded_items: List[Tuple[EmailAttachmentInput, bytes, str]] = []
        for att in payload.attachments:
            file_bytes, resolved_mime = self._validate_and_decode_attachment(att)
            decoded_items.append((att, file_bytes, resolved_mime))

        response_records: List[EmailIngestRecord] = []
        ingested_count = 0
        duplicate_count = 0

        for att, file_bytes, resolved_mime in decoded_items:
            file_hash = hashlib.sha256(file_bytes).hexdigest()
            bill_type = detect_bill_type(sender, subject, body, att.file_name)
            dedup_key = (payload.property_id, file_hash)
            now = datetime.utcnow()

            if dedup_key in self._hash_index:
                existing_id = self._hash_index[dedup_key]
                duplicate_count += 1
                response_records.append(
                    EmailIngestRecord(
                        id=str(uuid.uuid4()),
                        property_id=payload.property_id,
                        sender=sender,
                        subject=subject,
                        received_at=payload.received_at,
                        file_name=att.file_name.strip(),
                        content_type=resolved_mime,
                        file_size_bytes=len(file_bytes),
                        file_hash=file_hash,
                        detected_bill_type=bill_type,
                        status=EmailIngestStatus.DUPLICATE,
                        is_duplicate=True,
                        duplicate_of_id=existing_id,
                        requires_human_confirmation=True,
                        ingested_at=now,
                    )
                )
                continue

            record_id = str(uuid.uuid4())
            record = EmailIngestRecord(
                id=record_id,
                property_id=payload.property_id,
                sender=sender,
                subject=subject,
                received_at=payload.received_at,
                file_name=att.file_name.strip(),
                content_type=resolved_mime,
                file_size_bytes=len(file_bytes),
                file_hash=file_hash,
                detected_bill_type=bill_type,
                status=EmailIngestStatus.PENDING_REVIEW,
                is_duplicate=False,
                duplicate_of_id=None,
                requires_human_confirmation=True,
                ingested_at=now,
            )
            self._records.append(record)
            self._hash_index[dedup_key] = record_id
            response_records.append(record)
            ingested_count += 1

        overall_status = (
            EmailIngestStatus.PENDING_REVIEW
            if ingested_count > 0
            else EmailIngestStatus.DUPLICATE
        )

        return EmailIngestResponse(
            property_id=payload.property_id,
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
        status: Optional[EmailIngestStatus] = None,
    ) -> List[EmailIngestRecord]:
        items = list(self._records)
        if property_id:
            items = [r for r in items if r.property_id == property_id]
        if status is not None:
            items = [r for r in items if r.status == status]
        items.sort(key=lambda r: (r.ingested_at, r.received_at), reverse=True)
        return items

    def clear(self) -> None:
        self._records.clear()
        self._hash_index.clear()

    def _validate_and_decode_attachment(
        self, att: EmailAttachmentInput
    ) -> Tuple[bytes, str]:
        filename = att.file_name.strip()
        ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
        if ext not in ALLOWED_EXTENSIONS:
            raise EmailIngestValidationError(
                f"Unsupported attachment type '{filename}'. Allowed formats: PDF, JPG, PNG."
            )

        if att.content_type:
            mime = att.content_type.split(";")[0].strip().lower()
            if mime not in ALLOWED_MIME_TYPES:
                raise EmailIngestValidationError(
                    f"Unsupported attachment MIME type '{mime}' for '{filename}'. Allowed: PDF, JPG, PNG."
                )
            resolved_mime = "image/jpeg" if mime == "image/jpg" else mime
        else:
            resolved_mime = EXTENSION_TO_MIME[ext]

        try:
            file_bytes = base64.b64decode(att.content_base64, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise EmailIngestValidationError(
                f"Attachment '{filename}' contains invalid base64 content."
            ) from exc

        if not file_bytes:
            raise EmailIngestValidationError(f"Attachment '{filename}' is empty.")
        if len(file_bytes) > MAX_ATTACHMENT_BYTES:
            raise EmailIngestValidationError(
                f"Attachment '{filename}' exceeds the 15 MB size limit."
            )

        return file_bytes, resolved_mime


email_ingest_store = InMemoryEmailIngestRepository()
