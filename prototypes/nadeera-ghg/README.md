# Nadeera – Step 34 GHG Engine Prototype

A **standalone, no-dependencies Python calculation prototype** for Project Arrow's migration `004_factors_and_results.sql`. It does not connect to Supabase, modify existing code, assert RLS is complete, or store official emissions. All sample factor values in tests are fictional.

## Windows PowerShell
1. Extract ZIP to a separate folder, e.g. `C:\dev\workspace\nadeera_ghg_step34`.
2. In PowerShell: `cd "C:\dev\workspace\nadeera_ghg_step34"`
3. Run: `python -m unittest discover -s tests -v`
4. If passed, copy the files into a NEW folder in Project Arrow, e.g. `C:\dev\workspace\project-arrow\prototypes\nadeera-ghg\`, rather than replacing existing engine code.

## What this proves
- Deterministic calculations from explicitly supplied factor records.
- Unit normalization; finite nonnegative checks; matching category and scope.
- Scope totals and zero-guest-night -> NULL-equivalent `None`.
- Mixed factor versions blocked until a policy is agreed.

## What is NOT implemented yet
- Reading factor records through authenticated PostgreSQL access, confirming factor version approval.
- Activity provenance, receipt grouping, deduplication, revision versioning, audit recording, verification gating.
- Production insertion into emission_results (the unique `(submission_id, factor_version_id)` constraint currently complicates revisions).
- RLS, per-hotel access checks, PDF/CSV/dashboard consistency and approval flow.

## Team coordination
Before actual DB integration, agree on `auth.users` -> `public.users` identity mapping, canonical revision ID/approval logic, whether `008` migration number is available, and how the grouping branch handles overlapping receipt photos.
