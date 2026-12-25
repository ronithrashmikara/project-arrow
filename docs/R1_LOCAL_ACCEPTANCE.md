# R1 final local acceptance

The security and validation handover commit f02e9dd passed GitHub Actions run
https://github.com/ronithrashmikara/project-arrow/actions/runs/48835131908:
55 unit, 14 integration, 7 Playwright tests (76 tests); Docker/restore and
synthetic load stage passed, 300 requests and zero failed dashboard cycles,
p95 cycle 832.88 ms. This was the pre-lab-automation commit.

## Standalone RLS lab
CI now runs docs/security/rls_policy_lab.sql in its own ephemeral database
arrow_security_test_phase1; psql ON_ERROR_STOP enabled. It checks the
transaction rolls back its synthetic schema and role. Verify the new job's
actual result after pushing; this change alone is not a pass. Independent of
the existing 14 integration tests. The lab does not prove the real team RLS.

## Local secured API and browser
From the Windows project root, start backend in the configured environment
with Supabase mode and frontend as usual. Run the read-only check:
```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\ops\check-local-security.ps1
```
This runs eight checks, does not store or display credentials, and must not be
used as evidence that a signed-in user completed MFA. Expected PASS if actual
backend and database are ready, mode is supabase, and anonymous access is denied.

Manual live evidence (only tick after actually observing, use synthetic records):
- [ ] Login to Admin with your own test account; MFA prompt and authenticator verification; administrator dashboard opens.
- [ ] Sign out, sign in again; confirm MFA and active role.
- [ ] Dashboard system health and monitoring.
- [ ] Hotels: verified demo registration -> approve; unverified approval rejected.
- [ ] Factors: approved synthetic compatible factor 360 MJ -> 50 kg CO2e, date/version trace. No approval of unsupported factor sources.
- [ ] Users: list roles without publishing user identifiers; no unwanted role edits.
- [ ] Peer groups: list and inspect demo rule.
- [ ] Audit logs: actual demo event, exact filter and safe export.
- [ ] Reminders: show action required/upcoming on synthetic data.
- [ ] Classifier: reviewed known item, ambiguous/unreviewed item abstains, compatible approved factor confirmed if available.

For viva evidence capture screenshots of synthetic records only; hide email,
UID, passwords, tokens, MFA QR/setup key and authenticators. Record actual
commit, run link, date, observed outcome and remaining limitations.

## Data-dependent checks
Independent real-world classifier evaluation needs consented de-identified
labeled bill lines; no such dataset available in this workspace. Independent
source validation established historical SLSEA 2019-23 AEF only; recent grid
and Sri Lankan local Scope 3 source availability remain dependencies. No
fabricated factors, no synthetic accuracy claim as real-world validation.
Team database mapping, real cross-tenant controls, live shared integration
and production sign-off are separate.
