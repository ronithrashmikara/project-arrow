param([switch]$OpenBrowser, [switch]$Built, [switch]$Admin, [switch]$Ocr)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSCommandPath
$pidFile = Join-Path $env:TEMP 'project-arrow-local-pids.json'
$started = [System.Collections.Generic.List[int]]::new()

function Start-CheckedProcess([string]$FilePath, [string[]]$ArgumentList, [string]$WorkingDirectory) {
  $process = Start-Process -FilePath $FilePath -ArgumentList $ArgumentList -WorkingDirectory $WorkingDirectory -WindowStyle Hidden -PassThru
  $script:started.Add($process.Id)
}

function Assert-PortAvailable([int]$Port) {
  $listener = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($listener) { throw "Port $Port is already listening (PID $($listener.OwningProcess)). Stop that service or change its configured port." }
}

$apps = @(
  @{ Name = 'Policy & Research'; Path = 'apps\web'; Port = 5174 },
  @{ Name = 'Owner / GM'; Path = 'apps\owner-web'; Port = 5180 },
  @{ Name = 'Verifier'; Path = 'apps\verifier-web'; Port = 5176 },
  @{ Name = 'Hotel Reporting'; Path = 'apps\representative-portal'; Port = 5175 }
)

foreach ($app in $apps) {
  $appPath = Join-Path $root $app.Path
  if (-not (Test-Path (Join-Path $appPath 'node_modules\vite\bin\vite.js'))) {
    throw "Dependencies are missing for $($app.Name). Run npm ci in $($app.Path) first."
  }
  Assert-PortAvailable $app.Port
}
Assert-PortAvailable 5173
if ($Ocr) {
  Assert-PortAvailable 8020
  $ocrPath = Join-Path $root 'services\ocr-service'
  $ocrPython = Join-Path $ocrPath '.venv\Scripts\python.exe'
  if (!(Test-Path $ocrPython)) { throw 'Set up the OCR environment in LOCAL-DEV.md first.' }
  Push-Location $ocrPath
  try {
    & $ocrPython -c 'import uvicorn, paddleocr, paddle, torch, transformers, app.main'
    if ($LASTEXITCODE) { throw 'OCR dependencies are incomplete. Follow LOCAL-DEV.md or omit -Ocr for offline reporting.' }
  } finally { Pop-Location }
}
$python = Join-Path $root '.venv\Scripts\python.exe'
if (Test-Path $python) {
  Assert-PortAvailable 8000
  Assert-PortAvailable 8010
}

if ($Admin) {
  Assert-PortAvailable 5181
  Assert-PortAvailable 8030
  $Built = $true
  $config = Join-Path $root 'runtime/admin.env'
  if (!(Test-Path $config)) {
    New-Item -ItemType Directory -Force (Join-Path $root 'runtime') | Out-Null
    "ARROW_DEMO_DB_PASSWORD=$([guid]::NewGuid().ToString('N'))" | Set-Content $config -Encoding ascii
  }
  wsl.exe -d Ubuntu -u root -- docker info 2>&1 | Out-Null
  if ($LASTEXITCODE) {
    Start-Process -FilePath wsl.exe -ArgumentList @('-d','Ubuntu','-u','root','--','dockerd','--log-level=warn') -WindowStyle Hidden
    Start-Sleep -Seconds 6
  }
  Push-Location $root
  try {
    wsl.exe -d Ubuntu -u root -- docker compose --env-file runtime/admin.env -f compose.local.yaml up -d --wait
    if ($LASTEXITCODE) { throw 'Database startup failed' }
  } finally { Pop-Location }
}
if ($Built) {
  $arguments = @('tools/serve.mjs')
  if ($Admin) { $arguments += '--admin' }
  Start-CheckedProcess 'node' $arguments $root
} else {
$launchpadPath = Join-Path $root 'apps\launchpad'
Start-CheckedProcess 'python' @('-m','http.server','5173','--bind','127.0.0.1') $launchpadPath
foreach ($app in $apps) {
  $appPath = Join-Path $root $app.Path
  Start-CheckedProcess 'node' @('node_modules/vite/bin/vite.js','--host','127.0.0.1') $appPath
}

}
if (Test-Path $python) {
  Start-CheckedProcess $python @('-m','uvicorn','app.main:app','--host','127.0.0.1','--port','8000') (Join-Path $root 'apps\api')
  $previousDB = $env:ARROW_DB_PATH
  $env:ARROW_DB_PATH = Join-Path $root 'runtime/pre-dev-2026-12-12.sqlite3'
  Start-CheckedProcess $python @('-m','uvicorn','main:app','--host','127.0.0.1','--port','8010') (Join-Path $root 'apps\owner-api')
  $env:ARROW_DB_PATH = $previousDB
} else {
  Write-Warning 'The local Python environment is not set up. The two API-backed dashboards will show an API connection error until you follow LOCAL-DEV.md.'
}

if ($Admin) {
  $keys = 'DB_HOST','DB_PORT','DB_NAME','DB_USER','DB_PASSWORD','ARROW_AUTH_MODE','ARROW_ALLOWED_ORIGINS'
  $prior = @{}
  foreach ($key in $keys) { $prior[$key] = [Environment]::GetEnvironmentVariable($key) }
  $env:DB_HOST='127.0.0.1'
  $env:DB_PORT='55432'
  $env:DB_NAME='arrow_demo'
  $env:DB_USER='arrow_demo'
  $env:DB_PASSWORD=(Get-Content $config).Split('=')[1]
  $env:ARROW_AUTH_MODE='prototype'
  $env:ARROW_ALLOWED_ORIGINS='http://127.0.0.1:5181'
  Start-CheckedProcess $python @('-m','uvicorn','app.main:app','--host','127.0.0.1','--port','8030','--no-proxy-headers') (Join-Path $root 'backend')
  foreach ($key in $keys) { [Environment]::SetEnvironmentVariable($key,$prior[$key]) }
}
if ($Ocr) {
  Start-CheckedProcess $ocrPython @('-m','uvicorn','app.main:app','--host','127.0.0.1','--port','8020') $ocrPath
}
$started | ConvertTo-Json | Set-Content -LiteralPath $pidFile -Encoding ascii
Write-Host 'Project Arrow local UI started at http://127.0.0.1:5173'
Write-Host "Started process IDs saved to $pidFile"
if ($OpenBrowser) { Start-Process 'http://127.0.0.1:5173' }
