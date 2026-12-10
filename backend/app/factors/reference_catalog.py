"""Source-backed reference candidates, never automatically approved or inserted."""
from datetime import date
from decimal import Decimal

from app.factors.schemas import FactorCreate

SLSEA_2022 = "https://energy.gov.lk/images/energy-balance/energy-balance-2022.pdf#page=118"
SLSEA_2023 = "https://www.energy.gov.lk/images/energy-balance/energy-balance-2023.pdf#page=116"
IPCC_COMBUSTION = "https://archive.ipcc-nggip.iges.or.jp/public/2006gl/pdf/2_Volume2/V2_2_Ch2_Stationary_Combustion.pdf#page=20"
IPCC_GWP = "https://www.ipcc.ch/report/ar6/wg3/downloads/report/IPCC_AR6_WGIII_Annex-II.pdf#page=11"
IPCC_NCV = "https://www.ipcc-nggip.iges.or.jp/public/2006gl/pdf/2_Volume2/V2_1_Ch1_Introduction.pdf"

GRID_YEARS = (
    (2019, "0.5625", SLSEA_2022, 2022),
    (2020, "0.5309", SLSEA_2023, 2023),
    (2021, "0.4357", SLSEA_2023, 2023),
    (2022, "0.4173", SLSEA_2023, 2023),
    (2023, "0.4242", SLSEA_2023, 2023),
)
# kg gas per TJ (net calorific basis), IPCC 2006 Vol 2 Ch 2 Table 2.4.
FUELS = (
    ("DIESEL", "Diesel", "74100", "10", "0.6"),
    ("PETROL", "Petrol", "69300", "10", "0.6"),
    ("LPG", "LPG", "63100", "5", "0.1"),
    ("KEROSENE", "Kerosene", "71900", "10", "0.6"),
)


def stationary_factor(co2: str, ch4: str, n2o: str) -> Decimal:
    # AR6 WGIII Annex II Table 9: fossil-combustion CH4=27, N2O=273.
    # 1 TJ = 1,000,000 MJ.
    return (Decimal(co2) + Decimal(ch4)*27 + Decimal(n2o)*273) / Decimal("1000000")


def get_reference_catalog() -> list[FactorCreate]:
    candidates = []
    for version, (year, value, url, publication_year) in enumerate(GRID_YEARS, 1):
        candidates.append(FactorCreate(
            factor_code="SLSEA_GRID_AEF_CO2", factor_name=f"Sri Lanka grid {year} (CO2 only)",
            scope=2, category="electricity", activity_unit="kWh", factor_unit="kgCO2e/kWh",
            factor_value=value, version=version, valid_from=date(year, 1, 1), valid_to=date(year, 12, 31),
            source_name=f"SLSEA Sri Lanka Energy Balance {publication_year}",
            source_reference=f"{url} | Table 9.1, {year} AEF. Published kg CO2/kWh; CO2 contribution to CO2e (GWP=1), excludes unreported other gases. Historical year only; not combined margin.",
        ))

    for code, name, co2, ch4, n2o in FUELS:
        value = stationary_factor(co2, ch4, n2o)
        reference = (
            f"{IPCC_COMBUSTION} | Table 2.4, kg gas/TJ (NCV): CO2={co2}, CH4={ch4}, N2O={n2o}. "
            f"{IPCC_GWP} | Table 9, AR6 GWP100: 1, 27 (combustion), 273. "
            "International default, commercial stationary combustion only; not vehicle fuel. Check local applicability and reporting methodology."
        )
        fields = dict(
            factor_code=f"IPCC_STATIONARY_{code}_AR6", factor_name=f"{name} - stationary (IPCC default)",
            scope=1, category=code.lower(), activity_unit="MJ", factor_unit="kgCO2e/MJ",
            factor_value=value, version=1, source_name="IPCC 2006 / AR6 GWP100", source_reference=reference,
        )
        candidates.append(FactorCreate(**fields))
        if code == "LPG":
            # Alternative input basis: IPCC Vol 2 Ch 1 Table 1.2, LPG NCV 47.3 MJ/kg.
            candidates.append(FactorCreate(**{
                **fields, "factor_code": "IPCC_STATIONARY_LPG_KG_AR6",
                "factor_name": "LPG cylinder mass - stationary (IPCC default)",
                "activity_unit": "kg", "factor_unit": "kgCO2e/kg",
                "factor_value": (value * Decimal("47.3")).quantize(Decimal("0.00000001")),
                "source_reference": reference + f" {IPCC_NCV} | Table 1.2: 47.3 MJ/kg. Alternative to MJ basis; do not count both.",
            }))
    return candidates
