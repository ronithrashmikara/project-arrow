"""HTTP API for research access requests."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Header, HTTPException

from .repository import (
    RequestConflictError,
    RequestNotFoundError,
    RequestStoreError,
    ResearchRequestRepository,
    get_request_repository,
)
from .schemas import (
    ResearchRequest,
    ResearchRequestCreate,
    ResearchRequestUpdate,
    SharedResearchRequest,
)

router = APIRouter(prefix="/research", tags=["research"])


def get_owner_id(x_researcher_id: str | None = Header(default=None)) -> str:
    # Temporary until the role check from Q3 exists.
    return x_researcher_id or "demo-researcher"


@router.post("/requests", status_code=201)
def create_request(
    data: ResearchRequestCreate,
    owner_id: str = Depends(get_owner_id),
    repository: ResearchRequestRepository = Depends(get_request_repository),
) -> ResearchRequest:
    """Create a research access request."""
    try:
        return repository.create(data, owner_id)
    except RequestStoreError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/requests")
def list_requests(
    owner_id: str = Depends(get_owner_id),
    repository: ResearchRequestRepository = Depends(get_request_repository),
) -> list[ResearchRequest]:
    """The caller's research access requests, newest first."""
    try:
        return repository.list_for_owner(owner_id)
    except RequestStoreError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.put("/requests/{request_id}")
def update_request(
    request_id: str,
    data: ResearchRequestUpdate,
    owner_id: str = Depends(get_owner_id),
    repository: ResearchRequestRepository = Depends(get_request_repository),
) -> ResearchRequest:
    """Update a pending research access request."""
    try:
        return repository.update(request_id, owner_id, data)
    except RequestNotFoundError as exc:
        raise HTTPException(
            status_code=404, detail=f"Request '{request_id}' not found."
        ) from exc
    except RequestConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except RequestStoreError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post("/requests/{request_id}/cancel")
def cancel_request(
    request_id: str,
    owner_id: str = Depends(get_owner_id),
    repository: ResearchRequestRepository = Depends(get_request_repository),
) -> ResearchRequest:
    """Cancel a pending research access request."""
    try:
        return repository.cancel(request_id, owner_id)
    except RequestNotFoundError as exc:
        raise HTTPException(
            status_code=404, detail=f"Request '{request_id}' not found."
        ) from exc
    except RequestConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except RequestStoreError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/shared")
def list_shared_requests(
    repository: ResearchRequestRepository = Depends(get_request_repository),
) -> list[SharedResearchRequest]:
    """Approved research requests shared publicly, newest approval first."""
    try:
        return repository.list_shared()
    except RequestStoreError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
