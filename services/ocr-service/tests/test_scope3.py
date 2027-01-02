from datetime import date
import pytest
from fastapi.testclient import TestClient

from app.api.v1.scope3 import (
    AuthenticatedPropertyContext,
    SCOPE3_DEMO_MODE_ENV,
    SCOPE3_DEMO_PROPERTY_ID_ENV,
    get_scope3_auth_context,
    get_scope3_repository,
)
from app.main import app
from app.schemas.scope3 import Scope3Category, Scope3EntryCreate
from app.scope3.repository import (
    InMemoryScope3Repository,
    Scope3IdempotencyConflictError,
    Scope3ValidationError,
)


def _make_auth(
    user_id: str,
    role: str,
    properties: list[str],
    default_property: str | None = None,
) -> AuthenticatedPropertyContext:
    return AuthenticatedPropertyContext(
        user_id=user_id,
        role=role,
        allowed_property_ids=frozenset(properties),
        default_property_id=default_property,
    )


def test_food_categories_catalog_returns_30_items():
    repo = InMemoryScope3Repository()
    app.dependency_overrides[get_scope3_repository] = lambda: repo
    client = TestClient(app)
    try:
        res = client.get("/api/v1/scope3/food-categories")
        assert res.status_code == 200
        cats = res.json()
        assert len(cats) == 30
        assert cats[0]["name"] == "White & Red Rice"
        assert cats[10]["name"] == "Beef & Veal"
    finally:
        app.dependency_overrides.clear()


def test_scope3_crud_and_filters():
    repo = InMemoryScope3Repository()
    auth = _make_auth("usr-yala", "representative", ["prop-cinnamon-wild"])
    app.dependency_overrides[get_scope3_repository] = lambda: repo
    app.dependency_overrides[get_scope3_auth_context] = lambda: auth
    client = TestClient(app)

    try:
        # 1. Food purchase with supplier, cost, and receipt evidence
        r_food = client.post(
            "/api/v1/scope3/entries",
            json={
                "property_id": "prop-cinnamon-wild",
                "category": "food",
                "period": "2026-10-01",
                "food_category_id": 14,  # Chicken & Poultry (6.1 kg CO2e/kg)
                "quantity_kg": 45.0,
                "supplier": "Bairaha Farms",
                "cost_lkr": 67500.0,
                "evidence": {
                    "file_name": "poultry_invoice.jpg",
                    "file_hash": "b" * 64,
                    "mime_type": "image/jpeg",
                    "file_size_bytes": 98200,
                },
            },
        )
        assert r_food.status_code == 201, r_food.text
        food_data = r_food.json()
        assert food_data["quantity"] == 45.0
        assert food_data["unit"] == "kg"
        assert food_data["estimated_co2e_kg"] == 274.5
        assert food_data["evidence"]["file_name"] == "poultry_invoice.jpg"

        # 2. Waste haulage (property_id omitted -> derived automatically from single membership)
        r_waste = client.post(
            "/api/v1/scope3/entries",
            json={
                "category": "waste",
                "period": "2026-10-01",
                "waste_stream": "organic",
                "disposal_route": "composting",
                "weight_kg": 180.5,
                "contractor_name": "Tissamaharama Eco Compost",
            },
        )
        assert r_waste.status_code == 201, r_waste.text
        assert r_waste.json()["property_id"] == "prop-cinnamon-wild"
        assert r_waste.json()["unit"] == "kg"

        # 3. Outsourced laundry
        r_laundry = client.post(
            "/api/v1/scope3/entries",
            json={
                "property_id": "prop-cinnamon-wild",
                "category": "laundry",
                "period": "2026-11-01",
                "linen_weight_kg": 310.0,
                "vendor_name": "Southern Linen Care",
            },
        )
        assert r_laundry.status_code == 201, r_laundry.text
        assert r_laundry.json()["vendor_name"] == "Southern Linen Care"

        # 4. Guest transport
        r_transport = client.post(
            "/api/v1/scope3/entries",
            json={
                "property_id": "prop-cinnamon-wild",
                "category": "transport",
                "period": "2026-11-01",
                "transport_type": "safari_jeep",
                "vehicle_fuel": "diesel",
                "distance_km": 145.0,
                "passenger_count": 6,
            },
        )
        assert r_transport.status_code == 201, r_transport.text
        assert r_transport.json()["unit"] == "km"
        assert r_transport.json()["passenger_count"] == 6

        # Filter checks
        all_entries = client.get("/api/v1/scope3/entries?property_id=prop-cinnamon-wild")
        assert all_entries.status_code == 200
        assert len(all_entries.json()) == 4

        only_food = client.get("/api/v1/scope3/entries?category=food")
        assert len(only_food.json()) == 1

        nov_entries = client.get("/api/v1/scope3/entries?period=2026-11")
        assert len(nov_entries.json()) == 2
    finally:
        app.dependency_overrides.clear()


def test_scope3_validation_rejections():
    repo = InMemoryScope3Repository()
    auth = _make_auth("usr-1", "representative", ["prop-1"])
    app.dependency_overrides[get_scope3_repository] = lambda: repo
    app.dependency_overrides[get_scope3_auth_context] = lambda: auth
    client = TestClient(app)

    try:
        # Zero quantity_kg -> 422
        assert client.post(
            "/api/v1/scope3/entries",
            json={
                "property_id": "prop-1",
                "category": "food",
                "period": "2026-10-01",
                "food_category_id": 1,
                "quantity_kg": 0,
            },
        ).status_code == 422

        # Negative cost_lkr -> 422
        assert client.post(
            "/api/v1/scope3/entries",
            json={
                "property_id": "prop-1",
                "category": "food",
                "period": "2026-10-01",
                "food_category_id": 1,
                "quantity_kg": 10,
                "cost_lkr": -500,
            },
        ).status_code == 422

        # Unknown food_category_id -> 422
        assert client.post(
            "/api/v1/scope3/entries",
            json={
                "property_id": "prop-1",
                "category": "food",
                "period": "2026-10-01",
                "food_category_id": 999,
                "quantity_kg": 10,
            },
        ).status_code == 422

        # Negative waste weight -> 422
        assert client.post(
            "/api/v1/scope3/entries",
            json={
                "property_id": "prop-1",
                "category": "waste",
                "period": "2026-10-01",
                "waste_stream": "plastic",
                "disposal_route": "recycling",
                "weight_kg": -12,
            },
        ).status_code == 422

        # Laundry missing vendor_name -> 422
        assert client.post(
            "/api/v1/scope3/entries",
            json={
                "property_id": "prop-1",
                "category": "laundry",
                "period": "2026-10-01",
                "linen_weight_kg": 50,
            },
        ).status_code == 422

        # Transport zero distance -> 422
        assert client.post(
            "/api/v1/scope3/entries",
            json={
                "property_id": "prop-1",
                "category": "transport",
                "period": "2026-10-01",
                "transport_type": "airport_transfer",
                "vehicle_fuel": "hybrid",
                "distance_km": 0,
            },
        ).status_code == 422
    finally:
        app.dependency_overrides.clear()


def test_scope3_property_scoping_blocks_cross_property_reads_and_writes():
    """Verify strict tenant isolation across two distinct hotel roles and a multi-property role."""
    repo = InMemoryScope3Repository()
    hotel_a_rep = _make_auth("usr-hotel-a", "hotel_a_representative", ["prop-hotel-a"])
    hotel_b_rep = _make_auth("usr-hotel-b", "hotel_b_representative", ["prop-hotel-b"])
    regional_mgr = _make_auth(
        "usr-regional",
        "regional_manager",
        ["prop-hotel-a", "prop-hotel-b"],
    )

    active_auth = {"ctx": hotel_a_rep}
    app.dependency_overrides[get_scope3_repository] = lambda: repo
    app.dependency_overrides[get_scope3_auth_context] = lambda: active_auth["ctx"]
    client = TestClient(app)

    try:
        # 1. Hotel A rep writes to prop-hotel-a -> allowed (201)
        r_a = client.post(
            "/api/v1/scope3/entries",
            json={
                "property_id": "prop-hotel-a",
                "category": "food",
                "period": "2026-10-01",
                "food_category_id": 1,
                "quantity_kg": 80,
            },
        )
        assert r_a.status_code == 201

        # 2. Hotel A rep attempts cross-property write to prop-hotel-b -> 403
        r_a_cross_write = client.post(
            "/api/v1/scope3/entries",
            json={
                "property_id": "prop-hotel-b",
                "category": "food",
                "period": "2026-10-01",
                "food_category_id": 1,
                "quantity_kg": 50,
            },
        )
        assert r_a_cross_write.status_code == 403

        # 3. Switch to Hotel B rep: writes to prop-hotel-b -> allowed (201)
        active_auth["ctx"] = hotel_b_rep
        r_b = client.post(
            "/api/v1/scope3/entries",
            json={
                "property_id": "prop-hotel-b",
                "category": "waste",
                "period": "2026-10-01",
                "waste_stream": "organic",
                "disposal_route": "composting",
                "weight_kg": 120,
            },
        )
        assert r_b.status_code == 201

        # 4. Hotel B rep attempts cross-property write to prop-hotel-a -> 403
        r_b_cross_write = client.post(
            "/api/v1/scope3/entries",
            json={
                "property_id": "prop-hotel-a",
                "category": "waste",
                "period": "2026-10-01",
                "waste_stream": "plastic",
                "disposal_route": "recycling",
                "weight_kg": 30,
            },
        )
        assert r_b_cross_write.status_code == 403

        # 5. Hotel B rep attempts cross-property read for prop-hotel-a -> 403
        r_b_cross_read = client.get("/api/v1/scope3/entries?property_id=prop-hotel-a")
        assert r_b_cross_read.status_code == 403

        # 6. Hotel B rep reads WITHOUT property_id filter -> sees ONLY prop-hotel-b
        r_b_unfiltered = client.get("/api/v1/scope3/entries")
        assert r_b_unfiltered.status_code == 200
        b_rows = r_b_unfiltered.json()
        assert len(b_rows) == 1
        assert all(row["property_id"] == "prop-hotel-b" for row in b_rows)

        # 7. Switch back to Hotel A rep: unfiltered read sees ONLY prop-hotel-a, cross-read -> 403
        active_auth["ctx"] = hotel_a_rep
        r_a_unfiltered = client.get("/api/v1/scope3/entries")
        assert r_a_unfiltered.status_code == 200
        a_rows = r_a_unfiltered.json()
        assert len(a_rows) == 1
        assert all(row["property_id"] == "prop-hotel-a" for row in a_rows)
        assert client.get("/api/v1/scope3/entries?property_id=prop-hotel-b").status_code == 403

        # 8. Multi-property manager sees both A & B when unfiltered, but is denied prop-hotel-c
        active_auth["ctx"] = regional_mgr
        r_mgr_all = client.get("/api/v1/scope3/entries")
        assert r_mgr_all.status_code == 200
        assert {row["property_id"] for row in r_mgr_all.json()} == {
            "prop-hotel-a",
            "prop-hotel-b",
        }
        assert client.get("/api/v1/scope3/entries?property_id=prop-hotel-c").status_code == 403
        assert (
            client.post(
                "/api/v1/scope3/entries",
                json={
                    "property_id": "prop-hotel-c",
                    "category": "laundry",
                    "period": "2026-10-01",
                    "linen_weight_kg": 40,
                    "vendor_name": "Test Laundry",
                },
            ).status_code
            == 403
        )
    finally:
        app.dependency_overrides.clear()


def test_scope3_fail_closed_rejects_anonymous_requests_without_auth_override(monkeypatch):
    """Default TestClient with NO auth override must fail closed (401) on GET and POST."""
    monkeypatch.delenv(SCOPE3_DEMO_MODE_ENV, raising=False)
    monkeypatch.delenv(SCOPE3_DEMO_PROPERTY_ID_ENV, raising=False)

    repo = InMemoryScope3Repository()
    app.dependency_overrides.clear()
    app.dependency_overrides[get_scope3_repository] = lambda: repo
    client = TestClient(app)

    try:
        # Anonymous GET (unfiltered & filtered) -> 401
        r_get_all = client.get("/api/v1/scope3/entries")
        assert r_get_all.status_code == 401

        r_get_prop = client.get("/api/v1/scope3/entries?property_id=prop-cinnamon-wild-yala")
        assert r_get_prop.status_code == 401

        # Anonymous POST (with and without property_id) -> 401
        r_post_with_prop = client.post(
            "/api/v1/scope3/entries",
            json={
                "property_id": "prop-cinnamon-wild-yala",
                "category": "food",
                "period": "2026-10-01",
                "food_category_id": 1,
                "quantity_kg": 25,
            },
        )
        assert r_post_with_prop.status_code == 401

        r_post_no_prop = client.post(
            "/api/v1/scope3/entries",
            json={
                "category": "food",
                "period": "2026-10-01",
                "food_category_id": 1,
                "quantity_kg": 25,
            },
        )
        assert r_post_no_prop.status_code == 401

        # Zero rows persisted on rejected anonymous writes
        assert repo.list_entries() == []
    finally:
        app.dependency_overrides.clear()


def test_scope3_fail_closed_rejects_blank_malformed_or_unverified_headers(monkeypatch):
    """Blank, malformed, or spoofed client identity headers must fail closed with 401."""
    monkeypatch.delenv(SCOPE3_DEMO_MODE_ENV, raising=False)
    monkeypatch.delenv(SCOPE3_DEMO_PROPERTY_ID_ENV, raising=False)

    repo = InMemoryScope3Repository()
    app.dependency_overrides.clear()
    app.dependency_overrides[get_scope3_repository] = lambda: repo
    client = TestClient(app)

    bad_header_sets = [
        {"Authorization": ""},
        {"Authorization": "   "},
        {"Authorization": "Bearer "},
        {"Authorization": "Basic dXNlcjpwYXNz"},
        {"Authorization": "Bearer unverified-token"},
        {"X-User-Id": "   "},
        {"X-User-Id": "spoofed-admin"},
        {"X-Property-Memberships": "prop-hotel-a"},
        {"X-Property-Id": "prop-hotel-a"},
    ]

    try:
        for headers in bad_header_sets:
            assert client.get("/api/v1/scope3/entries", headers=headers).status_code == 401
            assert (
                client.post(
                    "/api/v1/scope3/entries",
                    headers=headers,
                    json={
                        "property_id": "prop-hotel-a",
                        "category": "food",
                        "period": "2026-10-01",
                        "food_category_id": 1,
                        "quantity_kg": 10,
                    },
                ).status_code
                == 401
            )

        # Even if explicit demo mode is turned on, malformed/unverified auth headers fail closed
        monkeypatch.setenv(SCOPE3_DEMO_MODE_ENV, "true")
        monkeypatch.setenv(SCOPE3_DEMO_PROPERTY_ID_ENV, "prop-demo-only")
        for headers in bad_header_sets:
            assert client.get("/api/v1/scope3/entries", headers=headers).status_code == 401
    finally:
        app.dependency_overrides.clear()


def test_scope3_explicit_demo_mode_off_by_default_and_strictly_scoped(monkeypatch):
    """Demo mode cannot be triggered accidentally and enforces property isolation when enabled."""
    repo = InMemoryScope3Repository()
    app.dependency_overrides.clear()
    app.dependency_overrides[get_scope3_repository] = lambda: repo
    client = TestClient(app)

    try:
        # Non-'true' values must NOT activate demo mode
        for non_true in ("", "0", "1", "yes", "false"):
            monkeypatch.setenv(SCOPE3_DEMO_MODE_ENV, non_true)
            monkeypatch.setenv(SCOPE3_DEMO_PROPERTY_ID_ENV, "prop-demo-only")
            assert client.get("/api/v1/scope3/entries").status_code == 401

        # 'true' without SCOPE3_DEMO_PROPERTY_ID must STILL fail closed
        monkeypatch.setenv(SCOPE3_DEMO_MODE_ENV, "true")
        monkeypatch.delenv(SCOPE3_DEMO_PROPERTY_ID_ENV, raising=False)
        assert client.get("/api/v1/scope3/entries").status_code == 401

        # Explicit 'true' + configured property allows ONLY that single property
        monkeypatch.setenv(SCOPE3_DEMO_PROPERTY_ID_ENV, "prop-demo-only")
        r_ok = client.post(
            "/api/v1/scope3/entries",
            json={
                "property_id": "prop-demo-only",
                "category": "food",
                "period": "2026-10-01",
                "food_category_id": 1,
                "quantity_kg": 15,
            },
        )
        assert r_ok.status_code == 201
        assert client.get("/api/v1/scope3/entries").status_code == 200
        assert client.get("/api/v1/scope3/entries?property_id=prop-other").status_code == 403
    finally:
        app.dependency_overrides.clear()


def test_scope3_edge_case_validations_return_403_or_422_never_500():
    """Whitespace property IDs, malformed periods, missing multi-property IDs, and NaN/inf inputs fail cleanly."""
    repo = InMemoryScope3Repository()
    multi_auth = _make_auth("usr-multi", "manager", ["prop-hotel-a", "prop-hotel-b"])
    empty_auth = _make_auth("usr-none", "representative", [])
    active_auth = {"ctx": multi_auth}

    app.dependency_overrides[get_scope3_repository] = lambda: repo
    app.dependency_overrides[get_scope3_auth_context] = lambda: active_auth["ctx"]
    client = TestClient(app)

    try:
        # Blank/whitespace property_id filter -> 422
        assert client.get("/api/v1/scope3/entries?property_id=%20%20%20").status_code == 422

        # Blank/invalid period filter -> 422
        assert client.get("/api/v1/scope3/entries?period=%20%20").status_code == 422
        assert client.get("/api/v1/scope3/entries?period=not-a-period").status_code == 422

        # Blank/whitespace property_id in POST body -> 422
        assert (
            client.post(
                "/api/v1/scope3/entries",
                json={
                    "property_id": "   ",
                    "category": "food",
                    "period": "2026-10-01",
                    "food_category_id": 1,
                    "quantity_kg": 20,
                },
            ).status_code
            == 422
        )

        # Multi-property user omitting property_id on POST -> 422
        assert (
            client.post(
                "/api/v1/scope3/entries",
                json={
                    "category": "food",
                    "period": "2026-10-01",
                    "food_category_id": 1,
                    "quantity_kg": 20,
                },
            ).status_code
            == 422
        )

        # Authenticated user with zero property memberships -> 403 on GET & POST
        active_auth["ctx"] = empty_auth
        assert client.get("/api/v1/scope3/entries").status_code == 403
        assert (
            client.post(
                "/api/v1/scope3/entries",
                json={
                    "property_id": "prop-hotel-a",
                    "category": "food",
                    "period": "2026-10-01",
                    "food_category_id": 1,
                    "quantity_kg": 20,
                },
            ).status_code
            == 403
        )

        # Repository-level NaN / Infinity rejection -> Scope3ValidationError (mapped to 422)
        with pytest.raises(Scope3ValidationError):
            repo.create_entry(
                Scope3EntryCreate(
                    property_id="prop-hotel-a",
                    category=Scope3Category.FOOD,
                    period=date(2026, 10, 1),
                    food_category_id=1,
                    quantity_kg=float("nan"),
                ),
                authorized_property_id="prop-hotel-a",
            )
        with pytest.raises(Scope3ValidationError):
            repo.create_entry(
                Scope3EntryCreate(
                    property_id="prop-hotel-a",
                    category=Scope3Category.FOOD,
                    period=date(2026, 10, 1),
                    food_category_id=1,
                    quantity_kg=float("inf"),
                ),
                authorized_property_id="prop-hotel-a",
            )
    finally:
        app.dependency_overrides.clear()


def test_scope3_operation_id_idempotency_intentional_duplicates_and_property_isolation():
    """Verify (property_id, operation_id) deduplication without blocking intentional identical submissions."""
    repo = InMemoryScope3Repository()
    hotel_a = _make_auth("usr-hotel-a", "representative", ["prop-hotel-a"])
    hotel_b = _make_auth("usr-hotel-b", "representative", ["prop-hotel-b"])
    active_auth = {"ctx": hotel_a}

    app.dependency_overrides[get_scope3_repository] = lambda: repo
    app.dependency_overrides[get_scope3_auth_context] = lambda: active_auth["ctx"]
    client = TestClient(app)

    laundry_base = {
        "property_id": "prop-hotel-a",
        "category": "laundry",
        "period": "2026-10-01",
        "linen_weight_kg": 10.0,
        "vendor_name": "Southern Linen Care",
    }

    try:
        # 1. Replay of the SAME 10 kg laundry submission with the SAME operation_id -> 1 row, 10 kg total
        r1 = client.post(
            "/api/v1/scope3/entries",
            headers={"Idempotency-Key": "op-laundry-001"},
            json={**laundry_base, "operation_id": "op-laundry-001"},
        )
        assert r1.status_code == 201
        first_entry = r1.json()
        assert first_entry["operation_id"] == "op-laundry-001"
        assert first_entry["quantity"] == 10.0

        r1_replay = client.post(
            "/api/v1/scope3/entries",
            headers={"Idempotency-Key": "op-laundry-001"},
            json={**laundry_base, "operation_id": "op-laundry-001"},
        )
        assert r1_replay.status_code == 201
        replayed_entry = r1_replay.json()
        assert replayed_entry["id"] == first_entry["id"]

        rows_after_replay = client.get("/api/v1/scope3/entries").json()
        assert len(rows_after_replay) == 1
        assert sum(r["quantity"] for r in rows_after_replay) == 10.0

        # 2. Second INTENTIONAL 10 kg laundry submission with a DISTINCT operation_id -> 2 rows, 20 kg total
        r2 = client.post(
            "/api/v1/scope3/entries",
            headers={"Idempotency-Key": "op-laundry-002"},
            json={**laundry_base, "operation_id": "op-laundry-002"},
        )
        assert r2.status_code == 201
        assert r2.json()["id"] != first_entry["id"]

        rows_after_second = client.get("/api/v1/scope3/entries").json()
        assert len(rows_after_second) == 2
        assert sum(r["quantity"] for r in rows_after_second) == 20.0

        # 3. Cross-property isolation: Property B uses the SAME operation_id ('op-laundry-001') -> no collision!
        active_auth["ctx"] = hotel_b
        r_b = client.post(
            "/api/v1/scope3/entries",
            headers={"Idempotency-Key": "op-laundry-001"},
            json={
                **laundry_base,
                "property_id": "prop-hotel-b",
                "operation_id": "op-laundry-001",
            },
        )
        assert r_b.status_code == 201
        assert r_b.json()["property_id"] == "prop-hotel-b"
        assert r_b.json()["id"] != first_entry["id"]

        b_rows = client.get("/api/v1/scope3/entries").json()
        assert len(b_rows) == 1
        assert b_rows[0]["quantity"] == 10.0

        # 4. Blank/whitespace operation_id or mismatched Idempotency-Key header -> 422
        assert (
            client.post(
                "/api/v1/scope3/entries",
                json={**laundry_base, "property_id": "prop-hotel-b", "operation_id": "   "},
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/v1/scope3/entries",
                headers={"Idempotency-Key": "   "},
                json={**laundry_base, "property_id": "prop-hotel-b"},
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/v1/scope3/entries",
                headers={"Idempotency-Key": "op-header-diff"},
                json={
                    **laundry_base,
                    "property_id": "prop-hotel-b",
                    "operation_id": "op-body-diff",
                },
            ).status_code
            == 422
        )
    finally:
        app.dependency_overrides.clear()


def test_scope3_idempotency_conflict_rejects_mismatched_payload_with_409():
    """Reusing an operation_id with a different payload must fail with 409 without mutating stored data."""
    repo = InMemoryScope3Repository()
    auth = _make_auth("usr-hotel-a", "representative", ["prop-hotel-a"])

    app.dependency_overrides[get_scope3_repository] = lambda: repo
    app.dependency_overrides[get_scope3_auth_context] = lambda: auth
    client = TestClient(app)

    base_payload = {
        "property_id": "prop-hotel-a",
        "category": "laundry",
        "period": "2026-10-01",
        "linen_weight_kg": 10,
        "vendor_name": "Southern Linen Care",
    }

    try:
        # 1. Initial 10 kg submission with operation key -> 201 Created
        r_first = client.post(
            "/api/v1/scope3/entries",
            headers={"Idempotency-Key": "op-conflict-001"},
            json={**base_payload, "operation_id": "op-conflict-001"},
        )
        assert r_first.status_code == 201, r_first.text
        first_entry = r_first.json()
        assert first_entry["quantity"] == 10.0

        # 2. Retry with the SAME key and equivalent normalized 10 kg payload
        #    (different number formatting 10.0, whitespace/casing, explicit null optional field) -> existing entry, 10 kg total
        r_retry = client.post(
            "/api/v1/scope3/entries",
            headers={"Idempotency-Key": "op-conflict-001"},
            json={
                "vendor_name": "  southern   linen care  ",
                "linen_weight_kg": 10.0,
                "notes": "   ",
                "submission_id": None,
                "period": "2026-10-01",
                "category": "laundry",
                "property_id": "prop-hotel-a",
                "operation_id": "op-conflict-001",
            },
        )
        assert r_retry.status_code == 201, r_retry.text
        assert r_retry.json()["id"] == first_entry["id"]

        rows_after_retry = client.get("/api/v1/scope3/entries").json()
        assert len(rows_after_retry) == 1
        assert sum(r["quantity"] for r in rows_after_retry) == 10.0

        # 3. Same key with DIFFERENT payload (20 kg) -> HTTP 409 Conflict; stored entry & total remain strictly 10 kg
        r_conflict = client.post(
            "/api/v1/scope3/entries",
            headers={"Idempotency-Key": "op-conflict-001"},
            json={
                **base_payload,
                "linen_weight_kg": 20,
                "operation_id": "op-conflict-001",
            },
        )
        assert r_conflict.status_code == 409, r_conflict.text
        assert "idempotency conflict" in r_conflict.json()["detail"].lower()

        # Verify repository raises Scope3IdempotencyConflictError directly too
        with pytest.raises(Scope3IdempotencyConflictError):
            repo.create_entry(
                Scope3EntryCreate(
                    property_id="prop-hotel-a",
                    operation_id="op-conflict-001",
                    category=Scope3Category.LAUNDRY,
                    period=date(2026, 10, 1),
                    linen_weight_kg=20.0,
                    vendor_name="Southern Linen Care",
                ),
                authorized_property_id="prop-hotel-a",
            )

        rows_after_conflict = client.get("/api/v1/scope3/entries").json()
        assert len(rows_after_conflict) == 1
        assert rows_after_conflict[0]["id"] == first_entry["id"]
        assert rows_after_conflict[0]["quantity"] == 10.0
        assert sum(r["quantity"] for r in rows_after_conflict) == 10.0

        # 4. Different key with 20 kg -> succeeds normally and updates total to 30 kg
        r_distinct = client.post(
            "/api/v1/scope3/entries",
            headers={"Idempotency-Key": "op-conflict-002"},
            json={
                **base_payload,
                "linen_weight_kg": 20,
                "operation_id": "op-conflict-002",
            },
        )
        assert r_distinct.status_code == 201, r_distinct.text
        assert r_distinct.json()["id"] != first_entry["id"]
        assert r_distinct.json()["quantity"] == 20.0

        rows_after_distinct = client.get("/api/v1/scope3/entries").json()
        assert len(rows_after_distinct) == 2
        assert sum(r["quantity"] for r in rows_after_distinct) == 30.0
    finally:
        app.dependency_overrides.clear()
