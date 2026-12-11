"""HTTP API for consent records."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Header, HTTPException

from .repository import ConsentRepository, ConsentStoreError, get_consent_repository
from .schemas import ConsentRecord, ConsentRecordCreate

router = APIRouter(prefix="/consent", tags=["consent"])


def get_actor(
    x_role: str = Header(default=""),
    x_hotel_id: str = Header(default=""),
) -> dict[str, str]:
    # Temporary until real auth exists (Q3).
    return {"role": x_role, "hotel_id": x_hotel_id}


@router.get("/records")
def list_records(
    actor: dict[str, str] = Depends(get_actor),
    repository: ConsentRepository = Depends(get_consent_repository),
) -> list[ConsentRecord]:
    """Consent records, newest first."""
    role = actor["role"]
    if role == "Admin":
        hotel_id = None
    elif role == "Owner":
        if not actor["hotel_id"]:
            raise HTTPException(status_code=403, detail="Not allowed")
        hotel_id = actor["hotel_id"]
    else:
        raise HTTPException(status_code=403, detail="Not allowed")
    try:
        return repository.list(hotel_id=hotel_id)
    except ConsentStoreError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post("/records", status_code=201)
def create_record(
    data: ConsentRecordCreate,
    actor: dict[str, str] = Depends(get_actor),
    repository: ConsentRepository = Depends(get_consent_repository),
) -> ConsentRecord:
    """Append a consent record."""
    role = actor["role"]
    if role not in {"Admin", "Owner"}:
        raise HTTPException(status_code=403, detail="Not allowed")
    if role == "Owner" and not actor["hotel_id"]:
        raise HTTPException(status_code=403, detail="Not allowed")
    try:
        return repository.append(
            data,
            hotel_id=actor["hotel_id"],
            recorded_by=actor["hotel_id"],
        )
    except ConsentStoreError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
