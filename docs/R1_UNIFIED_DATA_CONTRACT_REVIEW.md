# R1 review of Unified Data Contract v1.0 (#20) and shared schema (#3)

Source reviewed: `feature/nadeera-r1-integration-v2` at `f4287646b6cccae3910e28aa069d2b67e3d1b966`, 31 Dec 2026.

## Agreement recommendation — R1 boundary only

Agree with the proposed v1.0 normalized B→E contract subject to the following adapter conventions. This is not an approval to merge or a verified inventory result.

| Contract field | Native R1 interface / rule |
|---|---|
| line_id | Pass intact into `POST /classifier/predict-batch`; response `items[].line_id`. 1–25 unique, max 100 chars. Join by ID, not by array position. |
| description, activity_unit, reporting_date, ocr_needs_review | Native batch request. Reporting date ISO YYYY-MM-DD. OCR review flag is advisory, not a server authorization or verification record. |
| quantity, property_id, submission_id, document_id, receipt_group_id | Held by gateway and authorized persistence; not native classifier inputs. Preserve them in the gateway. |
| confidence | Native prediction confidence may be null for NOT_SCORED. Non-null score is 0–1, not calibrated accuracy or OCR confidence. |
| category, scope | Native prediction can abstain (null). Scope is 1, 2 or 3 when a category is accepted. |
| suggested_factor | Native candidate object or null. Normalize to candidate.factor_code or null; retain version/source/reference and full candidates. Food always requires explicit selection, even one compatible candidate. |
| activity_value | Gateway maps confirmed physical quantity to native `POST /ghg/calculate`. Pin factor_code, factor_version, reporting_date and input activity_unit. Never send client multiplier. |
| factor_id | Native local emission_factors.id is an integer (nullable response field). Do not cast it to a shared UUID or join across catalogs by ID. Map by exact factor_code + version and validate approved status/source/unit/value/validity against the shared catalog. Shared factor UUID mapping/uniqueness and ownership still require team agreement. |
| factor_value, factor_unit, source_name, source_reference | Native service response; keep original/converted amount, input/target unit, version, dates and trace. Decimal strings are parsed as Decimal, not float. |
| status, review_id | Gateway-owned actual review record and server-authorized persistence. R1 calculation does not mark an inventory verified or persist line-level evidence. |
| replays, month and forecast | Gateway/inventory/forecast owners implement persistent deduplication/revision/verified snapshot, not this API. |

Current source `backend/app/factors/repository.py` restricts lookup to APPROVED and date-valid rows; explicit version is supported. Native version is optional for backward compatibility: gateway must supply it. Unit converter allows supported same-dimension conversions, not currency to physical amount or kg↔MJ without source-backed conversion. No official factor values are asserted by these fixtures.

## Independent contract evidence

`backend/tests/test_unified_data_contract_r1.py` uses actual R1 service classes, guards, schemas, unit conversion and decimal calculation with a fixed synthetic predictor and in-memory catalog/lookup. It does not perform live HTTP, ML training, real DB writes or the team's end-to-end integration.

Executed against source reviewed above: 6/6 pass. See `docs/R1_CONTRACT_SYNTHETIC_TRACE.json` for native classification and calculation traces, including unresolved OCR item. Expected fixtures:

- Chicken 10 kg × 6 = 60 kg CO2e, scope 3, suggested_factor null, explicit simulated selection.
- CEB 2000 kWh × 0.5 = 1000 kg CO2e, scope 2.
- Stationary generator diesel 100 litre × 2.7 = 270 kg CO2e, scope 1.
- Unreviewed chicken: category null, no factor, review_required true; no result.
- 1330 kg CO2e is synthetic arithmetic only, not a verified month.

Tests cover reordering by line_id, duplicate IDs vs distinct identical lines, unreviewed/ambiguous activity, draft/expired/incompatible factors, exact version, currency conversion and negative quantity. Persistence/replay across receipts and real database factor ID mappings are not tested here.

## Shared schema / #3

- Confirm separate `public.users.auth_user_id` mapping to Supabase Auth identity, retaining internal `public.users.id` and `property_users.user_id`. Existing `backend/sql/shared/006_property_scoped_rls.sql` policies join the mapped identity to property membership using transaction context; `backend/app/common/shared_rls_connection.py` uses restricted role and transaction-local identity. Do not use an elevated DB role or trust a client property ID.
- Keep `backend/sql/shared/005–008` in their separate namespace; don't renumber teammates' `db/migrations/008–009`.
- R1 owns authorization/factor review and audit boundary. Local and shared factor schemas must be reconciled with inventory owners before any persistence adapter. Preserve immutable approved factor versions and source; verify audit write attribution and deny unauthorized update/delete.
- Existing `backend/tests/integration/test_security_matrix.py` provides six-role, expired/missing MFA, spoofed-header, mutation and calculation permission checks. Joint staging acceptance must also test two properties, allowed own rows, denied cross-property read/write, inactive role, audit integrity, then restore test data. Existing shared RLS is not certification of every teammate-owned table or deployed Supabase roles.
- Leave #3 and #20 open until all owners agree, versioned schemas/fixtures exist, and shared ingestion-to-verified-month CI passes. No change to OCR, gateway, inventory, owner or predictive models is included here.
