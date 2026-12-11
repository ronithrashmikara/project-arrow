"""JSON-file storage for saved pathway scenarios."""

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

from .scenario_schemas import Scenario, ScenarioCreate, ScenarioUpdate

DEFAULT_SCENARIOS_FILE = Path(__file__).resolve().parent / "store" / "scenarios.json"


class ScenarioStoreError(Exception):
    """The scenarios file could not be read or parsed."""


class ScenarioRepository(Protocol):
    def list(self) -> list[Scenario]:
        ...

    def create(self, data: ScenarioCreate) -> Scenario:
        ...

    def update(self, id: str, data: ScenarioUpdate) -> Scenario | None:
        ...

    def remove(self, id: str) -> bool:
        ...


class JsonFileScenarioRepository:
    """Stores scenarios in a JSON file with locked, atomic writes."""

    def __init__(self, path: Path = DEFAULT_SCENARIOS_FILE) -> None:
        self._path = path
        self._lock = threading.Lock()

    def _read(self) -> list[Scenario]:
        if not self._path.exists():
            return []
        try:
            payload = json.loads(self._path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            raise ScenarioStoreError(
                f"Scenario file at {self._path} contains invalid JSON. "
                "Fix or remove it; it was not overwritten."
            ) from exc
        if not isinstance(payload, list):
            raise ScenarioStoreError(
                f"Scenario file at {self._path} must contain a JSON list."
            )
        return [Scenario.model_validate(item) for item in payload]

    def _write(self, scenarios: list[Scenario]) -> None:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        payload = [scenario.model_dump() for scenario in scenarios]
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

    def list(self) -> list[Scenario]:
        with self._lock:
            return sorted(self._read(), key=lambda scenario: scenario.createdAt)

    def create(self, data: ScenarioCreate) -> Scenario:
        with self._lock:
            scenarios = self._read()
            scenario = Scenario(
                id=str(uuid4()),
                name=data.name,
                year=data.year,
                scope1=data.scope1,
                scope2=data.scope2,
                scope3=data.scope3,
                createdAt=datetime.now(timezone.utc).isoformat(),
            )
            scenarios.append(scenario)
            self._write(scenarios)
            return scenario

    def update(self, id: str, data: ScenarioUpdate) -> Scenario | None:
        with self._lock:
            scenarios = self._read()
            for index, scenario in enumerate(scenarios):
                if scenario.id != id:
                    continue
                changes = data.model_dump(exclude_unset=True, exclude_none=True)
                updated = scenario.model_copy(update=changes)
                scenarios[index] = updated
                self._write(scenarios)
                return updated
            return None

    def remove(self, id: str) -> bool:
        with self._lock:
            scenarios = self._read()
            remaining = [scenario for scenario in scenarios if scenario.id != id]
            if len(remaining) == len(scenarios):
                return False
            self._write(remaining)
            return True


@lru_cache(maxsize=1)
def get_scenario_repository() -> ScenarioRepository:
    path = Path(os.environ.get("ARROW_SCENARIOS_FILE", DEFAULT_SCENARIOS_FILE))
    return JsonFileScenarioRepository(path)
