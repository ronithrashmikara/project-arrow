"""Unit and FastAPI TestClient tests for LPG Cylinder Entry & TTVC Excel Import."""

from fastapi.testclient import TestClient

from app.api.v1.lpg_ttvc import (
    AuthenticatedPropertyContext,
    get_lpg_ttvc_auth_context,
    get_lpg_ttvc_repository,
)
from app.lpg_ttvc.repository import InMemoryLpgTtvcRepository, normalize_period_string
from app.main import app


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


def test_lpg_entries_crud_and_filters():
    repo = InMemoryLpgTtvcRepository()
    auth = _make_auth("usr-multi", "manager", ["prop-yala", "prop-galle"])
    app.dependency_overrides[get_lpg_ttvc_repository] = lambda: repo
    app.dependency_overrides[get_lpg_ttvc_auth_context] = lambda: auth
    client = TestClient(app)

    try:
        # 1. Standard 37.5 kg commercial cylinders
        r1 = client.post(
            "/api/v1/lpg/entries",
            json={
                "property_id": "prop-yala",
                "period": "2026-10-01",
                "cylinder_size_kg": 37.5,
                "cylinder_count": 6,
                "supplier": "Litro Gas Commercial",
                "cost_lkr": 74500,
                "invoice_ref": "INV-LPG-1001",
                "recorded_by": "Chef Ruwan",
            },
        )
        assert r1.status_code == 201
        b1 = r1.json()
        assert b1["total_weight_kg"] == 225.0
        assert b1["cylinder_count"] == 6
        assert b1["unit"] == "kg"

        # 2. Custom size in another billing month
        r2 = client.post(
            "/api/v1/lpg/entries",
            json={
                "property_id": "prop-yala",
                "period": "2026-11-01",
                "cylinder_size_kg": 12.5,
                "cylinder_count": 4,
                "supplier": "LAUGFS Gas",
                "cost_lkr": 15200,
            },
        )
        assert r2.status_code == 201
        assert r2.json()["total_weight_kg"] == 50.0

        # 3. Different authorized property
        r3 = client.post(
            "/api/v1/lpg/entries",
            json={
                "property_id": "prop-galle",
                "period": "2026-11-01",
                "cylinder_size_kg": 5,
                "cylinder_count": 2,
            },
        )
        assert r3.status_code == 201
        assert r3.json()["total_weight_kg"] == 10.0

        # Filter by property_id
        list_yala = client.get("/api/v1/lpg/entries?property_id=prop-yala")
        assert list_yala.status_code == 200
        assert len(list_yala.json()) == 2
        assert list_yala.json()[0]["period"] == "2026-11-01"

        # Filter by property_id + period
        list_oct = client.get("/api/v1/lpg/entries?property_id=prop-yala&period=2026-10")
        assert list_oct.status_code == 200
        assert len(list_oct.json()) == 1
        assert list_oct.json()[0]["invoice_ref"] == "INV-LPG-1001"
    finally:
        app.dependency_overrides.clear()


def test_lpg_validation_rejections():
    repo = InMemoryLpgTtvcRepository()
    auth = _make_auth("usr-yala", "representative", ["prop-yala"])
    app.dependency_overrides[get_lpg_ttvc_repository] = lambda: repo
    app.dependency_overrides[get_lpg_ttvc_auth_context] = lambda: auth
    client = TestClient(app)

    try:
        # Zero cylinder count
        res = client.post(
            "/api/v1/lpg/entries",
            json={
                "property_id": "prop-yala",
                "period": "2026-10-01",
                "cylinder_size_kg": 12.5,
                "cylinder_count": 0,
            },
        )
        assert res.status_code == 422

        # Negative cylinder size
        res = client.post(
            "/api/v1/lpg/entries",
            json={
                "property_id": "prop-yala",
                "period": "2026-10-01",
                "cylinder_size_kg": -12.5,
                "cylinder_count": 2,
            },
        )
        assert res.status_code == 422

        # Negative LKR cost
        res = client.post(
            "/api/v1/lpg/entries",
            json={
                "property_id": "prop-yala",
                "period": "2026-10-01",
                "cylinder_size_kg": 37.5,
                "cylinder_count": 2,
                "cost_lkr": -500,
            },
        )
        assert res.status_code == 422
    finally:
        app.dependency_overrides.clear()


def test_ttvc_validate_flags_errors_and_duplicates():
    repo = InMemoryLpgTtvcRepository()
    auth = _make_auth("usr-luna", "representative", ["prop-luna"])
    app.dependency_overrides[get_lpg_ttvc_repository] = lambda: repo
    app.dependency_overrides[get_lpg_ttvc_auth_context] = lambda: auth
    client = TestClient(app)

    try:
        assert normalize_period_string("2025-04") == "2025-04"
        assert normalize_period_string("2025 Jul") == "2025-07"
        assert normalize_period_string("2025-13") is None

        res = client.post(
            "/api/v1/ttvc/validate",
            json={
                "property_id": "prop-luna",
                "file_name": "ttvc_2025.csv",
                "headers": ["Period", "Category", "Quantity", "Unit", "Cost_LKR"],
                "is_matrix_format": False,
                "rows": [
                    # Row 2: valid
                    {
                        "row_number": 2,
                        "period": "2025-04",
                        "category": "Utilities · Electricity",
                        "quantity": 1854,
                        "unit": "kWh",
                        "cost_lkr": 98500,
                    },
                    # Row 3: invalid billing month
                    {
                        "row_number": 3,
                        "period": "2025-14",
                        "category": "Fuel · Diesel",
                        "quantity": 50,
                        "unit": "Litres",
                    },
                    # Row 4: non-numeric quantity
                    {
                        "row_number": 4,
                        "period": "2025-05",
                        "category": "LPG · Kitchen",
                        "quantity": "not-a-number",
                        "unit": "kg",
                    },
                    # Row 5: negative quantity & negative cost
                    {
                        "row_number": 5,
                        "period": "2025-05",
                        "category": "Utilities · Water",
                        "quantity": -25,
                        "unit": "m3",
                        "cost_lkr": -1200,
                    },
                    # Row 6: duplicate of row 2
                    {
                        "row_number": 6,
                        "period": "2025-04",
                        "category": "Utilities · Electricity",
                        "quantity": 1854,
                        "unit": "kWh",
                    },
                ],
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert body["total_rows"] == 5
        assert body["valid_count"] == 1
        assert body["invalid_count"] == 4
        assert body["missing_columns"] == []

        issues_by_row = {
            row["row_number"]: [err["code"] for err in row["errors"]]
            for row in body["invalid_rows"]
        }
        assert "invalid_period" in issues_by_row[3]
        assert "non_numeric" in issues_by_row[4]
        assert "negative_value" in issues_by_row[5]
        assert len(issues_by_row[5]) == 2  # negative quantity + negative cost
        assert "duplicate_row" in issues_by_row[6]
    finally:
        app.dependency_overrides.clear()


def test_ttvc_validate_missing_columns_and_import_valid_only():
    repo = InMemoryLpgTtvcRepository()
    auth = _make_auth("usr-luna", "representative", ["prop-luna"])
    app.dependency_overrides[get_lpg_ttvc_repository] = lambda: repo
    app.dependency_overrides[get_lpg_ttvc_auth_context] = lambda: auth
    client = TestClient(app)

    try:
        # Missing required columns on flat file
        bad_cols = client.post(
            "/api/v1/ttvc/validate",
            json={
                "property_id": "prop-luna",
                "file_name": "broken.csv",
                "headers": ["Notes", "Remarks"],
                "is_matrix_format": False,
                "rows": [{"row_number": 2, "period": "", "category": "", "quantity": ""}],
            },
        )
        assert bad_cols.status_code == 200
        assert len(bad_cols.json()["missing_columns"]) == 3

        # Commit valid rows while skipping invalid ones
        payload = {
            "property_id": "prop-luna",
            "file_name": "luna_laguna.xlsx",
            "file_hash": "a1b2c3d4e5f60718293a",
            "imported_by": "Sustainability Manager",
            "is_matrix_format": True,
            "skip_invalid": True,
            "rows": [
                {
                    "row_number": 10,
                    "period": "2025-04",
                    "property": "Luna Laguna",
                    "category": "Utilities · Electricity",
                    "quantity": 1854,
                    "unit": "kWh",
                },
                {
                    "row_number": 11,
                    "period": "2025-04",
                    "property": "Luna Laguna",
                    "category": "Fuel · Diesel",
                    "quantity": -10,
                    "unit": "Litres",
                },
            ],
        }

        imp = client.post("/api/v1/ttvc/import", json=payload)
        assert imp.status_code == 201
        imp_body = imp.json()
        assert imp_body["status"] == "completed"
        assert imp_body["rows_imported"] == 1
        assert imp_body["rows_skipped"] == 1
        assert imp_body["imported_rows"][0]["scope"] == "Scope 2"
        assert imp_body["skipped_rows"][0]["row_number"] == 11

        # Re-importing the exact same valid row should flag already_imported and return 422 (0 valid rows)
        dup_imp = client.post("/api/v1/ttvc/import", json=payload)
        assert dup_imp.status_code == 422
    finally:
        app.dependency_overrides.clear()


def test_lpg_ttvc_two_property_isolation_across_all_four_operations():
    """Verify strict property-membership authorization across list, create, validate, and import."""
    repo = InMemoryLpgTtvcRepository()
    hotel_a = _make_auth("usr-hotel-a", "hotel_a_rep", ["prop-hotel-a"])
    hotel_b = _make_auth("usr-hotel-b", "hotel_b_rep", ["prop-hotel-b"])

    active_auth = {"ctx": hotel_a}
    app.dependency_overrides[get_lpg_ttvc_repository] = lambda: repo
    app.dependency_overrides[get_lpg_ttvc_auth_context] = lambda: active_auth["ctx"]
    client = TestClient(app)

    ttvc_row = {
        "row_number": 2,
        "period": "2026-10",
        "category": "Utilities · Electricity",
        "quantity": 1500,
        "unit": "kWh",
    }

    try:
        # 1. Hotel A creates an LPG entry and imports a TTVC row on prop-hotel-a -> allowed
        assert (
            client.post(
                "/api/v1/lpg/entries",
                json={
                    "property_id": "prop-hotel-a",
                    "period": "2026-10-01",
                    "cylinder_size_kg": 37.5,
                    "cylinder_count": 3,
                },
            ).status_code
            == 201
        )
        assert (
            client.post(
                "/api/v1/ttvc/import",
                json={
                    "property_id": "prop-hotel-a",
                    "file_name": "a.csv",
                    "headers": ["Period", "Category", "Quantity", "Unit"],
                    "is_matrix_format": False,
                    "skip_invalid": True,
                    "rows": [ttvc_row],
                },
            ).status_code
            == 201
        )

        # 2. Hotel A attempts cross-property operations on prop-hotel-b -> ALL 4 return 403
        assert client.get("/api/v1/lpg/entries?property_id=prop-hotel-b").status_code == 403
        assert (
            client.post(
                "/api/v1/lpg/entries",
                json={
                    "property_id": "prop-hotel-b",
                    "period": "2026-10-01",
                    "cylinder_size_kg": 12.5,
                    "cylinder_count": 2,
                },
            ).status_code
            == 403
        )
        assert (
            client.post(
                "/api/v1/ttvc/validate",
                json={
                    "property_id": "prop-hotel-b",
                    "file_name": "b.csv",
                    "headers": ["Period", "Category", "Quantity", "Unit"],
                    "is_matrix_format": False,
                    "rows": [ttvc_row],
                },
            ).status_code
            == 403
        )
        assert (
            client.post(
                "/api/v1/ttvc/import",
                json={
                    "property_id": "prop-hotel-b",
                    "file_name": "b.csv",
                    "headers": ["Period", "Category", "Quantity", "Unit"],
                    "is_matrix_format": False,
                    "skip_invalid": True,
                    "rows": [ttvc_row],
                },
            ).status_code
            == 403
        )

        # 3. Switch to Hotel B: creates LPG entry on prop-hotel-b (property_id derived when omitted)
        active_auth["ctx"] = hotel_b
        r_b = client.post(
            "/api/v1/lpg/entries",
            json={
                "period": "2026-10-01",
                "cylinder_size_kg": 12.5,
                "cylinder_count": 5,
            },
        )
        assert r_b.status_code == 201
        assert r_b.json()["property_id"] == "prop-hotel-b"

        # 4. Hotel B unfiltered read returns ONLY prop-hotel-b entries (never prop-hotel-a)
        r_b_list = client.get("/api/v1/lpg/entries")
        assert r_b_list.status_code == 200
        b_rows = r_b_list.json()
        assert len(b_rows) == 1
        assert b_rows[0]["property_id"] == "prop-hotel-b"

        # 5. Hotel B cross-property read/validate/import against prop-hotel-a -> 403
        assert client.get("/api/v1/lpg/entries?property_id=prop-hotel-a").status_code == 403
        assert (
            client.post(
                "/api/v1/ttvc/validate",
                json={
                    "property_id": "prop-hotel-a",
                    "file_name": "a.csv",
                    "headers": ["Period", "Category", "Quantity", "Unit"],
                    "is_matrix_format": False,
                    "rows": [ttvc_row],
                },
            ).status_code
            == 403
        )
        assert (
            client.post(
                "/api/v1/ttvc/import",
                json={
                    "property_id": "prop-hotel-a",
                    "file_name": "a.csv",
                    "headers": ["Period", "Category", "Quantity", "Unit"],
                    "is_matrix_format": False,
                    "skip_invalid": True,
                    "rows": [ttvc_row],
                },
            ).status_code
            == 403
        )

        # 6. Hotel B validates the SAME TTVC row on prop-hotel-b -> valid (not leaked from Hotel A!)
        r_b_val = client.post(
            "/api/v1/ttvc/validate",
            json={
                "property_id": "prop-hotel-b",
                "file_name": "b.csv",
                "headers": ["Period", "Category", "Quantity", "Unit"],
                "is_matrix_format": False,
                "rows": [ttvc_row],
            },
        )
        assert r_b_val.status_code == 200
        assert r_b_val.json()["valid_count"] == 1
    finally:
        app.dependency_overrides.clear()
