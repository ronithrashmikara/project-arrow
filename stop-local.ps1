$ErrorActionPreference = 'Stop'
$pidFile = Join-Path $env:TEMP 'project-arrow-local-pids.json'
if (-not (Test-Path -LiteralPath $pidFile)) {
  Write-Host 'No Project Arrow local process list was found.'
  exit 0
}

$processIds = @(Get-Content -LiteralPath $pidFile -Raw | ConvertFrom-Json)
foreach ($processId in $processIds) {
  $process = Get-Process -Id ([int]$processId) -ErrorAction SilentlyContinue
  if ($process) { Stop-Process -Id $process.Id -Force }
}
Remove-Item -LiteralPath $pidFile
Write-Host 'Stopped the processes started by start-local.ps1.'
