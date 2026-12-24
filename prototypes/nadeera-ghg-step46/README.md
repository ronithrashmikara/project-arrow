# Project Arrow — Nadeera Step 46

**Safe schema-diagnostics extension of Step 40.** Includes the same deterministic calculation prototype and a new optional *read-only* PostgreSQL/Supabase metadata check. No migrations or data writes occur.

## 1. Run mocked tests first (no database required)

```powershell
cd "C:\dev\workspace\nadeera_ghg_step46"
python -m unittest discover -s tests -v
```

## 2. Optional real local/development PostgreSQL check

Install psycopg in a virtual environment and set `DATABASE_URL` via your secret manager or in an existing trusted terminal. Never paste the URL into a chat or commit it.

```powershell
python -m pip install "psycopg[binary]>=3,<4"
python diagnose_postgres.py
```

If `DATABASE_URL` is absent, this tool does not connect. It does not retrieve hotel data. It lists metadata such as tables, RLS enabled flags, and policy presence.

**Important:** A `PASS` for `RLS_ENABLED` or `RLS_POLICIES` does **not** prove cross-hotel isolation. Authenticated tests must attempt cross-hotel reads and writes using proper test users. Using an admin/service-role account may bypass RLS. Do not use production secrets.

## 3. Known integration blockers

- `public.users.id` mapping to `auth.uid()` is undecided.
- 001–007 deliberately defer RLS, so security migration needs coordination.
- Historical revision identity and fresh verifier approval need a design agreement before writes into `emission_results`.
- Existing seed emission factors are placeholders, not an official approved factor set.
- Exact receipt photo grouping and deduplication remain owned by capture/inventory integration.

## 4. Keep this isolated

Copy into `prototypes/nadeera-ghg-step46/`, not over live services. Include only source files and tests in Git, not credentials, exports or local environments. Do not merge without team review.
