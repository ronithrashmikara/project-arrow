# Phase 1 security acceptance checklist

Evidence column intentionally pending until actual execution.

| ID | Expected | Evidence |
|---|---|---|
| S01 | Anonymous request to protected endpoint rejected; no raw data | Pending |
| S02 | Active ADMIN AAL1 denied protected Admin action; AAL2 permitted | Pending |
| S03 | Disabled/unassigned account denied | Pending |
| S04 | Owner A reads only verified summary for A; no raw bills, no B | Pending |
| S05 | Representative A reads own drafts; cannot read B or mutate tenant/actor/status | Pending |
| S06 | Verifier reads assigned submission only; no unassigned records or raw edits | Pending |
| S07 | Policy/research cannot query raw data, including direct API/export | Pending |
| S08 | Aggregate releases meet consent, suppression and disclosure requirements | Pending |
| S09 | Runtime database role is non-owner, non-superuser and NOBYPASSRLS; no broad grants | Pending |
| S10 | Missing transaction identity denies access; next request cannot inherit previous identity | Pending |
| S11 | Existing permissive policies and direct table grants reviewed | Pending |
| S12 | Audit actor from validated context; append-only protection tested | Pending |
| S13 | File/evidence download checked per tenant and assignment | Pending |
| S14 | Role revocation, expiry and concurrent workflow changes verified | Pending |
| S15 | OCR property_id mapping, audit schema and FK constraints agreed | Pending |
| S16 | CI and shared staging results tied to exact commit | Pending |

Recommended evidence row: test ID, environment, commit, test role alias, expected/actual, PASS/FAIL/SKIP/PENDING, sanitized screenshot/log. Do not log JWTs or secrets. Approval of this document is not production acceptance.
