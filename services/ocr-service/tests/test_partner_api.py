"""Unit and TestClient tests for OpenAPI documentation and Partner API endpoints."""

import json
from pathlib import Path
from fastapi.testclient import TestClient

from app.api.v1.partner import DEV_FALLBACK_PARTNER_API_KEY
from app.lpg_ttvc.repository import lpg_ttvc_store
from app.main import app
from app.scope3.repository import scope3_store
from app.water.repository import water_store

client = TestClient(app)


def test_openapi_schema_contains_all_tags_and_partner_paths():
    res = client.get("/openapi.json")
    assert res.status_code == 200
    schema = res.json()

    assert schema["openapi"].startswith("3.")
    assert "Project Arrow" in schema["info"]["title"]

    tag_names = {tag["name"] for tag in schema.get("tags", [])}
    expected_tags = {
        "Health",
        "OCR & Bills",
        "Water Meters",
        "Scope 3",
        "LPG & TTVC",
        "Partner API",
    }
    assert expected_tags.issubset(tag_names)

    paths = schema.get("paths", {})
    assert "/api/v1/partner/status" in paths
    assert "/api/v1/partner/properties/{property_id}/summary" in paths
    assert "/api/v1/ocr/extract" in paths
    assert "/api/v1/water/meters" in paths
    assert "/api/v1/scope3/entries" in paths
    assert "/api/v1/lpg/entries" in paths
    assert "/api/v1/ttvc/validate" in paths

    # Security scheme for X-API-Key is documented in OpenAPI components
    security_schemes = schema.get("components", {}).get("securitySchemes", {})
    assert "PartnerApiKey" in security_schemes
    assert security_schemes["PartnerApiKey"]["name"] == "X-API-Key"

    # Exported artifact stays in sync with live OpenAPI schema
    exported_path = Path(__file__).resolve().parent.parent / "docs" / "openapi.json"
    assert exported_path.exists()
    exported_schema = json.loads(exported_path.read_text(encoding="utf-8"))
    assert exported_schema == schema


def test_partner_status_requires_valid_api_key(monkeypatch):
    monkeypatch.delenv("PARTNER_API_KEY", raising=False)

    # Missing header -> 401
    missing = client.get("/api/v1/partner/status")
    assert missing.status_code == 401

    # Invalid header -> 401
    invalid = client.get("/api/v1/partner/status", headers={"X-API-Key": "wrong-key"})
    assert invalid.status_code == 401

    # Valid dev/test fallback key -> 200
    ok = client.get(
        "/api/v1/partner/status",
        headers={"X-API-Key": DEV_FALLBACK_PARTNER_API_KEY},
    )
    assert ok.status_code == 200
    body = ok.json()
    assert body["status"] == "operational"
    assert body["auth_scheme"] == "X-API-Key"
    assert body["schema_version"] == "2026.1"
    assert "partner_api" in body["supported_modules"]

    # Custom env var key overrides fallback
    monkeypatch.setenv("PARTNER_API_KEY", "prod-partner-secret-123")
    old_key_rejected = client.get(
        "/api/v1/partner/status",
        headers={"X-API-Key": DEV_FALLBACK_PARTNER_API_KEY},
    )
    assert old_key_rejected.status_code == 401

    custom_ok = client.get(
        "/api/v1/partner/status",
        headers={"X-API-Key": "prod-partner-secret-123"},
    )
    assert custom_ok.status_code == 200


def test_partner_property_summary_aggregates_modules_and_filters_period(monkeypatch):
    monkeypatch.delenv("PARTNER_API_KEY", raising=False)
    water_store.clear()
    scope3_store.clear()
    lpg_ttvc_store.clear()

    prop_id = "prop-yala-partner-test"
    headers = {"X-API-Key": DEV_FALLBACK_PARTNER_API_KEY}

    # Unauthorized request -> 401
    unauth = client.get(f"/api/v1/partner/properties/{prop_id}/summary")
    assert unauth.status_code == 401

    # Seed Water Meter + 2 readings (Oct normal, Nov rollover)
    meter_res = client.post(
        "/api/v1/water/meters",
        json={
            "property_id": prop_id,
            "name": "Main Gate Meter",
            "source": "nwsdb",
            "max_reading": 99999,
            "is_active": True,
        },
    )
    assert meter_res.status_code == 201
    meter_id = meter_res.json()["id"]

    r_w1 = client.post(
        "/api/v1/water/readings",
        json={
            "property_id": prop_id,
            "meter_id": meter_id,
            "period": "2026-10-01",
            "previous_reading": 99950,
            "current_reading": 99990,
            "is_rollover": False,
        },
    )
    assert r_w1.status_code == 201

    r_w2 = client.post(
        "/api/v1/water/readings",
        json={
            "property_id": prop_id,
            "meter_id": meter_id,
            "period": "2026-11-01",
            "previous_reading": 99990,
            "current_reading": 10,
            "is_rollover": True,
        },
    )
    assert r_w2.status_code == 201

    # Seed Scope 3 (Oct food + Nov transport)
    r_s1 = client.post(
        "/api/v1/scope3/entries",
        json={
            "property_id": prop_id,
            "category": "food",
            "period": "2026-10-01",
            "food_category_id": 1,
            "quantity_kg": 100,
        },
    )
    assert r_s1.status_code == 201

    r_s2 = client.post(
        "/api/v1/scope3/entries",
        json={
            "property_id": prop_id,
            "category": "transport",
            "period": "2026-11-01",
            "transport_type": "safari_jeep",
            "vehicle_fuel": "diesel",
            "distance_km": 250,
        },
    )
    assert r_s2.status_code == 201

    # Seed LPG (Oct) + TTVC import (Oct)
    r_lpg = client.post(
        "/api/v1/lpg/entries",
        json={
            "property_id": prop_id,
            "period": "2026-10-01",
            "cylinder_size_kg": 37.5,
            "cylinder_count": 4,
            "cost_lkr": 50000,
        },
    )
    assert r_lpg.status_code == 201

    r_ttvc = client.post(
        "/api/v1/ttvc/import",
        json={
            "property_id": prop_id,
            "file_name": "oct_ttvc.csv",
            "imported_by": "Manager",
            "is_matrix_format": False,
            "skip_invalid": True,
            "rows": [
                {
                    "row_number": 2,
                    "period": "2026-10",
                    "category": "Utilities · Electricity",
                    "quantity": 1200,
                    "unit": "kWh",
                }
            ],
        },
    )
    assert r_ttvc.status_code == 201

    # Unfiltered summary across all periods
    summary_all = client.get(
        f"/api/v1/partner/properties/{prop_id}/summary",
        headers=headers,
    )
    assert summary_all.status_code == 200
    all_data = summary_all.json()
    assert all_data["property_id"] == prop_id
    assert all_data["period"] is None
    assert all_data["water"]["registered_meters_count"] == 1
    assert all_data["water"]["readings_count"] == 2
    assert all_data["water"]["total_volume_m3"] == 60.0  # 40 + 20
    assert all_data["water"]["rollover_readings_count"] == 1
    assert all_data["scope3"]["entries_count"] == 2
    assert all_data["scope3"]["total_food_kg"] == 100.0
    assert all_data["scope3"]["total_transport_km"] == 250.0
    assert all_data["lpg_ttvc"]["lpg_entries_count"] == 1
    assert all_data["lpg_ttvc"]["total_lpg_cylinders"] == 4
    assert all_data["lpg_ttvc"]["total_lpg_weight_kg"] == 150.0
    assert all_data["lpg_ttvc"]["total_lpg_cost_lkr"] == 50000.0
    assert all_data["lpg_ttvc"]["ttvc_imported_rows_count"] == 1
    assert all_data["lpg_ttvc"]["ttvc_import_jobs_count"] == 1
    assert all_data["total_records_count"] == 6

    # Period-filtered summary (2026-10 only)
    summary_oct = client.get(
        f"/api/v1/partner/properties/{prop_id}/summary?period=2026-10",
        headers=headers,
    )
    assert summary_oct.status_code == 200
    oct_data = summary_oct.json()
    assert oct_data["period"] == "2026-10"
    assert oct_data["water"]["readings_count"] == 1
    assert oct_data["water"]["total_volume_m3"] == 40.0
    assert oct_data["water"]["rollover_readings_count"] == 0
    assert oct_data["scope3"]["entries_count"] == 1
    assert oct_data["scope3"]["total_food_kg"] == 100.0
    assert oct_data["scope3"]["total_transport_km"] == 0.0
    assert oct_data["lpg_ttvc"]["lpg_entries_count"] == 1
    assert oct_data["lpg_ttvc"]["ttvc_imported_rows_count"] == 1
    assert oct_data["total_records_count"] == 4
