from fastapi.testclient import TestClient

from app.api.v1.scope3 import get_scope3_repository
from app.main import app
from app.scope3.repository import InMemoryScope3Repository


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
    app.dependency_overrides[get_scope3_repository] = lambda: repo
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

        # 2. Waste haulage
        r_waste = client.post(
            "/api/v1/scope3/entries",
            json={
                "property_id": "prop-cinnamon-wild",
                "category": "waste",
                "period": "2026-10-01",
                "waste_stream": "organic",
                "disposal_route": "composting",
                "weight_kg": 180.5,
                "contractor_name": "Tissamaharama Eco Compost",
            },
        )
        assert r_waste.status_code == 201, r_waste.text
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
    app.dependency_overrides[get_scope3_repository] = lambda: repo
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
