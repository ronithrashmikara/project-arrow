PROJECT ARROW — ADEME V23.6 REVIEW AND DRAFT IMPORT
Input: user-provided Arrow_2205_Factors_Review.zip (2,205 candidates; 3,066 live-export rows).
ADEME reference: https://www.data.gouv.fr/datasets/base-carbone-r-2?resource_id=ac6a3044-459c-4520-b85a-7e1740f7cd1f
Licence Ouverte 2.0. Source values unchanged.

216 records selected for potential Scope 3 food/raw agricultural products, DRAFT only. 1,989 retained in the reference review CSV, not inserted. Food records are not retail products or complete meals; production/geographic boundary varies. The source validity field for selected records is 24/02/2026, which is not a proven end-date or a confirmed reporting-period window. Do not infer validity. Source region is not Sri Lanka. No record is approved or claimed to be applicable to 2026-12-30. Do not use in official results until a competent review establishes applicability and dates.
Excluded 872 district heating/cooling, 406 electricity mix/technology with unverified reporting year/direct boundary, 260 GWP/process gas parameters, 176 fuels without established direct combustion boundary, 151 unsupported purchases, 123 ambiguous food/feed/industrial or boundary, 1 historical wastewater. Sri Lanka historical grid mix (source ID 15677) retained in reference-only CSV, not a current Scope 2 factor.

FILES:
Arrow_New_Factors.csv: 216 import rows, DRAFT
ADEME_2205_Reference_Review.csv: reference-only file from the original kit; omitted here.
Import-ADEME-216-DRAFT.sql: preview default; explicit apply=true inserts DRAFT only. Existing approvals preserved. Key collision with differing data or exact name/unit/value overlap under other codes causes stop. No semantic guarantee of worldwide equivalence.
Verify-ADEME.sql: read-only status/category query
Preview-Import.bat: original kit helper; omitted here. Use Import-All.ps1 in the parent folder.

POWERSHELL:
Extract ZIP to a new folder; cd there, then:
psql -X -h 127.0.0.1 -p 5432 -U postgres -d project_arrow_db -v apply=false -f ".\Import-ADEME-216-DRAFT.sql"

Review preview. Expected 216 new rows if DB matches export; if fewer, check identical keys. Backup DB before apply:
psql -X -h 127.0.0.1 -p 5432 -U postgres -d project_arrow_db -v apply=true -f ".\Import-ADEME-216-DRAFT.sql"
psql -X -h 127.0.0.1 -p 5432 -U postgres -d project_arrow_db -f ".\Verify-ADEME.sql"

No password saved. No updates to existing factors. SQL adapted from previous successful import pattern, not run against your Windows PostgreSQL. Data validation checked against provided CSV export; metadata, geography, time, boundaries require human review. Catalog does not solve frontend API retrieval problem. Do not mass approve.
