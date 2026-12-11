# Project Arrow Admin operations

## Local Docker demo

Install Docker Desktop or Docker Engine with the Compose plugin. Create `.env.docker` from `.env.docker.example` and set a new demo database password. Keep that password for subsequent starts of the same database volume.

From the repository root:

```sh
docker compose --env-file .env.docker -f compose.demo.yaml config --quiet
docker compose --env-file .env.docker -f compose.demo.yaml up -d --build
docker compose --env-file .env.docker -f compose.demo.yaml ps
```

Open http://127.0.0.1:8080 and http://127.0.0.1:8080/api/ready. The demo uses a fresh, separate PostgreSQL volume and the synthetic Admin schema from integration tests. It runs prototype mode exclusively on a host loopback port. Existing databases and the shared Auth project are independent of this demo.

The backup service writes a custom-format PostgreSQL archive on startup and every 24 hours to the named backup volume. To create an additional archive and inspect the available files:

```sh
docker compose --env-file .env.docker -f compose.demo.yaml exec backup sh /ops/backup-once.sh
docker compose --env-file .env.docker -f compose.demo.yaml exec backup ls -lh /backups
```

For a restore rehearsal, use the actual archive path printed above and a new database name beginning with `arrow_restore_`.

```sh
docker compose --env-file .env.docker -f compose.demo.yaml exec backup sh /ops/restore-test.sh /backups/ACTUAL_FILE.dump arrow_restore_demo_01
```

The script creates a new database, imports the archive and reports row counts. Retrieve a backup outside the container with `docker compose cp` when needed. Backup retention and off-host storage require a project-specific policy.

To stop the demo while keeping both named volumes:

```sh
docker compose --env-file .env.docker -f compose.demo.yaml down
```

## Shared deployment

Use `compose.yaml` with `.env.deploy.example` copied to `.env.deploy`. Fill in the shared database endpoint, restricted application role, TLS verification settings, Supabase public configuration and intended HTTPS origin. Apply the migrations to the agreed schema first. This deployment requires a real Supabase administrator with MFA and an HTTPS reverse proxy on the deployment host. The container application is exposed on loopback port 8080 for that proxy.

```sh
docker compose --env-file .env.deploy config --quiet
docker compose --env-file .env.deploy up -d --build
```

Backup operations for the shared database need an authorized backup account and durable storage. The demo backup volume is intended for local restore rehearsals.

## Load and monitoring tests

The Admin dashboard shows in-process request counts, recent p95 response time and uptime. The readiness endpoint returns HTTP 503 if PostgreSQL is unavailable. The counters reset when the API process restarts.

CI inserts 500 synthetic hotel rows into its isolated test database and executes concurrent dashboard API cycles. This checks the current Admin API, before the five-year reporting dataset and mobile-network simulation are integrated.

```sh
python ops/load_test.py --users 10 --rounds 5
```

Run that command against the dedicated local test API with the existing integration test environment variables. The script requires an `arrow_test_*` database name and `ARROW_TEST_DATABASE=1`.

## Admin authorization regression tests

Apply `backend/sql/050_admin_security.sql` after migration 040 to existing
Admin databases. For a fresh local Docker demo it is applied at initialization.
For an already-initialized demo, run it from the repository root without
recreating the database volume (PowerShell):

```powershell
Get-Content -Raw .\backend\sql\050_admin_security.sql | docker compose --env-file .env.docker -f compose.demo.yaml exec -T database psql -v ON_ERROR_STOP=1 -U arrow_demo -d arrow_demo
```

The integration suite tests the six roles against Admin endpoints, active-role
checks, MFA assurance, approved-factor calculations, and direct reads/writes
using a non-owner PostgreSQL test role. The fixture includes the legacy
approved-factor policy so the migration is covered by regression tests.
Bearer identity responses are simulated; this is not a live Supabase login or
a complete OWASP assessment. Other modules' tenant-specific APIs require their
own access rules and integration tests. Never run the synthetic test bootstrap
against the shared or production database.

## Audit and reminder review

The Admin Audit logs page uses `GET /audit/page` (25 records per page,
maximum 100 per request). Action, entity, text and inclusive UTC date filters
are applied on the database. The JSON download contains only the current page
and its filter metadata; treat it as confidential Admin data. The older
`GET /audit` array route remains available for existing integrations.

Registration reminders are derived from the current hotel records and support
an expiry window of 1–90 days (default 30). Overdue or unverified registrations
remain visible even with a narrow expiry window. Updating the registration
automatically resolves reminders when the record no longer meets those rules.
These are in-app reminders, not scheduled external notifications.
