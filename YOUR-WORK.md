# Ronith's Project Arrow work

## Your assignment

The archived PROPOSAL.md is the authoritative six-role proposal scope. It assigns **R2 Owner / GM** and the **Predict forecasting service** to Ronith Rashmikara, together with the backend gateway, job queue and MLOps. Earlier `docs/PLAN.md` uses obsolete role numbering, so do not treat its R1 label as current.

Your feature responsibilities are:

1. Owner command centre: own-property emissions by scope, monthly trends and kg CO2e per guest night.
2. Occupancy/seasonality forecasting, with LightGBM evaluated against a seasonal-naive baseline.
3. What-if reduction scenarios, savings and simple payback.
4. Annual carbon budgets and targets.
5. Monthly owner sign-off with audit history.
6. Annual GHG inventory reports and guest carbon receipts.
7. Backend integration gateway, asynchronous jobs, model evaluation and operations.

## 12 December 2026 update

This branch brings the five team modules together for a local demo. See the [build guide](README.md) and [sample report](screenshots/local/Arrow-inventory.pdf).

The R2 owner workflow covers monthly scopes and guest intensity, synthetic private ranking, 12-month forecasts, scenario presets, payback, budget and 2030 targets, sign-offs, audit records, three report formats and QR receipts. The local gateway routes UI requests. The owner API stores evaluation snapshots, schedules daily training while running and coalesces interrupted jobs into a replacement run.

The sample's seasonal baseline scored 2.26% MAPE against 3.10% for LightGBM. Evaluations use simulated observations. That result cannot establish forecast accuracy in a real hotel.

## What you still need to finish with the team

- Agree on one gateway and canonical REST contracts with Nadeera and Sithum. Replace this SQLite demo repository with the shared PostgreSQL schema and versioned GHG results. Never use model predictions in place of historical carbon-accounting figures.
- Integrate Supabase authentication, verified Owner role, property-level isolation/RLS, server-derived identity and authorization on every endpoint before any real data or deployment.
- Connect monthly submissions from Sithum and evidence/verification state from Savinthi. Owner approval is not independent verification.
- Obtain enough real historical occupancy/activity data, use chronological holdout evaluation and demonstrate model improvement over the seasonal baseline. Demo-data evaluation does not satisfy this acceptance criterion.
- Move beyond the local SQLite queue to a production worker with bounded retries, monitoring, model artifacts and deployment controls.
- Agree on client-approved factors and report wording with Nadeera/client. Reports generated from seeded totals are demonstrations, not validated accounting outputs.
- Connect guest receipts to Savinthi's real public QR proof service. Do not imply a hash or QR proves truthfulness.
- Validate benchmark cohorts, savings assumptions and target pathways with the pilot team. Complete trilingual content, accessibility checks, performance/load tests and hotel-pilot usability validation.
- Exercise full cross-role end-to-end flows and security/privacy tests before pilot use. The local integration still needs production validation.
