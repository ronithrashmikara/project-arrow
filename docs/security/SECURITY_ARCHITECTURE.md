# Project Arrow — shared security architecture (Phase 1 review)

Status: **proposal and independent test blueprint**, not a deployed security control. Baseline: Nadeera 96b1efc, local snapshots Sithum 0fe276f, Ronith c9a4960, Savinthi 4e10252, Akarsha b63c269. No other branch was modified. No shared database migrations applied.

## Trust boundary

```text
Role-specific browser UI
   | own short-lived access token (never a DB/service-role key)
   v
Module API / gateway (TLS)
   | verify token issuer/audience/expiry/identity against agreed Auth provider
   | load active canonical role; enforce action + object + tenant
   | require AAL2 for protected Admin actions
   v
Business service / transaction
   | set transaction-local identity from verified server-side context
   | parameterized queries, restricted DB role
   v
PostgreSQL
   | table grants + row-level policies + constraints
   +--> append-only audit (actor + resource + event + time)
   +--> authorized verified/released aggregates (policy/research)
```

Never trust client-supplied role, hotel ID, user ID, MFA status or confirmation flags as proof. UI hiding is not authorization. A missing/invalid identity, inactive role or missing assignment denies protected access. Each module validates its own endpoint even behind a gateway. Do not share an admin access token between services.

Current Admin implementation: `backend/app/auth/authentication.py` calls the configured Supabase Auth user endpoint, verifies the returned UUID against the token subject and derives AAL; `middleware.py` applies role and AAL rules; `common/database.py` binds `app.current_user_id` transaction-locally. The database runtime account must not be table owner, superuser or BYPASSRLS. That custom setting is **trusted backend context only**, not a security boundary against users holding arbitrary SQL credentials. No direct client access to the runtime role. If a module uses Supabase PostgREST directly, review an auth.uid()-based policy design separately; do not copy the GUC approach blindly.

Existing migrations 040/050 protect user_roles, hotels, emission_factors, peer_groups and audit_logs. These do not automatically protect new module tables. RLS does not provide field-level projection, validate workflow state transitions, enforce minimum group size or replace table privileges. Existing permissive policies must be inventoried; overlapping permissive policies can widen access.

## Canonical model proposed for team approval

* One agreed Supabase project and UUID per user; current Admin role assignment is one active role per user, with hotel_id only for OWNER / REPRESENTATIVE. If multiple property assignments are required, design a membership table with uniqueness and active dates (do not silently change existing semantics).
* Canonical hotel key is public.hotels.id (bigint in current Admin fixture). All tenant records must have a non-null mapped hotel ID; no default/fallback tenant. Existing OCR property_id is VARCHAR(64), nullable. R3 owner must approve a verified mapping and backfill, enforce FK/non-null after reconciliation; never blindly cast or grant access to unmapped rows.
* Verifiers require explicit submission-level assignments; their platform role alone confers no access to all hotels. Proposed relation: verification_assignments(submission_id, verifier_user_id, is_active). Actual identifier/type/status must be agreed with R4.
* Separate raw OCR, confirmed bills, calculated activity lines, submissions, evidence and verifier decisions. Confirm/reject/approve transitions happen through authorized service methods with server-derived actor and state checks, in transactions. The standalone GHG endpoint computes a line but does not persist an inventory.
* Policy/research accounts cannot select raw tenant rows. Publish only reviewed aggregate datasets with agreed minimum-size and suppression rules, consent/DUA where applicable, and re-identification review. A k=5 threshold alone does not prevent disclosure through repeated queries.
* Audit collision: R1 audit_logs uses bigint id, user_id and details JSON; R3 schema uses UUID id, actor_id, previous_state/new_state and evidence_hash. Do NOT apply both to the same public table. Agree namespaced tables or explicit migration to a common event contract; preserve prior history. Audit writers are service/trigger-only; reads restricted by resource scope. Never include token/password/QR secrets.
* Evidence storage and signed downloads enforce tenant/assignment checks independently; storage bucket/object policies not covered by SQL table RLS.

## Integration sequence (no production run)

1. Team approves matrix in ROLE_PERMISSION_MATRIX.md and records exact table/endpoint/schema ownership.
2. Reconcile hotel identifiers, auth provider, audit schemas, verifier assignments, consent and storage rules.
3. Create disposable staging database, seed two synthetic hotels, six role accounts, disabled and unassigned identities.
4. Inventory current grants, table owners, RLS and all policies. Apply reviewed module-specific migrations in staging with transactional backups. Keep real data out of fixtures.
5. Validate read/write isolation, direct API attempts, cross-tenant references, lifecycle state, file access, MFA, role changes, expiry, retries, rollback and aggregate privacy.
6. Remediate and retest; review PR and deployment risks. Production migration only after approval, restore evidence and rollback plan.

## Deliverables

This directory includes a role matrix, a standalone synthetic RLS SQL lab and proof checklist. The SQL is purposely **not** under backend/sql; no runtime wiring or shared schema changes. Run the lab only in a disposable database, never on your existing local or shared database. It tests policy patterns, not the real end-to-end product.

References (design rationale):
- PostgreSQL 17, Row Security Policies: https://www.postgresql.org/docs/17/ddl-rowsecurity.html
- OWASP Authorization Patterns: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Patterns_Cheat_Sheet.html
- Existing Admin integration: ../ADMIN_INTEGRATION.md and ../CLASSIFIER_OCR_HANDOFF.md
