"""Segregated repository and guard abstractions for the HITL workflow.

Consumers depend on the smallest interface they need (Interface Segregation):
read-only endpoints take ``DraftReaderProtocol``, the extraction endpoint takes
``DraftWriterProtocol``, and ``ConfirmationGuard`` needs both
(``ReviewRepositoryProtocol``).  Swapping the in-memory store for a PostgreSQL
repository only requires implementing these protocols (Dependency Inversion).
"""

from __future__ import annotations

from typing import List, Optional, Protocol, runtime_checkable

from app.schemas.ocr import (
    DraftExtractionResult,
    ExtractionStatus,
    HumanConfirmationRequest,
    HumanConfirmationResponse,
)


@runtime_checkable
class DraftReaderProtocol(Protocol):
    """Read access to OCR drafts awaiting (or past) human review."""

    def get_draft(self, document_id: str) -> Optional[DraftExtractionResult]:
        ...

    def list_drafts(
        self,
        status: Optional[ExtractionStatus] = None,
        limit: int = 50,
    ) -> List[DraftExtractionResult]:
        ...


@runtime_checkable
class DraftWriterProtocol(Protocol):
    """Write access to OCR drafts."""

    def save_draft(self, draft: DraftExtractionResult) -> DraftExtractionResult:
        ...

    def update_draft(self, draft: DraftExtractionResult) -> DraftExtractionResult:
        ...

    def delete_draft(self, document_id: str) -> bool:
        ...


@runtime_checkable
class ReviewRepositoryProtocol(DraftReaderProtocol, DraftWriterProtocol, Protocol):
    """Full draft repository: read + write."""


@runtime_checkable
class ConfirmationGuardProtocol(Protocol):
    """Enforces the human-in-the-loop gate before a draft becomes verified data."""

    def confirm_draft(
        self,
        request: HumanConfirmationRequest,
    ) -> HumanConfirmationResponse:
        ...
