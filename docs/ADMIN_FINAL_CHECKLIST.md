# R1 Admin independent development handoff

Date: 11 December 2026. Scope: Nadeera's module, not the entire team product.

## Evidence and reproducibility

- Latest V1 AI commit ec2bedf push workflow
  [48726794099](https://github.com/ronithrashmikara/project-arrow/actions/runs/48726794099)
  completed successfully. Subsequent V2 requires its own CI run.
- TTVC line regression: selected workbook formulas within 1% (see GHG_VALIDATION.md).
- SLSEA historical and IPCC draft reference catalog (see EMISSION_FACTOR_CATALOG.md).
- SOLID dependency injection and fake storage tests (see SOLID_REVIEW.md).
- Smart Classifier V2 synthetic holdout and development challenge
  (see SMART_CLASSIFIER.md); no actual-bill accuracy claim.
- Local Docker demo, backup/restore, in-process API monitoring and
  synthetic load checks (see ops/README.md).

## Local acceptance (mark only after actually observing)

- [ ] PostgreSQL running, backend /health and /ready database ok.
- [ ] /auth/config returns supabase for secured local setup.
- [ ] Valid test Admin: login, TOTP enrollment, sign out and MFA re-login.
- [ ] Anonymous direct /admin/users returns 401, Admin AAL1 rejected.
- [ ] Restricted DB runtime role is not a table owner/superuser/BYPASSRLS.
- [ ] Hotels register, verify, approve, reminders resolve after renewal.
- [ ] Factor catalog draft, approve only in controlled test and calculate.
- [ ] Peer group match and archive.
- [ ] Audit event has the actual signed-in actor UID; pagination/JSON download.
- [ ] Classifier predicts electricity/diesel/LPG, confirms approved factor.
- [ ] Classifier abstains on mixed bill / maintenance / unknown.
- [ ] Reproduce model evaluation and run unit suite in backend venv.
- [ ] Frontend build/lint and latest CI three jobs pass on nadeera.
- [ ] PR reviewed by team before merge.

## Remaining dependencies (not completed by this handoff)

Shared database and role/tenant integration with other members, real OCR
integration, production deployment, verified local Scope 3 and post-2023
electricity factors, consented and de-identified real bill training/testing,
external notifications if required, full system OWASP and cross-tenant
validation. These cannot be declared complete by isolated synthetic tests.
Preserve .env files locally, never include passwords, tokens or real billing
data in Git. No production or other team branch mutation is authorized here.
