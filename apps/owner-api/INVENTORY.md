# Verified Owner inventory

Local read-only integration preview, separate from the SQLite demo. Use a disposable PostgreSQL database with migrations 001 through 009 applied in order. Never use production data or expose this server publicly.

From apps/owner-api in a virtual environment, install with `python -m pip install -r requirements-inventory.txt`. Set environment variables through your local secrets manager:

* ARROW_OWNER_DSN: PostgreSQL connection string for a restricted read-only role with access to inventory_months, its underlying views and tables, and emission_results.
* ARROW_OWNER_PROPERTY: one authorized property UUID, fixed at startup.
* ARROW_OWNER_TOKEN: a unique high-entropy secret for that property. Do not reuse tokens across properties.

Run `python -m uvicorn inventory_api:from_environment --factory --host 127.0.0.1`. Open the root page and enter the year and token. The dashboard pins both downloads to its snapshot. Reload if a correction causes HTTP 409. Totals exclude missing months, unapproved revisions, estimates and forecasts. The single-property token is a local integration guard only, not a replacement for Supabase Auth, MFA, or database role policies.

## Regression test

Set ARROW_TEST_DSN to a separate **disposable** migrated database with insert/approval privileges. Run `python -m pytest -q test_inventory_api.py`. This commits synthetic fixtures so other connections can see them. Destroy the test database afterwards. The test compares API data and parsed PDF/CSV before and after correction. It does not validate deployed RLS or the OCR photo-matching algorithm.

## Local property isolation test

Only on a **fresh disposable PostgreSQL cluster** with migrations 001–009, set `ARROW_TEST_DSN` to an administrative connection and `ARROW_TEST_ROLES=1`. Run `python -m pytest -q test_inventory_api.py test_inventory_roles.py`. Destroy the cluster afterwards. The test creates two logins, enables RLS and installs fixture policies. It checks direct result access, cross-property inventory queries and each owner's dashboard, CSV and PDF. It tests the inventory query path under restricted roles, not Supabase Auth or deployed policies.
