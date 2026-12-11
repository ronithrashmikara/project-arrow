# Project Arrow Admin handoff and integration checklist

**Review snapshot:** 11 December 2026. Admin branch commit `5a38801`,
PR [#1](https://github.com/ronithrashmikara/project-arrow/pull/1) targeting
`dev` (`69c2672`). The PR was open and reported mergeable. Its push
[Backend CI run](https://github.com/ronithrashmikara/project-arrow/actions/runs/48721452995)
completed successfully, including backend unit tests, PostgreSQL integration
and browser tests, and Docker build/backup/restore. This is not a claim that
the full five-member system is integrated or production-ready.

## Branch and module inventory

| Member | Observed branch snapshot | Existing module paths | Integration state |
|---|---|---|---|
| Nadeera | nadeera / 5a38801 | backend, frontend, ops | Admin PostgreSQL API, React UI, Supabase auth mode and Docker |
| Ronith | ronith / c9a4960 | apps/owner-api, apps/owner-web | Python FastAPI, SQLite synthetic demo and forecasting; shared data/auth pending |
| Sithum | sithum / 0fe276f | apps/representative-portal, services/ocr-service | React TypeScript capture portal, OCR FastAPI; shared data ingestion pending |
| Savinthi | savinthi / 4e10252 | apps/verifier-web | React verifier, seeded review data in context; durable shared review/audit integration pending |
| Akarsha | akarsha / b63c269 | apps/api, apps/web | FastAPI aggregates and React TypeScript dashboard, deterministic seed; shared PostgreSQL integration pending |

A non-mutating Git merge-tree check found no content conflict for
`dev` + `nadeera`. Pairwise merges of `nadeera` with the other four
branches report a `.gitignore` content conflict. The team should integrate
one reviewed PR at a time and resolve ignore rules by reviewing all members'
requirements, not by replacing a whole file. Never include credentials,
database dumps, dependency directories or runtime datasets in a merge.
Mergeability can change as branches advance. No teammate branch was modified.

## Suggested local demo port allocation (requires agreement)

| Module | UI | API |
|---|---|---|
| Admin | 5173 | 8000 |
| Owner | 5180 | 8010 |
| Representative | 5174 | 8020 |
| Verifier | 5175 | To be agreed |
| Policy/research | 5176 | 8030 |

The representative client currently hardcodes localhost:8000/api/v1 and
its Vite server uses 5173. The policy Vite proxy currently targets
127.0.0.1:8000 and its UI uses 5173. Owner start script already uses
8010/5180. The port allocation above is a proposal, not applied configuration.
Owners must update relevant API base/proxy, CORS and start commands together.
Bind development services to loopback; do not expose demo services publicly.
A combined gateway and shared navigation require team design agreement.

## Admin HTTP integration contract

Base path is direct FastAPI (local http://127.0.0.1:8000);
Docker Admin web uses /api as a reverse proxy prefix.

| Method and path | Purpose |
|---|---|
| GET /health, /ready | Service / database readiness |
| GET /auth/config | Authentication mode |
| GET /auth/session | Authenticated user ID, role, hotel assignment and AAL |
| GET /admin/hotels | Admin hotel registry |
| GET /admin/users | Admin role assignments |
| GET /factors | Admin factor library |
| POST /ghg/calculate | Calculate a single activity line with an approved, date-valid factor |
| GET /peer-groups | Admin peer rules |
| POST /peer-groups/match | Admin peer matching |
| GET /audit/page | Admin filtered audit page |
| GET /admin/reminders | Admin registration reminders |

Example request for a controlled synthetic fixture (only if an approved
factor with code DEMO_GRID_CLEAN, version 1, value 0.5 kgCO2e/kWh exists):

    POST /ghg/calculate
    Content-Type: application/json
    Authorization: Bearer <user access token>

    {
      "activity_value": "360",
      "activity_unit": "MJ",
      "factor_code": "DEMO_GRID_CLEAN",
      "reporting_date": "2026-12-11",
      "factor_version": 1
    }

Expected 50 kgCO2e, converted activity 100 kWh, factor version 1.
Decimal fields may be serialized as JSON strings. A missing, draft, inactive,
or date-inapplicable factor cannot be used. The API includes factor_id,
source_name, source_reference, factor_unit and validity dates in its response.
This endpoint computes a single line; it does not save a tenant's activity
or calculate an annual inventory. The capture/data owner must design
authorized persistence of raw activity, factor provenance, result, hotel ID,
period and submission/evidence ID. The owner and policy modules should
consume authorized verified/aggregated data, not Admin-only endpoints.

In Supabase mode Admin access requires active ADMIN + AAL2. OWNER,
REPRESENTATIVE and VERIFIER may call the calculation endpoint with their
own authenticated bearer tokens. POLICY_ANALYST and RESEARCHER do not have
Admin endpoint access. Use a common approved Supabase project and the same
canonical user UUIDs / hotel IDs in team staging. Do not use a privileged
service key in UI code or forward an admin user's token between modules.

## Team acceptance order

1. Confirm code owners, agree integration target and port/gateway routes.
2. Review PR #1; do not merge without the team's review.
3. Agree common PostgreSQL schema, migration order and restricted runtime
   roles; apply Admin migrations 020, 030, 040, 050 against a backup-backed
   staging schema. Coordinate with the data-layer owner.
4. Agree role/tenant-specific read and write rules for capture, owner,
   verifier and policy/research. Admin RLS tests do not establish those
   other modules' access rules.
5. Create synthetic hotel and accounts, enroll test admin MFA, capture one
   synthetic bill, calculate and persist its factor trace, verify it and
   check owner/report/aggregate outputs. Confirm cross-tenant access is
   denied and research disclosure rules apply.
6. Confirm official applicable emission factors and scope boundaries
   (including beyond-2023 electricity and local Scope 3).
7. Run integrated regression, OWASP review, deployment, restore rehearsal
   and representative load tests; record actual results and limitations.

## Deployment gate

The shared deployment template is `compose.yaml` plus `.env.deploy.example`.
It requires a real shared PostgreSQL endpoint, a restricted runtime role,
TLS trust settings, shared Supabase project, approved HTTPS origin, and
a reverse proxy on the deployment host. The local prototype Docker demo
is not the production system. The production host, credentials, backups,
retention, and team sign-off are outstanding. This document does not contain
or require committing any secret.
