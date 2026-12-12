"""Tests for the consent ledger API."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.consent.repository import FileConsentRepository, get_consent_repository
from app.main import app

VALID_PAYLOAD = {
    "purpose": "policy_dashboards",
    "action": "granted",
}


@pytest.fixture
def consent_path(tmp_path: Path) -> Path:
    return tmp_path / "consent.json"


@pytest.fixture
def repository(consent_path: Path) -> FileConsentRepository:
    return FileConsentRepository(consent_path)


@pytest.fixture
def client(repository: FileConsentRepository) -> Iterator[TestClient]:
    app.dependency_overrides[get_consent_repository] = lambda: repository
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


def test_append_works(client: TestClient) -> None:
    response = client.post(
        "/consent/records",
        json=VALID_PAYLOAD,
        headers={"X-Role": "Owner", "X-Hotel-Id": "hotel-1"},
    )
    assert response.status_code == 201
    record = response.json()
    assert record["id"]
    datetime.fromisoformat(record["recordedAt"])
    assert record["purpose"] == "policy_dashboards"
    assert record["action"] == "granted"
    assert record["recordedBy"] == "hotel-1"


def test_list_returns_newest_first(client: TestClient) -> None:
    headers = {"X-Role": "Owner", "X-Hotel-Id": "hotel-1"}
    first = client.post("/consent/records", json=VALID_PAYLOAD, headers=headers).json()
    second = client.post(
        "/consent/records",
        json={"purpose": "research_sharing", "action": "withdrawn"},
        headers=headers,
    ).json()

    response = client.get("/consent/records", headers=headers)
    assert response.status_code == 200
    assert [item["id"] for item in response.json()] == [second["id"], first["id"]]


def test_admin_sees_all_hotels(client: TestClient) -> None:
    client.post(
        "/consent/records",
        json=VALID_PAYLOAD,
        headers={"X-Role": "Owner", "X-Hotel-Id": "hotel-1"},
    )
    client.post(
        "/consent/records",
        json=VALID_PAYLOAD,
        headers={"X-Role": "Owner", "X-Hotel-Id": "hotel-2"},
    )

    response = client.get(
        "/consent/records",
        headers={"X-Role": "Admin", "X-Hotel-Id": "admin"},
    )
    assert response.status_code == 200
    assert len(response.json()) == 2


def test_owner_sees_only_own_hotel(client: TestClient) -> None:
    client.post(
        "/consent/records",
        json=VALID_PAYLOAD,
        headers={"X-Role": "Owner", "X-Hotel-Id": "hotel-1"},
    )
    client.post(
        "/consent/records",
        json=VALID_PAYLOAD,
        headers={"X-Role": "Owner", "X-Hotel-Id": "hotel-2"},
    )

    response = client.get(
        "/consent/records",
        headers={"X-Role": "Owner", "X-Hotel-Id": "hotel-1"},
    )
    assert response.status_code == 200
    records = response.json()
    assert len(records) == 1
    assert records[0]["recordedBy"] == "hotel-1"


def test_other_roles_get_403(client: TestClient) -> None:
    headers = {"X-Role": "Researcher", "X-Hotel-Id": "hotel-1"}
    assert client.get("/consent/records", headers=headers).status_code == 403
    assert (
        client.post("/consent/records", json=VALID_PAYLOAD, headers=headers).status_code
        == 403
    )


def test_put_and_delete_return_405(client: TestClient) -> None:
    headers = {"X-Role": "Owner", "X-Hotel-Id": "hotel-1"}
    assert (
        client.put("/consent/records", json=VALID_PAYLOAD, headers=headers).status_code
        == 405
    )
    assert client.delete("/consent/records", headers=headers).status_code == 405
