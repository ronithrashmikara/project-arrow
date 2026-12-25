# Read-only local secure-mode smoke check. No tokens/passwords requested or printed.
# This does not test actual signed-in MFA or write any application data.
$ErrorActionPreference = 'Stop'
$base = 'http://127.0.0.1:8000'

function Get-Json([string]$Path) {
    Invoke-RestMethod -Uri "$base$Path" -Method Get -TimeoutSec 10
}

$health = Get-Json '/health'
if ($health.status -ne 'ok') { throw 'Backend health did not return ok.' }
Write-Host 'PASS: Backend health'

$ready = Get-Json '/ready'
if ($ready.database -ne 'ok' -or $ready.status -ne 'ok') { throw 'Database not ready.' }
Write-Host 'PASS: Database readiness'

$config = Get-Json '/auth/config'
if ($config.mode -ne 'supabase') { throw 'Secured Supabase mode is required; do not switch to prototype to pass.' }
Write-Host 'PASS: Supabase mode configured'

foreach ($path in @('/admin/users', '/admin/hotels', '/factors', '/audit/page', '/auth/session')) {
    $status = $null
    try {
        $response = Invoke-WebRequest -Uri "$base$path" -Method Get -UseBasicParsing -TimeoutSec 10
        $status = [int]$response.StatusCode
    } catch {
        if ($null -eq $_.Exception.Response) { throw }
        $status = [int]$_.Exception.Response.StatusCode
    }
    if ($status -ne 401) { throw "Expected 401 for anonymous GET $path; got $status." }
    Write-Host "PASS: anonymous GET $path denied (401)"
}
Write-Host 'PASS: all 8 read-only checks. Signed-in MFA and browser checks remain manual.'
