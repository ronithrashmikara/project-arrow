# Project Arrow — Nadeera Step 40: read-only factor lookup and inventory prototype

Works against **the structure** of PR #6 migration `004_factors_and_results.sql`, and imports the validated math in Step 34. **No database credentials needed to run the bundled mock tests.** Uses standard Python libraries only for mock tests.

## Run tests (PowerShell)
```powershell
cd "C:\dev\workspace\nadeera_ghg_step40"
python -m unittest discover -s tests -v
```

## Contents
- `carbon_engine.py`: copy of Step 34 deterministic math.
- `factor_repository.py`: parameterized read-only lookup for a single **explicit factor version**, checking `is_active`, `published_at`, and non-null `source`.
- `inventory_service.py`: calculation from explicitly confirmed, uniquely identified activities. Repeated activity IDs raise an error; different activity lines may legitimately share the same receipt. Does not deduplicate photos itself.
- `tests/test_step40.py`: mock DB-API integration tests; no production access.

## Integration cautions
1. **Not production-ready:** RLS and identity mapping are not implemented here. Run database queries server-side only with a least-privileged DB role and verified tenant context. Do not use a Supabase service-role key in browser code.
2. **No writes:** Deliberately avoids `emission_results` inserts until the **submission revision and fresh approval** model is agreed. Existing schema's `UNIQUE (submission_id,factor_version_id)` would conflict with retaining multiple revisions using the same factor version.
3. **Factor approval:** `is_active=TRUE`, `published_at` and `source` are minimum prototype guards, **not sufficient proof of client/SLSEA approval**. PR #6 migration 007 seed factors are explicitly **draft placeholders**. A formal approval flag/process is needed before production use.
4. **No photo deduplication:** The caller must map overlapping photos to one receipt and pass each confirmed activity ID only once. `receipt_group_key` is metadata, not a grouping algorithm.
5. **No real DB integration test yet:** Mock cursor tests establish parameterized query shape and integration logic only. Supabase/Postgres runtime, privileges, RLS, factor release, and E2E tests must be added.
6. **No silent fallback:** Missing factor raises `LookupError`; invalid input raises `ValueError`; `guest_nights=0` yields `None` for intensity.
7. **Confirm with Ronith/Sithum:** Auth mapping, canonical verified revision ID, migration numbering and receipt grouping before writing an insert/upsert service.

## Optional direct read from PostgreSQL
The adapter uses a Python DB-API compatible connection (e.g. psycopg 3, separately installed). The caller provides its own safe read-only connection in **trusted backend code**. Keep secrets in environment variables, not files or Git. This package purposely does not ship a live DB connector or run any migrations.
