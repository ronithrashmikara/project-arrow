"""Tests for the research access request API."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.research.repository import (
    JsonFileResearchRequestRepository,
    get_request_repository,
)

VALID_PAYLOAD = {
    "fullName": "Jane Smith",
    "email": "jane@example.org",
    "institution": "University of Colombo",
    "projectTitle": "Coastal study",
    "purpose": "This is a long enough purpose for the request to be valid.",
    "datasetIds": ["district-aggregates"],
    "shareOnHome": False,
    "publicTitle": None,
    "publicDescription": None,
}


def _shared_payload(**overrides: object) -> dict[str, object]:
    return {
        **VALID_PAYLOAD,
        "shareOnHome": True,
        "publicTitle": "Public coastal study",
        "publicDescription": "This public description is long enough to pass validation.",
        **overrides,
    }


@pytest.fixture
def requests_path(tmp_path: Path) -> Path:
    return tmp_path / "requests.json"


@pytest.fixture
def repository(requests_path: Path) -> JsonFileResearchRequestRepository:
    return JsonFileResearchRequestRepository(requests_path)


@pytest.fixture
def client(repository: JsonFileResearchRequestRepository) -> Iterator[TestClient]:
    app.dependency_overrides[get_request_repository] = lambda: repository
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


def test_create_valid_returns_201_and_pending(client: TestClient) -> None:
    response = client.post("/research/requests", json=VALID_PAYLOAD)
    assert response.status_code == 201
    created = response.json()
    assert created["id"]
    assert created["status"] == "Pending"
    datetime.fromisoformat(created["createdAt"])
    assert created["sharingAgreedAt"] is None


def test_create_with_short_purpose_returns_422(client: TestClient) -> None:
    response = client.post("/research/requests", json={**VALID_PAYLOAD, "purpose": "Too short"})
    assert response.status_code == 422


def test_create_shared_without_public_title_returns_422(client: TestClient) -> None:
    response = client.post(
        "/research/requests",
        json=_shared_payload(publicTitle=""),
    )
    assert response.status_code == 422


def test_list_returns_only_the_callers_requests(client: TestClient) -> None:
    created = client.post("/research/requests", json=VALID_PAYLOAD).json()
    other = client.get("/research/requests", headers={"X-Researcher-Id": "other-user"})

    assert client.get("/research/requests").json() == [created]
    assert other.status_code == 200
    assert other.json() == []


def test_update_works_while_pending(client: TestClient) -> None:
    created = client.post("/research/requests", json=VALID_PAYLOAD).json()
    response = client.put(
        f"/research/requests/{created['id']}",
        json={"projectTitle": "Updated title"},
    )

    assert response.status_code == 200
    updated = response.json()
    assert updated["projectTitle"] == "Updated title"
    assert updated["fullName"] == created["fullName"]


def test_update_ignores_public_fields_when_not_shared(client: TestClient) -> None:
    created = client.post("/research/requests", json=VALID_PAYLOAD).json()
    response = client.put(
        f"/research/requests/{created['id']}",
        json={
            "publicTitle": "Should not apply",
            "publicDescription": "This description should not be stored for a private request.",
        },
    )

    assert response.status_code == 200
    updated = response.json()
    assert updated["publicTitle"] is None
    assert updated["publicDescription"] is None


def test_update_cancelled_request_returns_409(client: TestClient) -> None:
    created = client.post("/research/requests", json=VALID_PAYLOAD).json()
    cancel = client.post(f"/research/requests/{created['id']}/cancel")
    assert cancel.status_code == 200

    response = client.put(
        f"/research/requests/{created['id']}",
        json={"projectTitle": "Updated title"},
    )
    assert response.status_code == 409
    assert response.json()["detail"] == "Only pending requests can be edited"


def test_cancel_works_once_and_second_cancel_returns_409(client: TestClient) -> None:
    created = client.post("/research/requests", json=VALID_PAYLOAD).json()

    first = client.post(f"/research/requests/{created['id']}/cancel")
    assert first.status_code == 200
    assert first.json()["status"] == "Cancelled"

    second = client.post(f"/research/requests/{created['id']}/cancel")
    assert second.status_code == 409
    assert second.json()["detail"] == "Only pending requests can be cancelled"


def test_another_callers_id_returns_404(client: TestClient) -> None:
    created = client.post("/research/requests", json=VALID_PAYLOAD).json()

    response = client.put(
        f"/research/requests/{created['id']}",
        json={"projectTitle": "Updated title"},
        headers={"X-Researcher-Id": "other-user"},
    )

    assert response.status_code == 404


def test_shared_returns_seeded_and_hides_pending_shared_request(client: TestClient) -> None:
    create = client.post("/research/requests", json=_shared_payload())
    assert create.status_code == 201

    response = client.get("/research/shared")
    assert response.status_code == 200
    items = response.json()
    ids = [item["id"] for item in items]

    assert "rr-1" in ids
    assert "rr-2" in ids
    assert "rr-3" in ids
    assert "rr-4" in ids
    assert create.json()["id"] not in ids


def test_shared_response_contains_no_sensitive_fields(client: TestClient) -> None:
    response = client.get("/research/shared")
    assert response.status_code == 200
    items = response.json()
    assert len(items) > 0

    forbidden = {"fullName", "purpose", "projectTitle", "ownerId"}
    for item in items:
        assert forbidden.isdisjoint(item.keys())
        assert set(item.keys()) == {
            "id",
            "institution",
            "publicTitle",
            "publicDescription",
            "datasetIds",
            "approvedAt",
            "email",
        }
