"""JSON-file storage for consent records."""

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

from .schemas import ConsentRecord, ConsentRecordCreate

DEFAULT_CONSENT_FILE = Path(__file__).resolve().parent / "store" / "consent.json"


class ConsentStoreError(Exception):
    """The consent file could not be read or parsed."""


class StoredConsentRecord(ConsentRecord):
    hotelId: str


class ConsentRepository(Protocol):
    def list(self, hotel_id: str | None = None) -> list[ConsentRecord]:
        ...

    def append(
        self, data: ConsentRecordCreate, hotel_id: str, recorded_by: str
    ) -> ConsentRecord:
        ...


class FileConsentRepository:
    """Stores consent records in a JSON file with locked, atomic writes."""

    def __init__(self, path: Path = DEFAULT_CONSENT_FILE) -> None:
        self._path = path
        self._lock = threading.Lock()

    def _read(self) -> list[StoredConsentRecord]:
        if not self._path.exists():
            return []
        try:
            payload = json.loads(self._path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            raise ConsentStoreError(
                f"Consent file at {self._path} contains invalid JSON. "
                "Fix or remove it; it was not overwritten."
            ) from exc
        if not isinstance(payload, list):
            raise ConsentStoreError(
                f"Consent file at {self._path} must contain a JSON list."
            )
        return [StoredConsentRecord.model_validate(item) for item in payload]

    def _write(self, records: list[StoredConsentRecord]) -> None:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        payload = [record.model_dump() for record in records]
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

    def list(self, hotel_id: str | None = None) -> list[ConsentRecord]:
        with self._lock:
            records = self._read()
        if hotel_id is not None:
            records = [record for record in records if record.hotelId == hotel_id]
        records.sort(key=lambda record: record.recordedAt, reverse=True)
        return [ConsentRecord(**record.model_dump(exclude={"hotelId"})) for record in records]

    def append(
        self, data: ConsentRecordCreate, hotel_id: str, recorded_by: str
    ) -> ConsentRecord:
        with self._lock:
            records = self._read()
            record = StoredConsentRecord(
                id=str(uuid4()),
                purpose=data.purpose,
                action=data.action,
                recordedAt=datetime.now(timezone.utc).isoformat(),
                recordedBy=recorded_by,
                hotelId=hotel_id,
            )
            records.append(record)
            self._write(records)
        return ConsentRecord(**record.model_dump(exclude={"hotelId"}))


@lru_cache(maxsize=1)
def get_consent_repository() -> ConsentRepository:
    path = Path(os.environ.get("ARROW_CONSENT_FILE", DEFAULT_CONSENT_FILE))
    return FileConsentRepository(path)
