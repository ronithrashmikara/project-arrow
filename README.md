# Project Arrow · 19 December 2026

**December 19 update:** Hotel Reporting now includes Sithum’s OCR parser refactor and stricter human confirmation checks. Offline entry still works without OCR. After [setting up the separate model environment](LOCAL-DEV.md), add `-Ocr` to the Windows startup command. The portal build and three confirmation tests passed. Full model inference remains unverified.

**Database handoff:** [Mapping and acceptance queries](docs/database/README.md) · [PostgreSQL reference schema](docs/database/arrow-reference.sql) · [Rollback checks](docs/database/check.sql). This is a design reference, not a live database migration. The existing synthetic datasets are unchanged. The video and screenshots below document the December 12 demo.

How much carbon did a guest night cost this year? Which changes would bring that number down? This build lets you explore those questions with a fictional Sri Lankan hotel.

[Watch the 12 December walkthrough](Arrow-12-12-26.mp4) · [Browse the screenshots](screenshots/local) · [Download the sample inventory](screenshots/local/Arrow-inventory.pdf) · [Read the original proposal](PROPOSAL.md)

![Project Arrow workspace](screenshots/local/workspace.png)

## Try the owner workflow

Open **Owner / GM**. The sample property recorded 258.36 tonnes of CO₂e across 19,130 guest nights. The private rank compares its intensity with eleven fictional peers.

1. Open **Forecast & models** and run **Train & evaluate**. The app compares LightGBM with last year's monthly values and keeps the lower holdout error. The seasonal baseline won with 2.26% MAPE against 3.10% for LightGBM. The range is illustrative.
2. In **What-if savings**, choose **Whole property**. With LKR 1 million invested and LKR 200,000 saved each year, simple payback is five years. Switch to 2027 to apply this year's scope proportions to forecast totals.
3. Save a carbon budget, move the target slider and sign a draft month as **Demo Manager**. Check the audit trail. The browser stores the target percentage. SQLite stores the budget and sign-offs.
4. Export HTML, PDF or CSV. Generate a guest receipt and scan its QR to read the allocation. The code carries an unverified estimate.

![Owner dashboard](screenshots/local/owner-gm.png)

| Planning | Reporting |
| --- | --- |
| ![Forecast](screenshots/local/forecast.png) | ![Budget](screenshots/local/governance.png) |
| ![Scenario](screenshots/local/owner-savings-scenario.png) | ![Guest receipt](screenshots/local/receipts.png) |

## Run this build on Windows

Install Node and Python using the [local setup guide](LOCAL-DEV.md). Run the commands below from the repository root after installing dependencies. The admin option expects Docker Engine and Compose in an Ubuntu WSL 2 distribution. It starts a dedicated PostgreSQL 16 container on loopback port 55432. Keep the generated runtime/admin.env with the database volume and out of Git.

```powershell
.\.venv\Scripts\python.exe -m pip install -r apps/owner-api/requirements-ml.txt
foreach ($app in 'apps/web','apps/owner-web','apps/verifier-web','apps/representative-portal','frontend') {
  npm --prefix $app run build
}
.\start-local.ps1 -Admin -OpenBrowser
```

Use `-Built` in place of `-Admin` to skip the database and admin app. Use `.\stop-local.ps1` to stop the Windows services. Stop PostgreSQL separately with `wsl -d Ubuntu -u root -- docker compose --env-file runtime/admin.env -f compose.local.yaml stop`.

| Local workspace | What to explore |
| --- | --- |
| [Start here](http://127.0.0.1:5173) | Animated terrain and the owner API summary |
| [Owner](http://127.0.0.1:5180) | [Model history](screenshots/local/models.png) and [audit trail](screenshots/local/audit.png) |
| [Administration](http://127.0.0.1:5181) | [Hotel register](screenshots/local/administration.png) |
| [Hotel reporting](http://127.0.0.1:5175) | [Manual entry and offline drafts](screenshots/local/hotel-reporting.png) |
| [Verifier](http://127.0.0.1:5176) | [Evidence workflow](screenshots/local/verifier.png) |
| [Policy and research](http://127.0.0.1:5174/policy) | [National overview](screenshots/local/policy-research.png) |

## What this build proves

The local gateway serves the compiled apps. The Owner API evaluates models daily while running, stores evaluation snapshots and accepts manual background jobs. A restart marks interrupted jobs as failed and queues one replacement evaluation. The demo uses synthetic 2025 training and 2026 holdout data with observed holdout occupancy.

The apps retain separate data stores. A hotel entered by an admin will not automatically appear in Owner. The reporting portal supports offline work without the separate OCR weights. Production work includes shared property records, authenticated approvals, public proof verification, real hotel validation, durable job retries and deployable model artifacts. See [Ronith's scope](YOUR-WORK.md) for the original assignment.

The walkthrough combines browser recordings and scrolling screenshots. The shot timings in tools/edit-tour.mjs match the original local recording. New captures through tools/tour.mjs write demo records and need fresh edit timings.
