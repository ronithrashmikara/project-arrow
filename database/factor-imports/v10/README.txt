Project Arrow - V10 additional emission factor candidates
177 source-backed candidates; source values reviewed, NOT approved inventory factors.
58 fuel, 4 LPG, 4 diesel, 3 petrol, 3 kerosene, 56 electricity, 32 waste,
10 water, 5 food, 2 laundry. No synthetic data or classifier changes.

Primary source catalogue: NZ Ministry for the Environment (2026),
https://measuringemissionsguide.environment.govt.nz/3_fuels.html (3.2, 3.3),
https://measuringemissionsguide.environment.govt.nz/5_purchased_energy.html (5.2, 5.3),
https://measuringemissionsguide.environment.govt.nz/9_water.html (9.2-9.4),
https://measuringemissionsguide.environment.govt.nz/10_materials_waste.html (10.3-10.6).
US EPA 2025 GHG Hub: https://www.epa.gov/system/files/documents/2025-01/ghg-emission-factors-hub-2025.pdf
Table 1 fossil stationary HHV energy conversion: kgCO2 + 28*kgCH4 + 265*kgN2O,
divided by 1055.05585262 MJ/mmBtu. Table 6 total output eGRID2023 regional
electricity factors: lb CO2e/MWh * 0.45359237/1000. AR5 GWP. No marginal rates.
Do not apply US/NZ geographically specific factors to Sri Lanka without review.
Heat basis and sector are part of the factor; do not use HHV with NCV activity.
Annual and quarterly electricity factors are alternatives, not additive.
NZ historical grid factors limited to stated reporting period, no invented
2026 electricity value. Excludes inert zero rows and biomass (requires
separate biogenic accounting). Industrial water units identify the specific
production activity; not simply cubic metres wastewater. Scope 3 wastewater
or laundry rows are for purchased services only, not owned assets.
Sri Lankan local food case studies: pineapple conventional/organic (Gampaha),
paddy field study (Mahaweli H), historical FAO fat/protein-corrected milk,
and gate-to-gate embodied energy black tea manufacturing. These are not
universal product lifecycle factors. Two laundry source benchmarks, UK
hospital per item and Greece Aquila 2024 hotel-specific operator estimate.
All individual sources, functional units and boundary notes are in CSV.
Review and approve using normal Factor Manager authorization later.

Run from this extracted folder in PowerShell; backup database first:
psql -X -h 127.0.0.1 -p 5432 -U postgres -d project_arrow_db -v apply=false -f ".\Import-V10-Factors.sql"
psql -X -h 127.0.0.1 -p 5432 -U postgres -d project_arrow_db -v apply=true -f ".\Import-V10-Factors.sql"
psql -X -h 127.0.0.1 -p 5432 -U postgres -d project_arrow_db -f ".\Verify-V10-Factors.sql"

Preview is read-only at completion (ROLLBACK). Apply INSERTs DRAFT only,
exact existing keys with identical metadata skip, conflicting keys abort,
numeric electricity/diesel/waste overlaps conservatively skip for review.
No prior approved record is changed; snapshot comparison verifies on commit.
Expected 0-177 new records depending on the live DB. Checks against earlier
available CSV keys found no duplicate keys. Not a global semantic dedup claim.
CSV structure validated; PostgreSQL SQL adapted from prior successful
import but not live-tested here. No access to user's Windows DB or Git remote.
Do not commit credentials, backups, or model artifacts with this package.
