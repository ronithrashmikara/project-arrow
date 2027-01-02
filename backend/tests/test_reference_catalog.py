import unittest
from decimal import Decimal

from app.factors.reference_catalog import get_reference_catalog, stationary_factor
from app.ghg.schemas import EmissionCalculationRequest
from app.ghg.service import EmissionsService


class ReferenceCatalogTests(unittest.TestCase):
    def test_candidates_are_unique_drafts_and_traceable(self):
        candidates = get_reference_catalog()
        self.assertEqual(len(candidates), 10)
        self.assertEqual(len({(f.factor_code, f.version) for f in candidates}), len(candidates))
        for factor in candidates:
            with self.subTest(code=factor.factor_code, version=factor.version):
                self.assertEqual(factor.status, "DRAFT")
                self.assertIn("https://", factor.source_reference)
                self.assertEqual(factor.factor_unit, "kgCO2e/" + factor.activity_unit)

    def test_grid_years_and_calculation(self):
        grid = [f for f in get_reference_catalog() if f.factor_code == "SLSEA_GRID_AEF_CO2"]
        self.assertEqual([f.factor_value for f in grid], list(map(Decimal, ["0.5625", "0.5309", "0.4357", "0.4173", "0.4242"])))
        for factor in grid:
            self.assertEqual(factor.valid_from.year, factor.valid_to.year)
            self.assertEqual((factor.valid_from.month, factor.valid_from.day), (1, 1))
            self.assertEqual((factor.valid_to.month, factor.valid_to.day), (12, 31))
            self.assertIn("CO2 only", factor.factor_name)
        # Test arithmetic only; actual catalog factors remain drafts.
        service = EmissionsService(lambda *_: grid[-1].model_dump())
        result = service.calculate(EmissionCalculationRequest(activity_value="100", activity_unit="kWh",
            factor_code=grid[-1].factor_code, reporting_date="2023-12-01"))
        self.assertEqual(result.emissions_kg_co2e, Decimal("42.42"))

    def test_stationary_factors_and_lpg_mass(self):
        by_code = {f.factor_code: f for f in get_reference_catalog() if f.scope == 1}
        self.assertEqual(stationary_factor("74100", "10", "0.6"), Decimal("0.0745338"))
        self.assertEqual(by_code["IPCC_STATIONARY_LPG_AR6"].factor_value, Decimal("0.0632623"))
        self.assertEqual(by_code["IPCC_STATIONARY_LPG_KG_AR6"].factor_value,
            Decimal("0.0632623") * Decimal("47.3"))
        for factor in by_code.values():
            self.assertIn("stationary combustion only", factor.source_reference)
