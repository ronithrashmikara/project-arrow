# Phase 2 - Admin API authorization hardening

This patch changes only R1 backend auth and regression tests. It does not modify the shared database or other team modules.

## Changes
- No implicit prototype fallback: missing ARROW_AUTH_MODE denies protected requests with 503. Explicit prototype remains loopback-only and does not expose account management. Set ARROW_AUTH_MODE=supabase for secured local/staging; never use the demo mode on a shared/production host.
- Middleware authenticates incoming protected requests and loads active role; checks Admin MFA. Exception: the authenticated session endpoint may report an unassigned identity.
- Global FastAPI dependency compares HTTP method and the actual matched route template with the explicit 26-operation R1 allow-list. New API routes fail closed until reviewed, even when a new static route overlaps an existing parameterized route. Do not mount protected non-FastAPI routes without their own equivalent enforcement. CORS preflight is handled by existing outer CORS middleware; OPTIONS is no longer a blanket authorization bypass.
- OWNER/REPRESENTATIVE/VERIFIER calculation, REPRESENTATIVE classifier, and existing ADMIN API permissions preserved. Database grants, row policies, resource-level authorization and real identity provider checks remain necessary.

## Windows local test
Use configured backend environment:
```powershell
cd backend
python -m unittest discover -s tests -p test_endpoint_policy.py -v
python -m unittest discover -s tests -p test_access_management.py -v
python -m unittest discover -s tests -v
```
If missing dependencies install from requirements.txt in your existing backend virtual environment. Restart backend; check /auth/config; sign in with test Admin + MFA. Check Hotels, Factors, Users, Peer Groups, Audit and classifier. Use your own test accounts only. Do not disable auth to fix a failed test. For real DB integration use the existing isolated test database workflow, not shared or production data.

## Evidence
- Six database-free tests passed in development environment (including actual FastAPI included router dispatch with a new static route).
- Static inventory matched 26 current protected route/method combinations; compile and diff checks passed.
- Full Admin API/unit integration suite not verified here: PostgreSQL Python driver unavailable. Phase 1 SQL lab and team staging tests remain pending until observed.

Reference: OWASP Authorization Patterns, https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Patterns_Cheat_Sheet.html
