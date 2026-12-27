# Project Arrow - R1 Live Security Acceptance

Author: W.R. Nadeera Prabhash Madhushan
Date: 2026-12-27
Branch: feature/nadeera-r1-integration-v2

## Live Supabase Authentication

- Real email/password authentication: PASS
- AAL1 identity validation: PASS
- Real authenticator TOTP verification: PASS
- AAL2 identity validation: PASS
- Fresh MFA session validation: PASS
- 30-minute session expiry simulation: PASS

## Live Admin API Acceptance

- Temporary local administrator assignment: PASS
- Request without token: HTTP 401 - PASS
- Administrator without MFA: HTTP 403 - PASS
- Administrator with verified MFA: HTTP 200 - PASS
- Administrator session role validation: PASS
- Temporary administrator assignment removed: PASS

Final Admin test exit code: 0

## PostgreSQL Security

- Restricted API database role: PASS
- Superuser privileges: Disabled
- BYPASSRLS privileges: Disabled
- Local Admin schema RLS coverage: 5/5 tables
- Previously tested shared schema RLS enablement: 34/34 tables
- Synthetic property A/B isolation: PASS
- Anonymous and inactive identity rejection: PASS
- Audit update, delete and truncate protection: PASS

## Earlier Development Verification

- Backend regression tests: PASS
- Database integration tests: 14/14 PASS
- Playwright browser tests: 7/7 PASS
- Docker deployment and backup restore: PASS
- Frontend build and lint: PASS

## Smart Classifier

- Synthetic holdout top-1 accuracy: 40/40 (100%)
- Original food development cases: 5/77 (6.5%)
- Context-adapted food development cases: 77/77 (100%)
- Negative regression cases: 21
- Classifier and GHG engine integration: PASS

These classifier development results are not independent
real-world accuracy estimates.

## Remaining Joint Acceptance

- Team-approved shared identity and role mapping
- Cross-module RLS and tenant isolation verification
- OCR and classifier interface acceptance
- Staging migration and rollback validation
- Production deployment approval

Independent real-world classifier validation remains pending.

## Conclusion

The individual R1 implementation has passed the recorded
local verification and live authentication acceptance tests.

Live Supabase MFA and local database-backed Admin API
authorization have been successfully demonstrated.

Shared-schema integration and production security acceptance
remain subject to team review.

No production database changes were performed during the
local acceptance test.
