# Read-only production backup. Never restores, migrates, deploys, or prints a credential.
# Run from PowerShell with Docker Desktop and Node 24 available.
param([string]$BackupRoot = (Join-Path $env:USERPROFILE 'Awaaz-Private-Backups'))
$ErrorActionPreference = 'Stop'
$projectRef = 'akbwiedtmxjxcjscgitw'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$root = [IO.Path]::GetFullPath($BackupRoot)
if ($root.TrimEnd('\') -eq $repoRoot.TrimEnd('\') -or
    $root.StartsWith($repoRoot.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Backup destination must be outside the repository.'
}
if (Test-Path (Join-Path $root '.git')) { throw 'Backup destination cannot be a Git repository.' }
if (-not (Get-Command npx.cmd -ErrorAction SilentlyContinue)) { throw 'Windows Node/npm are required.' }
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Docker Desktop is required.' }
docker info --format '{{.ServerVersion}}' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Docker must be running.' }
Write-Host 'This script will export confidential data. Use an encrypted local drive and never upload the backup to GitHub or chat.'
Write-Host 'Copy the production Session pooler connection string from the Supabase Connect dialog; replace the password placeholder and URL-encode reserved password characters.'
$secure = Read-Host 'Production database connection string (hidden)' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
    $url = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
    $uri = [Uri]$url
    if ($uri.Scheme -notin @('postgresql','postgres') -or $uri.Port -ne 5432 -or
        $uri.AbsolutePath -ne '/postgres' -or
        -not $uri.Host.EndsWith('.pooler.supabase.com', [StringComparison]::OrdinalIgnoreCase) -or
        -not $uri.UserInfo.StartsWith("postgres.$projectRef" + ':') -or
        $uri.UserInfo -match '\[YOUR[^\]]*\]' -or $uri.UserInfo.EndsWith(':')) {
        throw 'Expected a production Session pooler URL for this exact project on port 5432. No backup attempted.'
    }
    if ($uri.Query -match '(?i)(?:[?&])sslmode=([^&]+)') {
        if ($Matches[1] -notin @('require','verify-ca','verify-full')) { throw 'TLS is required for database backups.' }
    } else {
        $separator = if ($uri.Query) { '&' } else { '?' }
        $url += $separator + 'sslmode=require'
    }
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    $folder = Join-Path $root ("production-" + $stamp)
    if (Test-Path $folder) { throw 'Backup directory already exists.' }
    New-Item -ItemType Directory -Path $folder -Force | Out-Null
    # Keep raw dump logs private in the backup directory; CLI arguments may be visible to local administrators.
    $help = & npx.cmd --yes supabase@2.122.1 db dump --help 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) { throw 'Supabase CLI help failed.' }
    if ($help -match '(?m)\s--db-url\s') { $remoteFlag = '--db-url' }
    elseif ($help -match '(?m)\s--remote\s') { $remoteFlag = '--remote' }
    else { throw 'Supported database URL flag not found; stop and inspect the CLI version.' }
    function Export-Database([string]$Name,[string[]]$Options) {
        $file = Join-Path $folder $Name
        $log = Join-Path $folder ($Name + '.private.log')
        Write-Host ("Exporting " + $Name)
        & npx.cmd --yes supabase@2.122.1 db dump $remoteFlag $url -f $file @Options *> $log
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path $file) -or (Get-Item $file).Length -eq 0) {
            throw "Export failed: $Name. Review the private log locally; do not share it."
        }
    }
    Export-Database 'roles.sql' @('--role-only')
    Export-Database 'schema.sql' @()
    Export-Database 'data.sql' @('--data-only','--use-copy','-x','storage.buckets_vectors','-x','storage.vector_indexes')
    Export-Database 'history_schema.sql' @('--schema','supabase_migrations')
    Export-Database 'history_data.sql' @('--schema','supabase_migrations','--data-only','--use-copy')
    # Capture managed auth/storage schema as additional evidence, not as a blindly restorable dump.
    Export-Database 'managed_schema.sql' @('--schema','auth,storage')
    $files = Get-ChildItem -LiteralPath $folder -File -Filter '*.sql'
    $manifest = @($files | ForEach-Object {
        [ordered]@{ file = $_.Name; bytes = $_.Length; sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() }
    })
    $manifest | ConvertTo-Json -Depth 3 | Set-Content -LiteralPath (Join-Path $folder 'manifest.json') -Encoding UTF8
    Write-Host 'BACKUP EXPORT COMPLETE. Restore rehearsal is still required.'
    $manifest | ForEach-Object { Write-Host ("{0}: {1} bytes" -f $_.file,$_.bytes) }
    Write-Host 'Keep this folder private. Share only the above file names and sizes, not the SQL, logs, password or connection string.'
} finally {
    $url = $null
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
    $secure.Dispose()
}
