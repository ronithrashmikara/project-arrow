"""Unit and TestClient tests for OpenAPI documentation and Partner API endpoints."""

from datetime import date
import json
from pathlib import Path
from fastapi.testclient import TestClient

from app.api.v1.lpg_ttvc import get_lpg_ttvc_repository
from app.api.v1.partner import (
    PARTNER_ALLOWED_PROPERTY_IDS_ENV,
    PARTNER_API_KEY_ENV,
    PARTNER_API_KEYS_JSON_ENV,
    PARTNER_ID_ENV,
    PartnerCredential,
    get_partner_credentials,
)
from app.api.v1.scope3 import get_scope3_repository
from app.api.v1.water import get_water_repository
from app.lpg_ttvc.repository import InMemoryLpgTtvcRepository
from app.main import app
from app.schemas.lpg_ttvc import LpgEntryCreate, TtvcImportRequest, TtvcRawRow
from app.schemas.scope3 import Scope3Category, Scope3EntryCreate, TransportType, VehicleFuel
from app.schemas.water import WaterMeterCreate, WaterMeterSource, WaterReadingCreate
from app.scope3.repository import InMemoryScope3Repository
from app.water.repository import InMemoryWaterRepository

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

    # Period-scoped and lifetime TTVC job counts are both documented
    lpg_summary_props = (
        schema.get("components", {})
        .get("schemas", {})
        .get("PartnerLpgTtvcSummary", {})
        .get("properties", {})
    )
    assert "ttvc_import_jobs_count" in lpg_summary_props
    assert "ttvc_lifetime_import_jobs_count" in lpg_summary_props

    # Exported artifact stays in sync with live OpenAPI schema
    exported_path = Path(__file__).resolve().parent.parent / "docs" / "openapi.json"
    assert exported_path.exists()
    exported_schema = json.loads(exported_path.read_text(encoding="utf-8"))
    assert exported_schema == schema


def test_partner_api_fails_closed_when_credentials_unset_or_blank(monkeypatch):
    """Unset, blank, or malformed partner credentials must fail closed (503) — no dev key."""
    monkeypatch.delenv(PARTNER_API_KEY_ENV, raising=False)
    monkeypatch.delenv(PARTNER_API_KEYS_JSON_ENV, raising=False)
    monkeypatch.delenv(PARTNER_ALLOWED_PROPERTY_IDS_ENV, raising=False)
    app.dependency_overrides.clear()

    # 1. Completely unset -> 503 for missing key, old dev key, or arbitrary key
    for headers in (
        {},
        {"X-API-Key": "arrow-partner-dev-key"},
        {"X-API-Key": "any-random-key"},
    ):
        assert client.get("/api/v1/partner/status", headers=headers).status_code == 503
        assert (
            client.get(
                "/api/v1/partner/properties/prop-hotel-a/summary",
                headers=headers,
            ).status_code
            == 503
        )

    # 2. Whitespace-only PARTNER_API_KEY -> still fails closed (503)
    monkeypatch.setenv(PARTNER_API_KEY_ENV, "    ")
    assert (
        client.get(
            "/api/v1/partner/status",
            headers={"X-API-Key": "arrow-partner-dev-key"},
        ).status_code
        == 503
    )

    # 3. Malformed PARTNER_API_KEYS_JSON -> still fails closed (503)
    monkeypatch.delenv(PARTNER_API_KEY_ENV, raising=False)
    monkeypatch.setenv(PARTNER_API_KEYS_JSON_ENV, "{not-valid-json")
    assert (
        client.get(
            "/api/v1/partner/status",
            headers={"X-API-Key": "anything"},
        ).status_code
        == 503
    )


def test_partner_status_requires_explicit_valid_api_key(monkeypatch):
    """Explicitly configured partner API key is verified strictly; missing/wrong keys return 401."""
    monkeypatch.delenv(PARTNER_API_KEYS_JSON_ENV, raising=False)
    monkeypatch.setenv(PARTNER_API_KEY_ENV, "test-partner-secret-alpha-991")
    monkeypatch.setenv(PARTNER_ID_ENV, "partner-sltda-audit")
    monkeypatch.setenv(PARTNER_ALLOWED_PROPERTY_IDS_ENV, "prop-hotel-a")
    app.dependency_overrides.clear()

    # Missing, blank, wrong, and legacy dev keys -> 401
    assert client.get("/api/v1/partner/status").status_code == 401
    assert client.get("/api/v1/partner/status", headers={"X-API-Key": "   "}).status_code == 401
    assert client.get("/api/v1/partner/status", headers={"X-API-Key": "wrong-key"}).status_code == 401
    assert (
        client.get(
            "/api/v1/partner/status",
            headers={"X-API-Key": "arrow-partner-dev-key"},
        ).status_code
        == 401
    )

    # Configured key -> 200
    ok = client.get(
        "/api/v1/partner/status",
        headers={"X-API-Key": "test-partner-secret-alpha-991"},
    )
    assert ok.status_code == 200
    body = ok.json()
    assert body["status"] == "operational"
    assert body["auth_scheme"] == "X-API-Key"
    assert body["schema_version"] == "2026.1"
    assert "partner_api" in body["supported_modules"]


def test_partner_property_scoping_enforced_with_same_credential(monkeypatch):
    """Same credential: authorized Property A -> 200, unauthorized Property B -> 403 (before repo access)."""
    monkeypatch.delenv(PARTNER_API_KEY_ENV, raising=False)
    monkeypatch.delenv(PARTNER_API_KEYS_JSON_ENV, raising=False)

    water_repo = InMemoryWaterRepository()
    scope3_repo = InMemoryScope3Repository()
    lpg_ttvc_repo = InMemoryLpgTtvcRepository()

    # Seed data for both Property A and Property B
    lpg_ttvc_repo.create_lpg_entry(
        LpgEntryCreate(
            property_id="prop-hotel-a",
            period=date(2026, 10, 1),
            cylinder_size_kg=37.5,
            cylinder_count=2,
        ),
        authorized_property_id="prop-hotel-a",
    )
    lpg_ttvc_repo.create_lpg_entry(
        LpgEntryCreate(
            property_id="prop-hotel-b",
            period=date(2026, 10, 1),
            cylinder_size_kg=12.5,
            cylinder_count=5,
        ),
        authorized_property_id="prop-hotel-b",
    )

    # Inject explicit partner credentials: Partner 1 has access ONLY to prop-hotel-a;
    # Partner 2 has no property memberships at all.
    partner_a_key = "partner-key-scoped-to-a-only"
    partner_empty_key = "partner-key-zero-properties"
    creds = [
        PartnerCredential(
            partner_id="partner-alpha",
            api_key=partner_a_key,
            allowed_property_ids=frozenset({"prop-hotel-a"}),
        ),
        PartnerCredential(
            partner_id="partner-unassigned",
            api_key=partner_empty_key,
            allowed_property_ids=frozenset(),
        ),
    ]

    app.dependency_overrides[get_partner_credentials] = lambda: creds
    app.dependency_overrides[get_water_repository] = lambda: water_repo
    app.dependency_overrides[get_scope3_repository] = lambda: scope3_repo
    app.dependency_overrides[get_lpg_ttvc_repository] = lambda: lpg_ttvc_repo

    try:
        headers_a = {"X-API-Key": partner_a_key}

        # Authorized Property A -> 200 OK with Property A's totals only
        ok_a = client.get("/api/v1/partner/properties/prop-hotel-a/summary", headers=headers_a)
        assert ok_a.status_code == 200
        data_a = ok_a.json()
        assert data_a["property_id"] == "prop-hotel-a"
        assert data_a["lpg_ttvc"]["lpg_entries_count"] == 1
        assert data_a["lpg_ttvc"]["total_lpg_cylinders"] == 2

        # Same credential requesting Property B -> 403 Forbidden BEFORE querying any repository
        repo_queried = {"called": False}
        orig_list_meters = water_repo.list_meters
        orig_list_scope3 = scope3_repo.list_entries
        orig_list_lpg = lpg_ttvc_repo.list_lpg_entries

        def _guard_call(*args, **kwargs):
            repo_queried["called"] = True
            raise AssertionError("Repository must not be queried for unauthorized property")

        water_repo.list_meters = _guard_call  # type: ignore[method-assign]
        scope3_repo.list_entries = _guard_call  # type: ignore[method-assign]
        lpg_ttvc_repo.list_lpg_entries = _guard_call  # type: ignore[method-assign]
        try:
            denied_b = client.get("/api/v1/partner/properties/prop-hotel-b/summary", headers=headers_a)
            assert denied_b.status_code == 403
            assert "partner-alpha" in denied_b.json()["detail"]
            assert repo_queried["called"] is False
        finally:
            water_repo.list_meters = orig_list_meters  # type: ignore[method-assign]
            scope3_repo.list_entries = orig_list_scope3  # type: ignore[method-assign]
            lpg_ttvc_repo.list_lpg_entries = orig_list_lpg  # type: ignore[method-assign]

        # Blank/whitespace property_id -> 422 Unprocessable Entity
        blank_prop = client.get("/api/v1/partner/properties/%20%20/summary", headers=headers_a)
        assert blank_prop.status_code == 422

        # Authenticated partner with empty allowed_property_ids -> /status 200, /summary 403
        headers_empty = {"X-API-Key": partner_empty_key}
        assert client.get("/api/v1/partner/status", headers=headers_empty).status_code == 200
        assert (
            client.get(
                "/api/v1/partner/properties/prop-hotel-a/summary",
                headers=headers_empty,
            ).status_code
            == 403
        )
    finally:
        app.dependency_overrides.clear()


def test_partner_summary_period_filtering_multi_month_workbook_and_strict_validation(monkeypatch):
    """Verify multi-month aggregation, period-scoped distinct TTVC job counts, and strict 422 period validation."""
    monkeypatch.delenv(PARTNER_API_KEY_ENV, raising=False)
    monkeypatch.delenv(PARTNER_API_KEYS_JSON_ENV, raising=False)

    water_repo = InMemoryWaterRepository()
    scope3_repo = InMemoryScope3Repository()
    lpg_ttvc_repo = InMemoryLpgTtvcRepository()

    prop_id = "prop-yala-partner-test"
    partner_key = "partner-key-yala-analytics-777"

    # Seed Water Meter + 2 readings (Oct normal 40 m3, Nov rollover 20 m3)
    meter = water_repo.create_meter(
        WaterMeterCreate(
            property_id=prop_id,
            name="Main Gate Meter",
            source=WaterMeterSource.NWSDB,
            max_reading=99999,
            is_active=True,
        )
    )
    water_repo.create_reading(
        WaterReadingCreate(
            property_id=prop_id,
            meter_id=meter.id,
            period=date(2026, 10, 1),
            previous_reading=99950,
            current_reading=99990,
            is_rollover=False,
        )
    )
    water_repo.create_reading(
        WaterReadingCreate(
            property_id=prop_id,
            meter_id=meter.id,
            period=date(2026, 11, 1),
            previous_reading=99990,
            current_reading=10,
            is_rollover=True,
        )
    )

    # Seed Scope 3 (Oct food 100 kg + Nov transport 250 km)
    scope3_repo.create_entry(
        Scope3EntryCreate(
            property_id=prop_id,
            category=Scope3Category.FOOD,
            period=date(2026, 10, 1),
            food_category_id=1,
            quantity_kg=100,
        )
    )
    scope3_repo.create_entry(
        Scope3EntryCreate(
            property_id=prop_id,
            category=Scope3Category.TRANSPORT,
            period=date(2026, 11, 1),
            transport_type=TransportType.SAFARI_JEEP,
            vehicle_fuel=VehicleFuel.DIESEL,
            distance_km=250,
        )
    )

    # Seed LPG (Oct: 4 × 37.5 kg = 150 kg; Nov: 2 × 12.5 kg = 25 kg)
    lpg_ttvc_repo.create_lpg_entry(
        LpgEntryCreate(
            property_id=prop_id,
            period=date(2026, 10, 1),
            cylinder_size_kg=37.5,
            cylinder_count=4,
            cost_lkr=50000,
        ),
        authorized_property_id=prop_id,
    )
    lpg_ttvc_repo.create_lpg_entry(
        LpgEntryCreate(
            property_id=prop_id,
            period=date(2026, 11, 1),
            cylinder_size_kg=12.5,
            cylinder_count=2,
            cost_lkr=7600,
        ),
        authorized_property_id=prop_id,
    )

    # Seed TTVC Job 1: Multi-month workbook contributing 2 rows in 2026-10 and 1 row in 2026-11
    lpg_ttvc_repo.import_ttvc_rows(
        TtvcImportRequest(
            property_id=prop_id,
            file_name="multi_month_fy26.xlsx",
            imported_by="Manager",
            is_matrix_format=True,
            skip_invalid=True,
            rows=[
                TtvcRawRow(
                    row_number=10,
                    period="2026-10",
                    category="Utilities · Electricity",
                    quantity=1200,
                    unit="kWh",
                ),
                TtvcRawRow(
                    row_number=11,
                    period="2026-10",
                    category="Fuel · Diesel",
                    quantity=80,
                    unit="Litres",
                ),
                TtvcRawRow(
                    row_number=12,
                    period="2026-11",
                    category="Utilities · Electricity",
                    quantity=1350,
                    unit="kWh",
                ),
            ],
        ),
        authorized_property_id=prop_id,
    )

    # Seed TTVC Job 2: October-only workbook contributing 1 row in 2026-10 ONLY
    lpg_ttvc_repo.import_ttvc_rows(
        TtvcImportRequest(
            property_id=prop_id,
            file_name="oct_supplement.csv",
            imported_by="Manager",
            is_matrix_format=False,
            skip_invalid=True,
            rows=[
                TtvcRawRow(
                    row_number=2,
                    period="2026-10",
                    category="Utilities · Water",
                    quantity=45,
                    unit="m3",
                ),
            ],
        ),
        authorized_property_id=prop_id,
    )

    creds = [
        PartnerCredential(
            partner_id="partner-yala",
            api_key=partner_key,
            allowed_property_ids=frozenset({prop_id}),
        )
    ]

    app.dependency_overrides[get_partner_credentials] = lambda: creds
    app.dependency_overrides[get_water_repository] = lambda: water_repo
    app.dependency_overrides[get_scope3_repository] = lambda: scope3_repo
    app.dependency_overrides[get_lpg_ttvc_repository] = lambda: lpg_ttvc_repo

    try:
        headers = {"X-API-Key": partner_key}

        # 1. Unfiltered summary across all periods
        summary_all = client.get(
            f"/api/v1/partner/properties/{prop_id}/summary",
            headers=headers,
        )
        assert summary_all.status_code == 200
        all_data = summary_all.json()
        assert all_data["period"] is None
        assert all_data["water"]["readings_count"] == 2
        assert all_data["water"]["total_volume_m3"] == 60.0
        assert all_data["scope3"]["entries_count"] == 2
        assert all_data["lpg_ttvc"]["lpg_entries_count"] == 2
        assert all_data["lpg_ttvc"]["ttvc_imported_rows_count"] == 4
        assert all_data["lpg_ttvc"]["ttvc_import_jobs_count"] == 2
        assert all_data["lpg_ttvc"]["ttvc_lifetime_import_jobs_count"] == 2
        assert all_data["total_records_count"] == 10

        # 2. Period 2026-10 (YYYY-MM) -> BOTH Job 1 (2 rows) and Job 2 (1 row) contributed
        summary_oct = client.get(
            f"/api/v1/partner/properties/{prop_id}/summary?period=2026-10",
            headers=headers,
        )
        assert summary_oct.status_code == 200
        oct_data = summary_oct.json()
        assert oct_data["period"] == "2026-10"
        assert oct_data["water"]["readings_count"] == 1
        assert oct_data["water"]["total_volume_m3"] == 40.0
        assert oct_data["scope3"]["entries_count"] == 1
        assert oct_data["scope3"]["total_food_kg"] == 100.0
        assert oct_data["lpg_ttvc"]["lpg_entries_count"] == 1
        assert oct_data["lpg_ttvc"]["total_lpg_weight_kg"] == 150.0
        assert oct_data["lpg_ttvc"]["ttvc_imported_rows_count"] == 3
        assert oct_data["lpg_ttvc"]["ttvc_import_jobs_count"] == 2
        assert oct_data["lpg_ttvc"]["ttvc_lifetime_import_jobs_count"] == 2
        assert oct_data["total_records_count"] == 6

        # 3. Real YYYY-MM-DD calendar date (2026-10-15) normalizes cleanly to 2026-10
        summary_oct_date = client.get(
            f"/api/v1/partner/properties/{prop_id}/summary?period=2026-10-15",
            headers=headers,
        )
        assert summary_oct_date.status_code == 200
        assert summary_oct_date.json()["period"] == "2026-10"
        assert summary_oct_date.json()["lpg_ttvc"]["ttvc_import_jobs_count"] == 2

        # 4. Period 2026-11 -> ONLY Job 1 contributed rows (1 distinct job, NOT 2!)
        summary_nov = client.get(
            f"/api/v1/partner/properties/{prop_id}/summary?period=2026-11",
            headers=headers,
        )
        assert summary_nov.status_code == 200
        nov_data = summary_nov.json()
        assert nov_data["period"] == "2026-11"
        assert nov_data["water"]["readings_count"] == 1
        assert nov_data["water"]["total_volume_m3"] == 20.0
        assert nov_data["water"]["rollover_readings_count"] == 1
        assert nov_data["scope3"]["entries_count"] == 1
        assert nov_data["scope3"]["total_transport_km"] == 250.0
        assert nov_data["lpg_ttvc"]["lpg_entries_count"] == 1
        assert nov_data["lpg_ttvc"]["total_lpg_weight_kg"] == 25.0
        assert nov_data["lpg_ttvc"]["ttvc_imported_rows_count"] == 1
        assert nov_data["lpg_ttvc"]["ttvc_import_jobs_count"] == 1
        assert nov_data["lpg_ttvc"]["ttvc_lifetime_import_jobs_count"] == 2
        assert nov_data["total_records_count"] == 4

        # 5. Period 2026-12 (no rows in Dec) -> 0 period jobs, lifetime still 2
        summary_dec = client.get(
            f"/api/v1/partner/properties/{prop_id}/summary?period=2026-12",
            headers=headers,
        )
        assert summary_dec.status_code == 200
        dec_data = summary_dec.json()
        assert dec_data["lpg_ttvc"]["ttvc_imported_rows_count"] == 0
        assert dec_data["lpg_ttvc"]["ttvc_import_jobs_count"] == 0
        assert dec_data["lpg_ttvc"]["ttvc_lifetime_import_jobs_count"] == 2

        # 6. Invalid formats, impossible calendar dates, trailing garbage, and whitespace -> 422
        invalid_periods = [
            "2026-13",
            "2026-00",
            "2026-02-30",
            "2026-02-29",  # 2026 is not a leap year
            "2026-04-31",
            "2026-05-junk",
            "2026-10-01-extra",
            "   ",
            "",
            "2026/10",
            "2026-5",
            " 2026-10 ",
        ]
        for bad_period in invalid_periods:
            res = client.get(
                f"/api/v1/partner/properties/{prop_id}/summary",
                params={"period": bad_period},
                headers=headers,
            )
            assert res.status_code == 422, f"Expected 422 for period={bad_period!r}, got {res.status_code}"
    finally:
        app.dependency_overrides.clear()
