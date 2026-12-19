# Arrow database handoff for Sithum | 19 December 2026

**Reference only, not a migration.** Keep all SQLite, JSON, CSV and generator files unchanged. Use an empty scratch database. From the repo root:

~~~sh
psql -X -v ON_ERROR_STOP=1 -d arrow_scratch -f docs/database/arrow-reference.sql
psql -X -v ON_ERROR_STOP=1 -d arrow_scratch -f docs/database/check.sql
~~~

Run the first command once. The second rolls back its examples. Both passed on PostgreSQL 18. The demo targets 16. See [the original proposal](../Arrow-Schema.pdf) and [R3 tables](../../services/ocr-service/db/schema.sql).

## 1. Keep identity and provenance explicit

~~~mermaid
erDiagram
  PROPERTY ||--o{ PROPERTY_KEY : maps
  PROPERTY ||--o{ SUBMISSION : reports
  PROPERTY ||--o{ BILL : owns
  BILL ||--o{ EVIDENCE : photographed
  BILL ||--o{ ACTIVITY : itemizes
  SUBMISSION ||--o{ ACTIVITY : includes
~~~

Use R1 public.hotels as the eventual property master, not a second live registry. Resolve (source, external_id) through property_key. Do not assume owner 1, policy p01 and R3 property_id refer to one hotel. Reject missing or ambiguous mappings. Match registration numbers with the admin, never guess by name. The reference assumes one ID per source per hotel. Keep source datasets separate during testing.

| Read-only source | Mapping | Control totals from local snapshot |
|---|---|---|
| Owner runtime/pre-dev-2026-12-12.sqlite3, hotel + months | owner / 1 = Arrow Demo Hotel. Each months row maps to submission revision 1. Preserve signer_name and signed_at. | Jan 2025 to Dec 2026: 24 rows, 510,960 kg CO₂e, 37,780 guest nights. 2026 only: 258,360 kg and 19,130 nights. |
| [Policy seed](../../apps/api/app/policy/seed/data.json) | Map properties.id, district, category, size_band, rooms and consent_research. Map submissions.property_id, period, scope fields, guest_nights, status, occupancy and completeness. Preserve occupancy as an integer, not a percentage. | 25 districts, 109 properties, Apr 2024 to Mar 2026: 2,616 rows, 11,069,000.4 kg CO₂e, 889,260 nights. April reporting year. |
| OCR evaluation ground_truth.csv | Expected fields for model evaluation only. | Never load as confirmed bills. |

The 2,640 monthly rows were tested in a separate transaction and rolled back. Parse YYYY-MM by appending -01 and casting to date. Scope values are already kg CO₂e. Compare generated total_kg to input, do not multiply by another factor. Do not infer bills from aggregate rows. Keep Owner budgets, receipts, audit history, model jobs and forecasts outside reported totals.

## 2. Build the R3 adapter

1. Keep ocr_drafts outside inventory. Authenticate the reviewer and authorize the property server-side. Group photos under a stable bill_key (supplier, account and invoice number or a reviewed internal key). Use document_id for a photo hash, not as the logical invoice number. A missing identifier needs human resolution. An imported workbook may cover several bills: store its file provenance separately rather than assigning the same photo hash to every bill.
2. Read confirmed_utility_bills.id or manual_activity_entries.id into activity.source_id. Resolve billing_period or activity_date to the reporting month. Distinguish units_kwh, units_m3 and quantity_kg_or_liters. Require explicit kg versus L. Get guest nights once per property/month from hotel reporting, never per bill.
3. Assign a stable line_key per charge across OCR, manual and retry paths. Resolve scope and factor_version with Nadeera, convert to the factor unit and snapshot kg_per_unit. Record reviewer and confirmation time. Reuse bill and line keys on retry. Only ignore exact repeats. Reject changed payloads for review. The sample key prevents duplicates within one revision, not across different months. Validate date ranges and allocation before posting.
4. In one transaction lock the property/month, create a new draft revision with no signature, copy unchanged lines, apply corrections and compare all three scopes before approval. Never add photo counts or previous revisions. Keep old revisions immutable. Approval, audit, RLS and membership checks must be implemented before production. No permissions or production policies are installed here.

## 3. Verify dashboard and export parity

Use monthly_inventory for the latest revision, including drafts. For published output filter status **after** selecting latest. Owner sign-off is not independent verification. Pin exports to the same revision. Divide annual totals by annual nights, not by an average of monthly ratios.

~~~sql
SELECT source, property_id, count(*) AS months, sum(total_kg) AS kg,
       sum(guest_nights) AS nights, sum(total_kg)/nullif(sum(guest_nights),0) AS intensity
FROM arrow_ref.monthly_inventory GROUP BY source, property_id;

-- Detail is NULL for aggregate-only seeds. Investigate mismatches on R3 submissions.
SELECT r.* FROM arrow_ref.reconciliation r JOIN arrow_ref.submission s
 USING(property_id,month_start,revision)
WHERE s.source='r3' AND (r.detail_kg IS DISTINCT FROM s.total_kg
 OR coalesce(r.detail_scope1,0)<>s.scope1_kg OR coalesce(r.detail_scope2,0)<>s.scope2_kg
 OR coalesce(r.detail_scope3,0)<>s.scope3_kg);

-- Missing months remain NULL, never convert them to zero emissions.
SELECT p.id, m.dt::date, i.total_kg FROM arrow_ref.property p
CROSS JOIN generate_series(date '2026-01-01',date '2026-12-01',interval '1 month') m(dt)
LEFT JOIN arrow_ref.monthly_inventory i ON i.property_id=p.id AND i.month_start=m.dt::date
WHERE p.id IN (SELECT property_id FROM arrow_ref.property_key WHERE source='owner');
~~~
