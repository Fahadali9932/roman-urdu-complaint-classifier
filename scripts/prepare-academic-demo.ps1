# Build-only connected academic demonstration package. No production database or deployment changes.
param([string]$PublicKey = '')
$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location $repoRoot
try {
    $dirty = & git status --porcelain --untracked-files=normal
    if ($LASTEXITCODE -ne 0 -or $dirty) { throw 'Use a clean dedicated demo worktree.' }
    if (Test-Path 'dist') { throw 'Move the existing build to a separate location before preparing.' }
    $backend = 'https://jvbulmmdwovtgaxojxhn.supabase.co'
    if (-not $PublicKey) {
        $PublicKey = Read-Host 'Staging publishable API key (sb_publishable_...)'
    }
    if ($PublicKey -notmatch '^sb_publishable_[A-Za-z0-9_-]+$') {
        throw 'Only the staging project publishable key is accepted. Never use a secret or service-role key.'
    }
    $names = @('VITE_SUPABASE_URL','VITE_SUPABASE_ANON_KEY','VITE_PUBLIC_CITIZEN_ORIGIN','VITE_ACADEMIC_DEMO')
    $old = @{}
    foreach ($name in $names) { $old[$name] = [Environment]::GetEnvironmentVariable($name,'Process') }
    try {
        $env:VITE_SUPABASE_URL = $backend
        $env:VITE_SUPABASE_ANON_KEY = $PublicKey
        # Explicit non-HTTPS sentinel prevents local env files enabling indexing.
        $env:VITE_PUBLIC_CITIZEN_ORIGIN = 'disabled'
        $env:VITE_ACADEMIC_DEMO = 'true'
        & npm.cmd ci
        if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
        & node --test scripts/security-headers.node-check.mjs
        if ($LASTEXITCODE -ne 0) { throw 'Security policy tests failed.' }
        & npm.cmd run build
        if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
        & node scripts/prepare_staging_hosting.mjs
        if ($LASTEXITCODE -ne 0) { throw 'Hosting preflight failed.' }
        $headers = Get-Content -Raw 'dist/_headers'
        if ($headers -notmatch [regex]::Escape($backend) -or $headers -notmatch 'X-Robots-Tag: noindex') { throw 'Incorrect hosting policy.' }
        Write-Host 'Connected academic demo package prepared in dist. No upload or database mutation performed.'
        Write-Host 'Do not publish before staging account/evidence isolation and authenticated device tests are verified.'
    } finally {
        foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name,$old[$name],'Process') }
        $PublicKey = $null
    }
} finally {
    Pop-Location
}
