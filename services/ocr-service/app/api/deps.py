"""FastAPI dependency providers (composition root for the API layer).

Route handlers depend on the abstractions declared in ``app.hitl.interfaces`` and
``app.engines.base_engine`` and receive implementations through ``Depends(...)``;
they never construct or import concrete classes themselves (Dependency Inversion).

Every provider returns a **process-wide singleton**:

* ``ReviewRepository`` is in-memory, so ``/extract`` and ``/confirm`` must share
  one instance or a confirmation would 404 on a draft that was just created.
* ``DualEngineRouter`` owns the PaddleOCR / TrOCR models; a second instance would
  reload them.

The providers hand back the module-level singletons that already exist
(``review_store``, ``ocr_router``, ``confirmation_guard``) rather than building
new ones, so any code that still imports those names sees the same objects.
``lru_cache`` makes the "one instance" guarantee explicit and gives tests a
single place to reset it (``get_review_repository.cache_clear()``) or to swap in
fakes via ``app.dependency_overrides``.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Annotated

from fastapi import Depends

from app.engines.base_engine import DocumentRouterProtocol
from app.engines.router import ocr_router
from app.hitl.confirmation_guard import confirmation_guard
from app.hitl.interfaces import (
    ConfirmationGuardProtocol,
    DraftReaderProtocol,
    DraftWriterProtocol,
    ReviewRepositoryProtocol,
)
from app.hitl.review_service import review_store


@lru_cache(maxsize=1)
def get_review_repository() -> ReviewRepositoryProtocol:
    """Shared draft repository (read + write)."""
    return review_store


@lru_cache(maxsize=1)
def get_ocr_router() -> DocumentRouterProtocol:
    """Shared dual-engine OCR router (models load lazily, once)."""
    return ocr_router


@lru_cache(maxsize=1)
def get_confirmation_guard() -> ConfirmationGuardProtocol:
    """Shared HITL confirmation guard, bound to the shared repository."""
    return confirmation_guard


# Annotated aliases keep route signatures short and typed to the abstraction.
# Read-only and write-only endpoints get the narrowest interface they need.
ReviewRepositoryDep = Annotated[ReviewRepositoryProtocol, Depends(get_review_repository)]
DraftReaderDep = Annotated[DraftReaderProtocol, Depends(get_review_repository)]
DraftWriterDep = Annotated[DraftWriterProtocol, Depends(get_review_repository)]
OCRRouterDep = Annotated[DocumentRouterProtocol, Depends(get_ocr_router)]
ConfirmationGuardDep = Annotated[ConfirmationGuardProtocol, Depends(get_confirmation_guard)]
