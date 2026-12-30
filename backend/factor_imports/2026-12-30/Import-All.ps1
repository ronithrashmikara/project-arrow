param([switch]$Apply)
$ErrorActionPreference = 'Stop'
$applyValue = if ($Apply) { 'true' } else { 'false' }
$psql = (Get-Command psql -CommandType Application -ErrorAction Stop).Source
$sets = @(
    @{ Folder='ademe-v23.6'; Import='Import-ADEME-216-DRAFT.sql'; Verify='Verify-ADEME.sql' }
    @{ Folder='australia-nga-2026'; Import='Import-Australia-DRAFT.sql'; Verify='Verify-Australia.sql' }
)
foreach ($set in $sets) {
    Push-Location (Join-Path $PSScriptRoot $set.Folder)
    try {
        & $psql -X -h 127.0.0.1 -p 5432 -U postgres -d project_arrow_db -v "apply=$applyValue" -f $set.Import
        if ($LASTEXITCODE -ne 0) { throw "Import stopped: $($set.Folder)" }
    } finally { Pop-Location }
}
if ($Apply) {
    Push-Location (Join-Path $PSScriptRoot 'australia-nga-2026')
    try {
        & $psql -X -h 127.0.0.1 -p 5432 -U postgres -d project_arrow_db -f 'Verify-Australia.sql'
        if ($LASTEXITCODE -ne 0) { throw 'Verification failed' }
    } finally { Pop-Location }
    Write-Host 'Both DRAFT import commands completed. Inspect results.' -ForegroundColor Green
} else {
    Write-Host 'Preview complete. No changes committed to PostgreSQL.' -ForegroundColor Green
}
