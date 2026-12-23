# Project Arrow — Database Migrations (`PostgreSQL 15+` / `Supabase`)

This directory contains the platform-wide, ordered SQL migrations for **Project Arrow** (Sri Lankan hospitality Digital MRV).

> **Legacy Reference:** `services/ocr-service/db/schema.sql` is intentionally kept untouched as a backup/reference for the standalone OCR microservice. Its exact tables, columns, constraints, and indexes are preserved in migrations `003` and `005`.

---

## 1. Migration Overview

| Order | File | Scope | Objects |
|---|---|---|---|
| `001` | `migrations/001_core_users_properties.sql` | Reference lookups, users, properties, RLS user-property bridge, seasonality | 6 tables (`districts`, `sltda_categories`, `users`, `properties`, `property_users`, `season_profiles`) |
| `002` | `migrations/002_monthly_data_evidence.sql` | Water meters, monthly reporting cycles, energy/water/waste/food entries, evidence | 8 tables (`water_meters`, `monthly_submissions`, `energy_entries`, `water_entries`, `waste_entries`, `food_categories`, `food_purchases`, `evidence`) |
| `003` | `migrations/003_ocr_and_activity_capture.sql` | Backward-compatible OCR & manual/Excel activity capture + relational bridges | 3 tables (`ocr_drafts`, `confirmed_utility_bills`, `manual_activity_entries`) |
| `004` | `migrations/004_factors_and_results.sql` | Versioned emission factors and per-submission GHG calculation outputs | 3 tables (`factor_versions`, `emission_factors`, `emission_results`) |
| `005` | `migrations/005_verification_governance.sql` | Anomalies, auditor sign-offs, terms/consents, notifications, imports, append-only audit trail | 7 tables (`anomaly_flags`, `verifications`, `terms_versions`, `consents`, `notifications`, `import_jobs`, `audit_logs`) |
| `006` | `migrations/006_analytics_and_engagement.sql` | Leaderboards, badges, targets, scenarios, reports, AI insights, benchmarking views | 6 tables + 2 views (`vw_monthly_property_summary`, `vw_district_category_emissions`) |
| `007` | `migrations/007_seed_lookups.sql` | Idempotent Sri Lankan lookup & draft starter factor seeds (no PII / no hotel records) | 25 districts, 13 SLTDA categories, 30 food categories, 1 draft factor version + 7 draft factors |
| `008` | `migrations/008_inventory.sql` | One-time inventory upgrade | Revision history, receipt groups, unit conversions, emission breakdowns, forecast and export records |
| `009` | `migrations/009_seal_updated_approvals.sql` | One-time approval update | Seal revisions when decisions change to approved |

**Baseline before `008`:** `33` tables (`30` core platform tables + `3` OCR capture tables) and `2` analytics views.

---

## 2. How to Run (`001` → `009`)

Baseline scripts `001` through `007` are designed to be idempotent (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, `CREATE OR REPLACE VIEW`, `INSERT ... ON CONFLICT DO NOTHING`) and must be executed strictly in numerical order `001` through `007`.

### Option A — Local PostgreSQL (`psql`)

```bash
export DATABASE_URL="postgresql://postgres:postgres@localhost:5432/project_arrow"

for f in \
  db/migrations/001_core_users_properties.sql \
  db/migrations/002_monthly_data_evidence.sql \
  db/migrations/003_ocr_and_activity_capture.sql \
  db/migrations/004_factors_and_results.sql \
  db/migrations/005_verification_governance.sql \
  db/migrations/006_analytics_and_engagement.sql \
  db/migrations/007_seed_lookups.sql
do
  psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f "$f" || exit 1
done
```

### Option B — Supabase SQL Editor

1. Open your Supabase project → **SQL Editor** → **New query**.
2. Paste and **Run** each file one by one in exact order:
   1. `db/migrations/001_core_users_properties.sql`
   2. `db/migrations/002_monthly_data_evidence.sql`
   3. `db/migrations/003_ocr_and_activity_capture.sql`
   4. `db/migrations/004_factors_and_results.sql`
   5. `db/migrations/005_verification_governance.sql`
   6. `db/migrations/006_analytics_and_engagement.sql`
   7. `db/migrations/007_seed_lookups.sql`

---

### Required final step for both options: apply 008 then 009 once each

After 007, run the following from the repository root or execute the whole file in the Supabase SQL Editor. Record success and do not replay this upgrade.

~~~bash
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f db/migrations/008_inventory.sql
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f db/migrations/009_seal_updated_approvals.sql
~~~

Back up first. Non-month-start periods, duplicate evidence hashes within a property and submission, or inconsistent submission/property links can abort the transaction. Reconcile offending records before retrying. Existing submissions start at revision 1 and existing calculations are labeled `legacy`.

**Trusted backend only.** Authenticate the caller and authorize property and reviewer access before issuing SQL. New tables enable RLS without client policies. This does not protect baseline tables. Keep direct client access disabled until grants and policies cover the workflow. Restrict correction execution and underlying writes to authorized backend roles.

Bind parameters separately for each query:

~~~sql
-- $1: current verified, locked or rejected submission ID
SELECT start_correction($1::uuid) AS new_submission_id;

-- $1: property ID, $2 and $3: inclusive start and end dates
SELECT * FROM inventory_months($1::uuid, $2::date, $3::date);
~~~

A correction archives the prior revision (see `submission_revisions`) and copies occupancy and staffing counts into a new draft. Use the returned ID to repopulate inputs, recalculate, submit and obtain fresh approval. The old result stops appearing in current inventory immediately.

Inventory returns one row per calendar month. Only current verified or locked submissions whose latest result is not estimated contribute data. NULL means missing or ineligible, not zero. Check coverage before summing. The schema stores breakdowns, forecasts and export metadata but does not calculate emissions, train models or generate files.

Run all SQL regressions on a disposable database after applying 009:

~~~bash
for f in db/tests/*.sql; do
  psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f "$f" || exit 1
done
~~~

## 3. Backward Compatibility (Option 1 for OCR Service)

To guarantee zero breakage for `services/ocr-service/` while integrating cleanly into the relational Supabase schema:
- `ocr_drafts`, `confirmed_utility_bills`, and `manual_activity_entries` preserve every existing column, type, default, constraint, and index from `services/ocr-service/db/schema.sql`, including `property_id VARCHAR(64)`.
- Migration `003` attaches two **nullable**, indexed relational bridge columns to each of those three tables via `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`:
  - `property_uuid UUID REFERENCES properties(id) ON DELETE SET NULL`
  - `submission_id UUID REFERENCES monthly_submissions(id) ON DELETE SET NULL`
- Likewise, `audit_logs` in migration `005` keeps every legacy column and index intact and adds nullable `property_uuid UUID REFERENCES properties(id) ON DELETE SET NULL`.

---

## 4. Security & RLS Handoff Notes

Row-Level Security (`ENABLE ROW LEVEL SECURITY` / `CREATE POLICY`) is intentionally **not** enabled in `001`–`007` so the security/admin owner can apply unified Supabase Auth (`auth.uid()`) policies cleanly:

- **Primary user-to-property membership bridge:** `property_users (user_id, property_id, role)` (`UNIQUE (user_id, property_id)`).
- **Tables scoped by non-null `property_id UUID`:** `season_profiles`, `water_meters`, `monthly_submissions`, `energy_entries`, `water_entries`, `waste_entries`, `food_purchases`, `evidence`, `emission_results`, `anomaly_flags`, `verifications`, `leaderboard_snapshots`, `badges`, `targets`, `scenarios`, `reports`, `ai_insights`.
- **Tables scoped by nullable `property_id UUID`:** `notifications`, `import_jobs`.
- **Legacy OCR/audit tables scoped by nullable `property_uuid UUID`:** `ocr_drafts`, `confirmed_utility_bills`, `manual_activity_entries`, `audit_logs`.
- **User-scoped tables (`user_id UUID`):** `property_users`, `consents`, `notifications`, `import_jobs`.
- **Append-only audit trail:** `audit_logs` must only allow `INSERT` and `SELECT` for application roles — never grant `UPDATE` or `DELETE`.
- **Small-group suppression:** Only five or more distinct verified/locked properties with matching results can publish a group. The average is NULL unless five properties also supply intensity. A threshold alone does not guarantee anonymity.
- **View access:** Both analytics views use caller permissions (PostgreSQL 15+). Configure underlying privileges and RLS before exposing data. Do not grant public access to raw tables to make a benchmark work.

After 001–007, run this rollback-only regression in a disposable database:

~~~bash
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f db/tests/benchmark_privacy.sql
~~~

---

## 5. Draft Seed Data Notice

All emission factors in `007_seed_lookups.sql` (`v1.0-draft-starter` and the `30` `food_categories` `default_factor_kg_co2e` values) are **draft placeholders** for development and testing. Before production reporting or external verification, publish an official `factor_versions` revision (`version_number = 2`, `is_active = TRUE`) with client- and SLSEA-verified Sri Lankan grid, fuel, water, waste, and food LCA factors.
