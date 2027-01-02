from fastapi.testclient import TestClient
import pytest

from app.api.v1.water import get_water_repository
from app.main import app
from app.water.calculator import WaterReadingValidationError, calculate_water_volume
from app.water.repository import InMemoryWaterRepository


def test_normal_volume_calculation():
    vol, formula = calculate_water_volume(1071, 1096, is_rollover=False)
    assert vol == 25.0
    assert "1096 - 1071 = 25" in formula


def test_rollover_volume_calculation():
    # 5-digit dial (max 99999): 99999 -> 00010 = (99999 - 99999) + 10 + 1 = 11 m3
    vol, formula = calculate_water_volume(99999, 10, is_rollover=True, max_reading=99999)
    assert vol == 11.0
    assert "(99999 - 99999) + 10 + 1 = 11" in formula

    # 99990 -> 00010 = (99999 - 99990) + 10 + 1 = 20 m3
    vol2, _ = calculate_water_volume(99990, 10, is_rollover=True, max_reading=99999)
    assert vol2 == 20.0


def test_rejects_negative_and_inverted_without_rollover():
    with pytest.raises(WaterReadingValidationError):
        calculate_water_volume(-1, 10)

    with pytest.raises(WaterReadingValidationError):
        calculate_water_volume(10, -5)

    with pytest.raises(WaterReadingValidationError):
        calculate_water_volume(500, 420, is_rollover=False)

    with pytest.raises(WaterReadingValidationError):
        calculate_water_volume(99990, 10, is_rollover=True, max_reading=None)


def test_water_api_end_to_end():
    repo = InMemoryWaterRepository()
    app.dependency_overrides[get_water_repository] = lambda: repo
    client = TestClient(app)

    try:
        # 1. Register a 5-digit NWSDB meter
        m_res = client.post(
            "/api/v1/water/meters",
            json={
                "property_id": "prop-cinnamon-wild",
                "name": "Main NWSDB Gate Meter",
                "source": "nwsdb",
                "meter_number": "42/24/731/266/19",
                "max_reading": 99999,
                "is_active": True,
            },
        )
        assert m_res.status_code == 201, m_res.text
        meter = m_res.json()
        meter_id = meter["id"]

        # 2. First normal reading with optional photo evidence
        r1 = client.post(
            "/api/v1/water/readings",
            json={
                "property_id": "prop-cinnamon-wild",
                "meter_id": meter_id,
                "period": "2026-10-01",
                "previous_reading": 99950,
                "current_reading": 99990,
                "is_rollover": False,
                "evidence": {
                    "file_name": "oct_dial.jpg",
                    "file_hash": "a" * 64,
                    "mime_type": "image/jpeg",
                    "file_size_bytes": 124500,
                },
            },
        )
        assert r1.status_code == 201, r1.text
        assert r1.json()["volume_m3"] == 40.0
        assert r1.json()["evidence"]["file_name"] == "oct_dial.jpg"

        # 3. Inverted reading without rollover -> 422
        r_bad = client.post(
            "/api/v1/water/readings",
            json={
                "property_id": "prop-cinnamon-wild",
                "meter_id": meter_id,
                "period": "2026-11-01",
                "current_reading": 10,
                "is_rollover": False,
            },
        )
        assert r_bad.status_code == 422

        # 4. Rollover reading auto-fills previous_reading=99990 -> 20 m3
        r2 = client.post(
            "/api/v1/water/readings",
            json={
                "property_id": "prop-cinnamon-wild",
                "meter_id": meter_id,
                "period": "2026-11-01",
                "current_reading": 10,
                "is_rollover": True,
            },
        )
        assert r2.status_code == 201, r2.text
        assert r2.json()["previous_reading"] == 99990.0
        assert r2.json()["volume_m3"] == 20.0
        assert r2.json()["is_rollover"] is True

        # 5. Listing meters reflects latest_reading = 10
        meters = client.get("/api/v1/water/meters?property_id=prop-cinnamon-wild&active_only=true")
        assert meters.status_code == 200
        assert meters.json()[0]["latest_reading"] == 10.0

        # 6. Reading history returns both readings newest first
        hist = client.get(f"/api/v1/water/readings?meter_id={meter_id}")
        assert hist.status_code == 200
        assert len(hist.json()) == 2
        assert hist.json()[0]["period"] == "2026-11-01"
    finally:
        app.dependency_overrides.clear()
