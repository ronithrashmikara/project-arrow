from fastapi.testclient import TestClient

from app.api.v1.scope3 import (
    AuthenticatedPropertyContext,
    get_scope3_auth_context,
    get_scope3_repository,
)
from app.main import app
from app.scope3.repository import InMemoryScope3Repository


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
