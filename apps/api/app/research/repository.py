"""JSON-file storage for research access requests."""

from __future__ import annotations

import json
import os
import tempfile
import threading
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import Protocol
from uuid import uuid4

from .schemas import (
    ResearchRequest,
    ResearchRequestCreate,
    ResearchRequestUpdate,
    SharedResearchRequest,
)

DEFAULT_REQUESTS_FILE = Path(__file__).resolve().parent / "store" / "requests.json"


class RequestStoreError(Exception):
    """The requests file could not be read or parsed."""


class RequestNotFoundError(Exception):
    """The request was not found for the caller."""


class RequestConflictError(Exception):
    """The request cannot be changed in its current state."""


class StoredResearchRequest(ResearchRequest):
    ownerId: str


# placeholder until the Verifier approval exists.
SEEDED_REQUESTS: list[StoredResearchRequest] = [
    StoredResearchRequest(
        id="rr-1",
        fullName="Sample Researcher",
        email="coastal-research@example.org",
        institution="University of Colombo",
        projectTitle="Sample project",
        purpose="Sample purpose for seeded shared research.",
        datasetIds=["district-aggregates"],
        shareOnHome=True,
        publicTitle="Coastal tourism emissions baseline",
        publicDescription=(
            "This study estimates emissions intensity for hotels along the southern coastal belt. "
            "It uses district-level aggregates to compare properties without identifying any individual business.\n\n"
            "Results show how guest-night intensity varies between coastal districts and where further efficiency work could have the largest effect."
        ),
        sharingAgreedAt="2026-11-18T00:00:00.000Z",
        approvedAt="2026-11-18T00:00:00.000Z",
        status="Approved",
        createdAt="2026-11-18T00:00:00.000Z",
        ownerId="seeded-researcher",
    ),
    StoredResearchRequest(
        id="rr-2",
        fullName="Sample Researcher",
        email="hillcountry-research@example.org",
        institution="Sabaragamuwa University",
        projectTitle="Sample project",
        purpose="Sample purpose for seeded shared research.",
        datasetIds=["seasonality-series"],
        shareOnHome=True,
        publicTitle="Seasonal guest-night intensity in the hill country",
        publicDescription=(
            "Peak and off-peak months are compared using the seasonality series for all available reporting years. "
            "The analysis focuses on changes in guest-night intensity rather than total emissions.\n\n"
            "The note highlights which months place the greatest pressure on energy and water use, and how that pattern has shifted over time."
        ),
        sharingAgreedAt="2026-10-02T00:00:00.000Z",
        approvedAt="2026-10-02T00:00:00.000Z",
        status="Approved",
        createdAt="2026-10-02T00:00:00.000Z",
        ownerId="seeded-researcher",
    ),
    StoredResearchRequest(
        id="rr-3",
        fullName="Sample Researcher",
        email="category-research@example.org",
        institution="Sri Lanka Institute of Tourism and Hotel Management",
        projectTitle="Sample project",
        purpose="Sample purpose for seeded shared research.",
        datasetIds=["category-statistics"],
        shareOnHome=True,
        publicTitle="Category-level energy use in boutique hotels",
        publicDescription=(
            "This review looks at how emissions intensity differs between SLTDA accommodation categories. "
            "It draws on category statistics to compare the typical range within each group.\n\n"
            "Boutique and small hotels are examined separately from larger resorts so that category-level differences are not hidden by national averages."
        ),
        sharingAgreedAt="2026-09-14T00:00:00.000Z",
        approvedAt="2026-09-14T00:00:00.000Z",
        status="Approved",
        createdAt="2026-09-14T00:00:00.000Z",
        ownerId="seeded-researcher",
    ),
    StoredResearchRequest(
        id="rr-4",
        fullName="Sample Researcher",
        email="planning-research@example.org",
        institution="Ministry of Tourism Development",
        projectTitle="Sample project",
        purpose="Sample purpose for seeded shared research.",
        datasetIds=["district-aggregates"],
        shareOnHome=True,
        publicTitle="District emissions trends for regional planning",
        publicDescription=(
            "A regional planning note that uses district totals and guest-night figures to describe current emissions trends. "
            "It is intended to support planning discussions rather than to rank individual properties.\n\n"
            "The note also flags districts where the data suggests further investigation would be useful."
        ),
        sharingAgreedAt="2026-08-21T00:00:00.000Z",
        approvedAt="2026-08-21T00:00:00.000Z",
        status="Approved",
        createdAt="2026-08-21T00:00:00.000Z",
        ownerId="seeded-researcher",
    ),
]


class ResearchRequestRepository(Protocol):
    def list_for_owner(self, owner_id: str) -> list[ResearchRequest]:
        ...

    def list_shared(self) -> list[SharedResearchRequest]:
        ...

    def create(self, data: ResearchRequestCreate, owner_id: str) -> ResearchRequest:
        ...

    def update(
        self, id: str, owner_id: str, data: ResearchRequestUpdate
    ) -> ResearchRequest:
        ...

    def cancel(self, id: str, owner_id: str) -> ResearchRequest:
        ...


class JsonFileResearchRequestRepository:
    """Stores requests in a JSON file with locked, atomic writes."""

    def __init__(self, path: Path = DEFAULT_REQUESTS_FILE) -> None:
        self._path = path
        self._lock = threading.Lock()

    def _read(self) -> list[StoredResearchRequest]:
        if not self._path.exists():
            return []
        try:
            payload = json.loads(self._path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            raise RequestStoreError(
                f"Request file at {self._path} contains invalid JSON. "
                "Fix or remove it; it was not overwritten."
            ) from exc
        if not isinstance(payload, list):
            raise RequestStoreError(
                f"Request file at {self._path} must contain a JSON list."
            )
        return [StoredResearchRequest.model_validate(item) for item in payload]

    def _write(self, requests: list[StoredResearchRequest]) -> None:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        payload = [request.model_dump() for request in requests]
        fd, temp_path = tempfile.mkstemp(
            dir=self._path.parent, prefix=f"{self._path.name}.", suffix=".tmp"
        )
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                json.dump(payload, handle, indent=2)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(temp_path, self._path)
        except Exception:
            if os.path.exists(temp_path):
                os.remove(temp_path)
            raise

    def list_for_owner(self, owner_id: str) -> list[ResearchRequest]:
        with self._lock:
            requests = [
                request for request in self._read() if request.ownerId == owner_id
            ]
        requests.sort(key=lambda request: request.createdAt, reverse=True)
        return [ResearchRequest(**request.model_dump(exclude={"ownerId"})) for request in requests]

    def list_shared(self) -> list[SharedResearchRequest]:
        with self._lock:
            stored = self._read()
        requests = [
            request
            for request in [*SEEDED_REQUESTS, *stored]
            if request.status == "Approved"
            and request.shareOnHome is True
            and request.publicTitle
            and request.publicDescription
            and request.approvedAt
        ]
        requests.sort(key=lambda request: request.approvedAt or "", reverse=True)
        return [
            SharedResearchRequest(
                id=request.id,
                institution=request.institution,
                publicTitle=request.publicTitle or "",
                publicDescription=request.publicDescription or "",
                datasetIds=request.datasetIds,
                approvedAt=request.approvedAt or "",
                email=request.email,
            )
            for request in requests
        ]

    def create(self, data: ResearchRequestCreate, owner_id: str) -> ResearchRequest:
        with self._lock:
            requests = self._read()
            now = datetime.now(timezone.utc).isoformat()
            request = StoredResearchRequest(
                **data.model_dump(),
                id=str(uuid4()),
                status="Pending",
                createdAt=now,
                sharingAgreedAt=now if data.shareOnHome else None,
                approvedAt=None,
                ownerId=owner_id,
            )
            if not data.shareOnHome:
                request = request.model_copy(
                    update={"publicTitle": None, "publicDescription": None}
                )
            requests.append(request)
            self._write(requests)
            return ResearchRequest(**request.model_dump(exclude={"ownerId"}))

    def update(
        self, id: str, owner_id: str, data: ResearchRequestUpdate
    ) -> ResearchRequest:
        with self._lock:
            requests = self._read()
            for index, request in enumerate(requests):
                if request.id != id:
                    continue
                if request.ownerId != owner_id:
                    raise RequestNotFoundError(id)
                if request.status != "Pending":
                    raise RequestConflictError("Only pending requests can be edited")

                changes = data.model_dump(exclude_unset=True, exclude_none=True)
                if request.shareOnHome is True:
                    allowed = {
                        key: value
                        for key, value in changes.items()
                        if key in {
                            "fullName",
                            "email",
                            "institution",
                            "projectTitle",
                            "purpose",
                            "datasetIds",
                            "publicTitle",
                            "publicDescription",
                        }
                    }
                else:
                    allowed = {
                        key: value
                        for key, value in changes.items()
                        if key in {
                            "fullName",
                            "email",
                            "institution",
                            "projectTitle",
                            "purpose",
                            "datasetIds",
                        }
                    }

                updated = request.model_copy(update=allowed)
                requests[index] = updated
                self._write(requests)
                return ResearchRequest(**updated.model_dump(exclude={"ownerId"}))
            raise RequestNotFoundError(id)

    def cancel(self, id: str, owner_id: str) -> ResearchRequest:
        with self._lock:
            requests = self._read()
            for index, request in enumerate(requests):
                if request.id != id:
                    continue
                if request.ownerId != owner_id:
                    raise RequestNotFoundError(id)
                if request.status != "Pending":
                    raise RequestConflictError("Only pending requests can be cancelled")
                updated = request.model_copy(update={"status": "Cancelled"})
                requests[index] = updated
                self._write(requests)
                return ResearchRequest(**updated.model_dump(exclude={"ownerId"}))
            raise RequestNotFoundError(id)


@lru_cache(maxsize=1)
def get_request_repository() -> ResearchRequestRepository:
    path = Path(os.environ.get("ARROW_REQUESTS_FILE", DEFAULT_REQUESTS_FILE))
    return JsonFileResearchRequestRepository(path)
