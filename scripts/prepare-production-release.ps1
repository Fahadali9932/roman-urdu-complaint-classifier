# Prepare a production build only. Does not publish or mutate either database.
$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location $repoRoot
try {
    $dirty = & git status --porcelain --untracked-files=normal
    if ($LASTEXITCODE -ne 0 -or $dirty) { throw 'Use a clean dedicated release worktree.' }
    if (Test-Path 'dist-public-candidate') { throw 'Existing hosting candidate must be reviewed and moved away first.' }
    $origin = 'https://awaaz-e-awam.pages.dev'
    $backend = 'https://akbwiedtmxjxcjscgitw.supabase.co'
    Write-Host 'Preparation only: production database must pass its release gates before upload.'
    $key = Read-Host 'Production publishable API key (not service-role or secret key)'
    if ($key -notmatch '^sb_publishable_[A-Za-z0-9_-]+$') {
        throw 'Use the modern public publishable key from the production Supabase dashboard.'
    }
    # Limit build inputs to the intended backend and canonical host. Do not write a .env file.
    $oldUrl = $env:VITE_SUPABASE_URL
    $oldKey = $env:VITE_SUPABASE_ANON_KEY
    $oldOrigin = $env:VITE_PUBLIC_CITIZEN_ORIGIN
    try {
        $env:VITE_SUPABASE_URL = $backend
        $env:VITE_SUPABASE_ANON_KEY = $key
        $env:VITE_PUBLIC_CITIZEN_ORIGIN = $origin
        & npm.cmd ci
        if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
        & node --test scripts/security-headers.node-check.mjs
        if ($LASTEXITCODE -ne 0) { throw 'Security policy tests failed.' }
        & npm.cmd run build
        if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
        & node scripts/prepare-public-hosting.mjs --origin $origin --prepare-only
        if ($LASTEXITCODE -ne 0) { throw 'Candidate generation failed.' }
        $header = Get-Content -Raw 'dist-public-candidate/_headers'
        if ($header -notmatch [regex]::Escape($backend) -or $header -notmatch 'X-Robots-Tag: noindex') {
            throw 'Unexpected hosting policy.'
        }
        Write-Host 'Prepared dist-public-candidate. No upload performed.'
        Write-Host 'Do not upload until production readiness, backup/restore rehearsal, authorization and device checks pass.'
    } finally {
        $env:VITE_SUPABASE_URL = $oldUrl
        $env:VITE_SUPABASE_ANON_KEY = $oldKey
        $env:VITE_PUBLIC_CITIZEN_ORIGIN = $oldOrigin
        $key = $null
    }
} finally {
    Pop-Location
}
