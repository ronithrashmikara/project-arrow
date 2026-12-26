"""Abstractions for OCR engines and the engine router.

``BaseOCREngine`` is the *lifecycle* contract shared by every engine (name and
lazy-load state).  It deliberately does **not** declare ``recognize_crop``:
PaddleOCR returns ``(text, confidence)`` while TrOCR also returns per-character
confidences, so a shared signature would either break ``DualEngineRouter`` or
weaken one engine's contract (Liskov / Interface Segregation).  Capabilities
with differing shapes stay on the concrete engines.

``DocumentRouterProtocol`` is the narrow interface API handlers depend on, so
they never reference the concrete ``DualEngineRouter`` (Dependency Inversion).
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Dict, List, Optional, Protocol, runtime_checkable

import numpy as np

from app.schemas.ocr import ExtractedField


class OCREngineUnavailableError(RuntimeError):
    """Raised when required ML OCR dependencies/models are unavailable at runtime."""

    def __init__(
        self,
        message: str,
        missing_dependencies: Optional[List[str]] = None,
    ) -> None:
        super().__init__(message)
        self.missing_dependencies: List[str] = list(missing_dependencies or [])


class BaseOCREngine(ABC):
    """Lifecycle contract common to all OCR engine wrappers."""

    @property
    @abstractmethod
    def engine_name(self) -> str:
        """Stable identifier, matching the ``engine`` value stamped on OCR output."""

    @property
    @abstractmethod
    def is_loaded(self) -> bool:
        """True once the underlying model has been lazily initialised."""


@runtime_checkable
class DocumentRouterProtocol(Protocol):
    """Anything that can turn a document image into reviewable OCR fields."""

    def route_document(
        self,
        image: np.ndarray,
        field_labels: Optional[Dict[int, str]] = None,
    ) -> List[ExtractedField]:
        ...
