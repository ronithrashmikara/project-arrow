"""Tests for the saved-scenario CRUD API."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.policy.scenario_repository import JsonFileScenarioRepository, get_scenario_repository
from app.policy.scenario_schemas import ScenarioCreate

VALID_PAYLOAD = {
    "name": "Baseline",
    "year": "2025/26",
    "scope1": 10,
    "scope2": 20,
    "scope3": 30,
}


@pytest.fixture
def scenarios_path(tmp_path: Path) -> Path:
    return tmp_path / "scenarios.json"


@pytest.fixture
def repository(scenarios_path: Path) -> JsonFileScenarioRepository:
    return JsonFileScenarioRepository(scenarios_path)


@pytest.fixture
def client(repository: JsonFileScenarioRepository) -> Iterator[TestClient]:
    app.dependency_overrides[get_scenario_repository] = lambda: repository
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


def test_list_is_empty_on_a_fresh_store(client: TestClient) -> None:
    response = client.get("/policy/scenarios")
    assert response.status_code == 200
    assert response.json() == []


def test_create_returns_201_and_appears_in_list(client: TestClient) -> None:
    response = client.post("/policy/scenarios", json=VALID_PAYLOAD)
    assert response.status_code == 201
    created = response.json()
    assert created["id"]
    datetime.fromisoformat(created["createdAt"])
    assert client.get("/policy/scenarios").json() == [created]


def test_update_changes_only_the_fields_sent(client: TestClient) -> None:
    created = client.post("/policy/scenarios", json=VALID_PAYLOAD).json()
    response = client.put(f"/policy/scenarios/{created['id']}", json={"name": "Updated"})
    assert response.status_code == 200
    updated = response.json()
    assert updated == {**created, "name": "Updated"}

    unchanged = client.put(f"/policy/scenarios/{created['id']}", json={}).json()
    assert unchanged == updated


def test_delete_returns_204_and_removes_the_scenario(client: TestClient) -> None:
    created = client.post("/policy/scenarios", json=VALID_PAYLOAD).json()
    response = client.delete(f"/policy/scenarios/{created['id']}")
    assert response.status_code == 204
    assert response.content == b""
    assert client.get("/policy/scenarios").json() == []


def test_update_and_delete_unknown_id_return_404(client: TestClient) -> None:
    update = client.put("/policy/scenarios/missing", json={"name": "Updated"})
    assert update.status_code == 404
    assert "not found" in update.json()["detail"].lower()

    delete = client.delete("/policy/scenarios/missing")
    assert delete.status_code == 404
    assert "not found" in delete.json()["detail"].lower()


@pytest.mark.parametrize(
    "overrides",
    [
        {"name": "   "},
        {"name": "x" * 81},
        {"scope1": -1},
        {"scope3": 101},
    ],
)
def test_create_validation_errors_return_422(
    client: TestClient, overrides: dict[str, object]
) -> None:
    response = client.post("/policy/scenarios", json={**VALID_PAYLOAD, **overrides})
    assert response.status_code == 422


def test_second_repository_sees_persisted_data(scenarios_path: Path) -> None:
    first = JsonFileScenarioRepository(scenarios_path)
    created = first.create(ScenarioCreate(name="Persisted", scope1=1, scope2=2, scope3=3))
    second = JsonFileScenarioRepository(scenarios_path)
    assert [scenario.id for scenario in second.list()] == [created.id]


def test_invalid_json_returns_500_without_overwriting(
    client: TestClient, scenarios_path: Path
) -> None:
    original = "{not valid json"
    scenarios_path.write_text(original, encoding="utf-8")

    response = client.get("/policy/scenarios")
    assert response.status_code == 500
    assert "invalid JSON" in response.json()["detail"]

    created = client.post("/policy/scenarios", json=VALID_PAYLOAD)
    assert created.status_code == 500
    assert scenarios_path.read_text(encoding="utf-8") == original


def test_response_field_names_match_contract(client: TestClient) -> None:
    created = client.post("/policy/scenarios", json=VALID_PAYLOAD).json()
    assert set(created) == {"id", "name", "year", "scope1", "scope2", "scope3", "createdAt"}
