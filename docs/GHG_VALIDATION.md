# GHG engine – TTVC regression validation

## Reference and method

Reference: the supplied **RE Tool-Data Entry and Display.xlsm** (TTVC RE Tool).
The original workbook is not modified or included in this repository. Its
general/"Other" example factors are not an official Sri Lankan factor library.
Most main footprint activity cells were blank, so the unit tests use deliberately
nonzero synthetic activities and independently evaluate the referenced workbook
formula with the workbook's cached factor. The separate laundry model uses
its existing example activities and compares against its cached nonzero results.

The workbook expresses energy and waste totals in tonnes CO2e. The service
returns kg CO2e. Factors used by tests are rounded to eight decimal places in
kg CO2e per activity unit to match the existing factor database precision.
No factors are inserted or approved in any database.

| Scope | Case | Activity entered | Factor kg CO2e per unit | Workbook-method kg CO2e |
|---|---|---|---|---:|
| 1 | Diesel | 1 MWh | 0.07406667 / MJ | 266.640000 |
| 1 | LPG | 1 GJ | 0.06306667 / MJ | 63.066667 |
| 2 | Grid electricity (Other) | 200 kWh | 0.15898611 / MJ | 114.470000 |
| 3 | Waste (Other) | 500 kg | 194.35681126 / tonne | 97.178406 |
| 3 | Beef purchases | 10 kg | 31.98841092 / kg | 319.884109 |
| 3 | Laundry transport (old vehicle) | 1,300 km | 0.18370651 / km | 238.818462 |
| 3 | Laundry washing (old machine) | 382.7394166666666 kWh | 0.71781327 / kWh | 274.735431 |
| 3 | Laundry drying (old machine) | 479.4078947368422 kWh | 0.71781327 / kWh | 344.125348 |

## Source trace

- Diesel: GHG Footprint F8/G8, GHG Factor conversion I6, assumptions B30.
- LPG: GHG Footprint F10/G10, GHG Factor conversion I8.
- Grid: GHG Footprint G12/G15, GHG Factor conversion I3, Conversion Tables G11 (200 kWh = 720 MJ). This is the general factor, not Sri Lanka.
- Waste: GHG Footprint F21/G21, assumptions D67; input in metric tonnes.
- Beef: Food GHG Footprint - purchase E4/G4; kg CO2e/kg.
- Laundry: Outsource of Laundry B5:B12, G81/C61, G113/C101. Washing and
  drying use 0.5843 kg CO2/kWh divided by (1 - 0.186) per the workbook example.
  Laundry transport uses the example 13 km round trip × 100 annual trips.
  The separate old-vehicle/machine laundry total is 857.679240 kg CO2e.
  It is not included in the workbook's main GHG Footprint G23 total.

## Reproducible checks

From backend:

    python -m unittest discover -s tests -p test_ttvc_regression.py -v
    python -m unittest discover -s tests -p test_ghg_service.py -v

Each nonzero case must satisfy absolute relative error <= 1%. The fixture
checks individual lines, grouped scope totals (excluding the separate
laundry model) and the laundry example total. Other service tests check
unit conversions, missing approved factor, reporting date/version trace,
zero, negative and dimension-incompatible inputs.

This validates the line-calculation engine against selected workbook formulas,
not a complete recalculation of the Excel workbook or an integrated hotel
annual inventory. Water supply/treatment, other waste routes, local official
factors, actual hotel data, and the team data-capture/aggregation flow require
their own source-backed acceptance tests.
