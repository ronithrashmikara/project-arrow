"""Pluggable attachment evidence storage for Email Bill Ingestion.

Structured behind `EmailEvidenceStoreProtocol` so deployments can back evidence
persistence with object storage (S3 / Supabase Storage / GCS) while keeping
in-memory storage for local testing and atomic failure simulation.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, Optional, Protocol, runtime_checkable


class EmailEvidenceStorageError(RuntimeError):
    """Raised when persisting or retrieving original attachment evidence fails."""


@dataclass(frozen=True)
class StoredEvidenceBlob:
    """Persisted original attachment bytes and integrity metadata."""

    evidence_ref: str
    property_id: str
    record_id: str
    file_name: str
    content_type: str
    file_hash: str
    data: bytes


@runtime_checkable
class EmailEvidenceStoreProtocol(Protocol):
    """Contract for persisting and retrieving original email bill attachment bytes."""

    def save(
        self,
        *,
        property_id: str,
        record_id: str,
        file_name: str,
        content_type: str,
        file_hash: str,
        data: bytes,
    ) -> str: ...

    def get(self, evidence_ref: str) -> Optional[StoredEvidenceBlob]: ...

    def delete(self, evidence_ref: str) -> None: ...

    def clear(self) -> None: ...


class InMemoryEmailEvidenceStore(EmailEvidenceStoreProtocol):
    """Process-local evidence blob store for development and automated tests."""

    def __init__(self) -> None:
        self._blobs: Dict[str, StoredEvidenceBlob] = {}

    def save(
        self,
        *,
        property_id: str,
        record_id: str,
        file_name: str,
        content_type: str,
        file_hash: str,
        data: bytes,
    ) -> str:
        evidence_ref = f"evidence://{property_id}/{record_id}/{file_hash[:16]}"
        self._blobs[evidence_ref] = StoredEvidenceBlob(
            evidence_ref=evidence_ref,
            property_id=property_id,
            record_id=record_id,
            file_name=file_name,
            content_type=content_type,
            file_hash=file_hash,
            data=bytes(data),
        )
        return evidence_ref

    def get(self, evidence_ref: str) -> Optional[StoredEvidenceBlob]:
        return self._blobs.get(evidence_ref)

    def delete(self, evidence_ref: str) -> None:
        self._blobs.pop(evidence_ref, None)

    def clear(self) -> None:
        self._blobs.clear()
