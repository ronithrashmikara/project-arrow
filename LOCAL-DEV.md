# Local Project Arrow workspace

For the dated pre-dev build, follow the [README](README.md) after installing dependencies below. The default development servers below remain available for editing. The new -Admin option runs the built gateway, local Python services and Docker PostgreSQL via compose.local.yaml.

The branch apps are collected here under one local workspace. Each role still has its own Vite app and API; the launcher gives them one shared entry page and assigns separate loopback ports.

## Install and build

Use Node.js 24 or 22.13+ and Python 3.12+. This host has Node 23.5.0; all five frontend builds passed here, with npm engine warnings from packages that exclude Node 23. Then, from the repository root:

```powershell
foreach ($app in 'apps\web','apps\owner-web','apps\verifier-web','apps\representative-portal','frontend') {
  Push-Location $app
  npm ci
  Pop-Location
}

python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r apps\api\requirements.txt -r apps\owner-api\requirements.txt -r backend\requirements.txt
```

## Start and stop

```powershell
.\start-local.ps1 -OpenBrowser
```

Open <http://127.0.0.1:5173>. The role links use these ports:

| Workspace | URL | Data/API |
|---|---|---|
| Policy & research | <http://127.0.0.1:5174/policy> | Local deterministic seed API on port 8000 |
| Owner / GM | <http://127.0.0.1:5180> | Local SQLite demo API on port 8010 |
| Hotel reporting | <http://127.0.0.1:5175> | Offline browser storage; OCR service is separate |
| Verifier | <http://127.0.0.1:5176> | Local browser demo state |
| Administration | <http://127.0.0.1:8080> | Requires the PostgreSQL-backed UI/API from `compose.demo.yaml` |

The launcher starts the static workspace, four Vite frontends and, when `.venv` exists, the policy and owner APIs. The administration app is served by its Compose stack, or the built gateway with -Admin. Stop only launcher-owned processes with:

```powershell
.\stop-local.ps1
```

The December 19 demo integrates Sithum's OCR parser refactor and confirmation guard. Hotel reporting stays offline-capable by default. For extraction, install the full OCR stack in its own environment, then start the demo with `-Ocr` (also compatible with `-Built`). Both development and built reporting use port 8020 for OCR. Stop the managed processes using `stop-local.ps1`.

```powershell
python -m venv services\ocr-service\.venv
services\ocr-service\.venv\Scripts\python.exe -m pip install -r services\ocr-service\requirements.txt
.\start-local.ps1 -Ocr -OpenBrowser
```

The OCR engine loads its model weights on first inference. The full OCR dependency and model runtime was not installed as part of this local slice.

## Checks and screenshots

Run the same production builds from each frontend directory with `npm run build`. The local API suites can be rerun with:

```powershell
Push-Location apps\api
..\..\.venv\Scripts\python.exe -m pytest tests -q
Pop-Location

.\.venv\Scripts\python.exe -m pytest apps\owner-api\test_owner_api.py -q

Push-Location backend
..\.venv\Scripts\python.exe -m pytest tests -q --ignore=tests\integration
Pop-Location
```

The PostgreSQL integration tests require a separate test database and are not covered by the unit command above. Capture current UI screenshots and exercise the Owner savings form with:

```powershell
node tools\capture-ui.mjs
```

It writes PNGs to `screenshots\local\` and needs Microsoft Edge installed.

The admin UI/API demo uses PostgreSQL 16. Docker Compose is required; it is not started by the UI launcher:

```powershell
$env:ARROW_DEMO_DB_PASSWORD = 'local-only-demo-password'
docker compose -f compose.demo.yaml up --build
```

## Branch sources

The integration collects the role code from `akarsha` (R5/R6), `ronith` (R2), `savinthi` (R4), `sithum` (R3/OCR) and `nadeera` (R1/backend). `feature/akarsha-policy-cleanup` is retained as a fetched branch; its older policy tree is superseded by `akarsha`. `main`, `dev` and `production` are documentation-only at the fetched revisions.

The apps share the forest palette via `apps/shared/arrow-theme.css`. The current modules are independently runnable demo slices. Authentication, cross-role persistence, the OCR model runtime, production Supabase/RLS, the evidence ledger and testnet anchoring are not made real by this UI integration.
