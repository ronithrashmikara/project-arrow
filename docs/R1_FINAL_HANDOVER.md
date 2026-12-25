# Project Arrow R1 - final independent handover

Review date: 2026-12-11. Owner: Nadeera Prabhash (R1 Admin, Carbon Engine, Security and Infrastructure).
Scope: independent module development and review preparation. This is not sign-off for the full five-member system.

## 1. Architecture and ownership

React Admin UI -> FastAPI routers -> service rules -> repositories -> PostgreSQL.
Auth middleware validates the caller and active assignment; the Phase 2 API dependency authorizes the matched method/route; the database runtime role and RLS restrict data access. Admin protected actions require MFA. The prototype mode is explicitly local, not production.

| Assigned deliverable | Current implemented scope | Remaining acceptance |
|---|---|---|
| Admin console | User role assignments, activation, admin MFA and dashboards | Live login/re-login and latest patch regression; common team identity |
| Hotel onboarding | Registration, manual verification gate, approval, expiry reminders | Official SLTDA evidence/process; not a live registry integration |
| GHG engine | Decimal arithmetic, unit conversion, approved factor date/version, provenance; selected Scope 1/2/3 regression | Verified source factors and real integrated annual inventory |
| Factor library | Draft/source-backed historical grid and stationary IPCC candidates, approve/deactivate/version controls | Recent/local Scope 3 and complete gas/methodology review |
| Smart classifier | TF-IDF/logistic regression V2, guarded suggestions, bounded OCR batch endpoint | Real independent data evaluation and upstream OCR connection |
| Peer grouping | Create/manage/match rules | Team consumption and agreed group semantics |
| Authentication/RLS | R1 policies for five tables, six roles, middleware, proposed shared security design | Phase 1 lab and Phase 2 full API regression; all team RLS and tenant checks |
| Audit/reminders | Append-only admin events, filter/pagination, in-app verification/expiry reminders | Shared audit contract, actor trace in real joint workflow, notification requirements |
| CI/CD/testing | Unit/integration/E2E, synthetic load and Docker CI | New patch commit CI; team-wide acceptance |
| Deployment/ops | Docker local demo, metrics, backup/restore rehearsal | Shared production platform, TLS/auth, off-host backup and sign-off |

Detailed references: [SOLID design](SOLID_REVIEW.md), [GHG validation](GHG_VALIDATION.md), [factor catalog](EMISSION_FACTOR_CATALOG.md), [classifier](SMART_CLASSIFIER.md), [operations](../ops/README.md).

## 2. Independent verification evidence

Distinguish the historical committed baseline from the uncommitted later phase patches.
- Baseline 96b1efc: [GitHub Actions run 48728575738](https://github.com/ronithrashmikara/project-arrow/actions/runs/48728575738), all three jobs passed; 46 unit, 14 integration and 6 E2E tests. Docker synthetic row restore verified; load 10 users, 300 requests, zero failed cycles, p95 dashboard cycle 559.95 ms.
- Current review workspace: 42 database-free tests passed in a combined suite (Admin service, GHG, TTVC, classifier, catalog, registration and endpoint policy). 24 of these are Phase 3 tests; do not add those 24 to 42. Six endpoint-policy tests included. Frontend build/lint, compile and diff checks passed.
- Current full Admin API/database suite and Phase 1 SQL lab not executed here because PostgreSQL/driver tooling unavailable. Local Windows results and latest pushed CI must be recorded when observed.
- Classifier synthetic holdout: 40/40 correct top-1, 34/40 accepted, 34/34 accepted correct, six abstained. Prior-inspected synthetic fixture, not real-world accuracy. Human confirmation mandatory.
- Historical SLSEA AEF: 2019–2023 verified as CO2-only values; no verified 2024+ value added. TTVC selected workbook regression is not an official operational factor library or complete inventory.
- No new operational data, credentials, production deployments, other branches or shared databases modified by phase work.

Phase documents: [security architecture](security/SECURITY_ARCHITECTURE.md), [role matrix](security/ROLE_PERMISSION_MATRIX.md), [isolated RLS lab](security/README.md), [Phase 2](SECURITY_PHASE2.md), [Phase 3](PHASE3_VALIDATION.md), [Phase 4](PHASE4_OPERATIONS_VERIFICATION.md).

## 3. API handoff to team

Local Admin direct API base http://127.0.0.1:8000; Docker proxy /api. Ports/base URLs must be agreed. In secured mode each caller uses its own token from the common approved Auth project. Do not forward an Admin token.

| Module | Handoff |
|---|---|
| Sithum / OCR | POST /classifier/predict-batch (representative or MFA admin); 1–25 unique line IDs, description, unit, date and review flag. No category when OCR needs review. |
| GHG | POST /ghg/calculate (owner, representative, verifier or MFA admin); confirmed quantity, unit, factor code/version, reporting date; returns calculation and provenance. |
| Ronith / Owner | Consume authorized persisted/verified hotel results from shared data layer; do not pull raw admin lists. |
| Savinthi / Verifier | Receive assigned submissions and preserved evidence/factor trace; own authorization and review states. |
| Akarsha / Policy-research | Consume consented/suppressed approved aggregate releases; no raw tenant access by default. |

Contract references: [Admin integration](ADMIN_INTEGRATION.md), [OCR handoff](CLASSIFIER_OCR_HANDOFF.md), [shared permission matrix](security/ROLE_PERMISSION_MATRIX.md). Calculator/predictor do not persist inventory or prove upstream confirmation. Do not treat an OCR review flag as proof of authorization.

## 4. Release gates before push or merge

1. Apply Phase 1–5 patches to the local nadeera branch (check first; do not reapply existing patches).
2. Run backend full unit suite and model evaluation in configured Python environment. Run Phase 1 SQL lab in arrow_security_test_phase1 only. Record actual results.
3. Start backend + frontend and check secured mode: health, ready, auth config = supabase, anonymous /admin/users denied, admin login and MFA; inspect all eight UI destinations. Use authorized demo records.
4. Apply no shared-database migrations until team agrees IDs, schema and permissions. Prototype Docker is a separate synthetic demo.
5. Run frontend build/lint; inspect intended changes only. Do not stage .env, passwords, tokens, real invoices, backups, test caches or other developer changes.
6. Commit to nadeera, push, then verify exact commit's GitHub Actions. PR targets dev and requires team review before merge. Do not merge main/dev yourself.

Example staged-file inspection (repository root):
```powershell
git branch --show-current
git status -sb
git add backend/app/auth/authentication.py backend/app/auth/middleware.py backend/app/auth/endpoint_policy.py backend/app/main.py backend/tests/test_access_management.py backend/tests/test_endpoint_policy.py
git add docs/security docs/SECURITY_PHASE2.md docs/PHASE3_VALIDATION.md docs/PHASE4_OPERATIONS_VERIFICATION.md docs/R1_FINAL_HANDOVER.md docs/ADMIN_FINAL_CHECKLIST.md
git diff --cached --name-only
git diff --cached --check
```

If the staged list contains unexpected files, stop and inspect before commit. Existing UI changes should be reviewed/tested and committed separately if desired. The above list intentionally excludes them.
After local gates pass:
```powershell
git commit -m "Harden R1 authorization and document security and validation handover"
git push origin nadeera
git status -sb
git log -1 --oneline
```

## 5. Joint acceptance still required

- Canonical shared Auth UUID and hotel integer key; OCR property_id mapping (not a blind cast); resolve audit_logs schema collision.
- Approved common schema and module-specific RLS, service permissions and tenant/evidence isolation; assigned verifier scope.
- Real capture -> OCR review -> classifier -> factor confirmation -> GHG -> authorized persistence -> verification -> owner/policy reporting.
- Real-world consented model evaluation, source-backed local/recent emission factors, approved privacy releases, full system security/OWASP and load checks.
- Production deployment, secure operational roles/HTTPS, backup retention/off-host recovery, team sign-off.

Status: independent implementation/documentation prepared; local acceptance and exact new CI still pending, and full system completion requires joint verification. No percentage is asserted without agreed acceptance criteria.

## Verification update — 25 December 2026

Branch: feature/nadeera-r1-integration-v2
Verified commit: e2e84af

- GitHub Backend CI: SUCCESS (all three jobs).
- Backend unit tests: PASS in GitHub CI.
- PostgreSQL integration and browser tests: PASS in GitHub CI.
- Docker deployment and backup restore: PASS in GitHub CI.
- Local PostgreSQL integration: 14/14 PASS.
- Local Security Matrix: 8/8 PASS.
- Frontend production build: PASS.
- Frontend ESLint: PASS.
- Local Playwright E2E: 7/7 PASS in a completed run.

CI evidence:
https://github.com/ronithrashmikara/project-arrow/actions/runs/51807080006

Remaining acceptance:
- Live Supabase MFA verification and team authorization approval.
- Official SLTDA verification workflow.
- Real-data classifier and complete GHG factor coverage.
- Team-wide integration and production security/deployment review.
- Pull request review and approval before merge.

This update records independent R1 verification only.
It does not constitute full-system or production sign-off.
