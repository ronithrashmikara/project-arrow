# Source-backed factor candidates

The Admin Factors page provides ten curated candidates. They are **not** seed
records or automatically approved factors. Import the selected version, inspect
the source and methodological boundary, then approve only after team review.
Existing code/version pairs are not replaced.

## Sri Lanka electricity (Scope 2)

Sri Lanka Sustainable Energy Authority, Sri Lanka Energy Balance 2022 and 2023,
Table 9.1, *Average Emission Factor* (AEF), intended for electricity-user footprint
reporting. AEF is distinct from the combined margin used for intervention studies.

| Reporting year | AEF kg CO2/kWh | Catalog version |
|---|---:|---:|
| 2019 | 0.5625 | 1 |
| 2020 | 0.5309 | 2 |
| 2021 | 0.4357 | 3 |
| 2022 | 0.4173 | 4 |
| 2023 | 0.4242 | 5 |

- [SLSEA Energy Balance 2022, Table 9.1](https://energy.gov.lk/images/energy-balance/energy-balance-2022.pdf#page=118)
- [SLSEA Energy Balance 2023, Table 9.1](https://www.energy.gov.lk/images/energy-balance/energy-balance-2023.pdf#page=116)

The code SLSEA_GRID_AEF_CO2 is shared across all historical versions.
Validity is exactly the reporting year; do not extrapolate to 2024 or later.
These source values are CO2 only. Stored in kgCO2e/kWh to express the CO2
contribution (GWP=1), they do not account for unreported CH4/N2O. Do not
claim an all-gas Scope 2 inventory on this basis alone.

## Fuel combustion (Scope 1)

IPCC 2006 Vol 2 Ch 2 Table 2.4 provides commercial/institutional stationary
combustion factors in kg gas/TJ (net calorific basis), paired with AR6 GWP100
from WGIII Annex II Table 9 (CO2=1, fossil-combustion CH4=27, N2O=273).
Divide the weighted sum by 1,000,000 to obtain kgCO2e/MJ.

| Fuel | CO2 kg/TJ | CH4 kg/TJ | N2O kg/TJ | kgCO2e/MJ |
|---|---:|---:|---:|---:|
| Diesel | 74100 | 10 | 0.6 | 0.0745338 |
| Petrol | 69300 | 10 | 0.6 | 0.0697338 |
| LPG | 63100 | 5 | 0.1 | 0.0632623 |
| Kerosene | 71900 | 10 | 0.6 | 0.0723338 |

- [IPCC 2006 stationary combustion, Table 2.4](https://archive.ipcc-nggip.iges.or.jp/public/2006gl/pdf/2_Volume2/V2_2_Ch2_Stationary_Combustion.pdf#page=20)
- [IPCC AR6 WGIII Annex II, Table 9](https://www.ipcc.ch/report/ar6/wg3/downloads/report/IPCC_AR6_WGIII_Annex-II.pdf#page=11)
- [IPCC 2006 Vol 2 Ch 1, Table 1.2](https://www.ipcc-nggip.iges.or.jp/public/2006gl/pdf/2_Volume2/V2_1_Ch1_Introduction.pdf): LPG NCV 47.3 MJ/kg.

LPG mass alternative: 0.0632623 × 47.3 = 2.99230679 kgCO2e/kg. Use either
the mass or energy calculation for the same fuel activity, never both.
These are international defaults rather than Sri Lankan measurements.
Confirm fuel, combustion technology, NCV and reporting GWP policy before
approval. Vehicle/mobile fuels need separate appropriate factors.

## Outstanding sourcing

2024+ Sri Lankan grid factors, local waste treatment routes, food lifecycle
factors, outsourced laundry and water supply/treatment factors require
verified methodology and geography. The TTVC example values in regression
tests are not automatically promoted to the operational factor library.
