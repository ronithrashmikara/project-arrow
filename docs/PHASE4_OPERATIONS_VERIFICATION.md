# Phase 4 - CI/CD, Docker, backup and monitoring evidence

Date: 2026-12-11.

## Verified GitHub Actions baseline

Commit: 96b1efc (Improve classifier robustness and add OCR batch integration contract).
Push workflow run 48728575738: https://github.com/ronithrashmikara/project-arrow/actions/runs/48728575738

All three jobs concluded success. The job steps and logs were read on 2026-12-11.

| Job | Observed result |
|---|---|
| test-backend | 46 unit tests passed |
| PostgreSQL integration and browser tests | 14 integration tests passed; 6 Playwright tests passed; build/lint passed |
| Docker deployment and backup restore | Compose validated; demo started; proxy/readiness/metrics and synthetic hotel creation passed; restore to arrow_restore_ci completed and expected synthetic row count was 1 |
| Load stage (within integration job) | 10 virtual users, 50 cycles, 300 HTTP requests, 0 failed cycles, 1.94 s total; p95 cycle duration 559.95 ms vs 2000 ms test threshold |

The CI load test is a synthetic local dashboard workload using PostgreSQL test data, not mobile latency or a production SLA. A dashboard cycle involves six concurrent API calls; cycle latency is not per-request latency.

The Docker smoke job demonstrated backup recovery of sampled synthetic data. It did not validate production retention, off-host storage, full disaster recovery or live Supabase.

## Current working-tree verification (not yet pushed)

- frontend npm run build: PASS; npm run lint: PASS.
- Direct RequestMetrics checks: counters, p95, empty window, 1000-sample cap passed.
- ops/*.sh shell syntax checks passed; Git tracks LF and local copies are LF.
- ops/load_test.py compiled.
- Full local monitoring test module could not import app.main because psycopg2 is unavailable here. Docker and PostgreSQL binaries are absent; no new container or restore run executed locally.
- Phase 1/2/3 patches and local UI changes are not part of the successful baseline run. The next exact pushed commit must be checked independently.

## Windows final recheck (local demonstration only)

Use the project root, Docker Desktop running, and the existing .env.docker (do not change password for an existing volume). The demo does not use shared data.

```powershell
docker compose --env-file .env.docker -f compose.demo.yaml config --quiet
docker compose --env-file .env.docker -f compose.demo.yaml ps
```

If needed, start/rebuild your demo: docker compose --env-file .env.docker -f compose.demo.yaml up -d --build.
Open http://127.0.0.1:8080/api/ready and http://127.0.0.1:8080. Confirm database/API readiness. See ops/README.md for the backup/restore procedure. Use a fresh arrow_restore_* database and the exact archive path printed by backup-once.sh; never overwrite an existing database or delete volumes. No need to repeat a restore that has already been observed for the same build, unless validating updated behavior.

## Release checklist

- Apply and test Phase 1/2/3 patches in your own branch, keeping unrelated changes separate.
- Verify the local secured login/MFA and regression test results (not just demo prototype).
- Stage intended files only; git diff --cached --check; review diff; commit/push to nadeera, not dev/main.
- Open GitHub Actions and confirm all three jobs pass for the exact new commit.
- Team review before merging; shared deployment and real tenant/security tests remain pending.
