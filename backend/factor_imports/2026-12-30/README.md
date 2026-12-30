# Project Arrow - supplemental source factors (2026-12-30)

This package adds reproducible import data for 267 reference factors: 216 ADEME
V23.6 food and 51 Australian NGA 2026 factors. It does not contain a production
database dump, user records, secrets, or approval changes.

- ADEME: [Base Carbone V23.6](https://www.data.gouv.fr/datasets/base-carbone-r-2?resource_id=ac6a3044-459c-4520-b85a-7e1740f7cd1f), Licence Ouverte 2.0.
- Australia: [DCCEEW 2026 National Greenhouse Accounts Factors](https://www.dcceew.gov.au/sites/default/files/documents/national-greenhouse-accounts-factors-2026.pdf), CC BY 4.0.
- Each source folder contains source metadata, the import CSV, idempotent DRAFT-only
  psql import, and verification SQL. See its README for boundaries and limitations.
- Run on local PostgreSQL after the project's normal schema setup. The scripts
  expect project_arrow_db. Preview is the default; use -Apply only after review.
- Run from this folder: `powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\Import-All.ps1`
  then `powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\Import-All.ps1 -Apply`.
- Imports run as separate transactions. If one fails, a preceding successful
  import can remain committed. Identical existing rows are skipped on re-run.
- Source validation is not organizational approval. Do not promote these records
  without checking geography, reporting dates, unit, scope and boundary. They are
  not verified Sri Lanka defaults.

The prior 2,205-candidate review-only CSV and local database snapshot are
deliberately excluded. No classifier retraining or application changes.
CSV keys and DRAFT statuses validated; SQL and PowerShell not run against
the user's Windows database here.
