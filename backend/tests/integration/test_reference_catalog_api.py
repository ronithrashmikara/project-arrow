import os
import unittest
from decimal import Decimal

from fastapi.testclient import TestClient

from app.main import app


@unittest.skipUnless(
    os.getenv("ARROW_TEST_DATABASE") == "1" and os.getenv("DB_NAME", "").startswith("arrow_test_"),
    "Requires an isolated arrow_test_* database.",
)
class ReferenceCatalogApiTests(unittest.TestCase):
    def test_import_draft_and_historical_reporting_period(self):
        client = TestClient(app, client=("127.0.0.1", 12345))
        response = client.get("/factors/reference-catalog")
        self.assertEqual(response.status_code, 200, response.text)
        row = next(f for f in response.json() if f["factor_code"] == "SLSEA_GRID_AEF_CO2" and f["version"] == 3)
        self.assertEqual(row["status"], "DRAFT")
        imported = client.post("/factors", json=row)
        self.assertEqual(imported.status_code, 200, imported.text)
        self.assertEqual(imported.json()["status"], "DRAFT")
        self.assertEqual(client.post("/factors", json=row).status_code, 409)
        payload = {"factor_code": row["factor_code"], "activity_value": "100",
                   "activity_unit": "kWh", "reporting_date": "2021-06-01"}
        self.assertEqual(client.post("/ghg/calculate", json=payload).status_code, 404)
        self.assertEqual(client.patch(f"/factors/{imported.json()['id']}/approve").status_code, 200)
        calculation = client.post("/ghg/calculate", json=payload)
        self.assertEqual(calculation.status_code, 200, calculation.text)
        self.assertEqual(Decimal(calculation.json()["emissions_kg_co2e"]), Decimal("43.57"))
        self.assertEqual(client.post("/ghg/calculate", json={**payload, "reporting_date": "2024-01-01"}).status_code, 404)
