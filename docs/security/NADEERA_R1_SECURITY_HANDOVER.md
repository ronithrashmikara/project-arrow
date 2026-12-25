# Project Arrow — Nadeera R1 Security Handover

## Assigned Scope
- Role permission matrix coordination
- Reusable PostgreSQL RLS patterns
- Audit security contract
- R1 security regression
- Shared integration checklist

## Verified Local Evidence
- 34/34 public tables have RLS enabled.
- Property-scoped representative isolation tested.
- Supabase JWT authentication tested with local RLS.
- Backend regression: 89/89 PASS.
- RLS migrations committed at c94841c.

## Role Authorization
The project documents define:
ADMIN, OWNER, REPRESENTATIVE, VERIFIER,
POLICY_ANALYST, RESEARCHER.

The shared schema also contains:
super_admin, admin, auditor, manager,
representative, viewer.

These are distinct role systems.
No cross-system privilege mapping is approved
merely because a role name appears similar.

Current shared assignment is representative-only.
All other assignments remain fail-closed
pending approved role and scope mappings.

## Permission Safety Rules
- Deny by default.
- Never infer all-property access from ADMIN or VERIFIER.
- Separate raw evidence from verified summaries.
- Require validated identity and explicit tenant scope.
- Enforce MFA for protected administrative operations.
- Do not grant permissions through role-name translation.
- Avoid database superuser credentials at API runtime.

## Audit Contract
Security-sensitive events should record:
- Event identifier
- Authenticated actor identifier
- Action and resource type
- Target record identifier
- Property/tenant scope where applicable
- Authorization result
- Event timestamp
- Correlation/request identifier

Audit records must not expose access tokens,
passwords, MFA secrets or sensitive evidence payloads.

Event names, audit ownership, retention,
immutability and write integration require
team review before production deployment.

## Integration Checklist
[ ] Team approves permission matrix.
[ ] Legacy/shared role mapping approved explicitly.
[ ] Database migrations reviewed in dependency order.
[ ] Restricted runtime database role configured.
[ ] Six-role positive and negative access tests pass.
[ ] Cross-property read/write isolation verified.
[ ] Administrative MFA expiry and revocation verified.
[ ] Raw evidence and verified aggregate access separated.
[ ] Audit event contract reviewed by module owners.
[ ] Staging migration and rollback tested.
[ ] Production deployment separately approved.

## Current Limitations
Local RLS enablement is not proof of complete
six-role authorization or production readiness.

The synthetic RLS laboratory must remain separate
from the existing shared database.

OCR, evidence, aggregation and reporting business
logic remain with their assigned module owners.
