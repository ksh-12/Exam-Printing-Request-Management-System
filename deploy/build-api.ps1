# Packages laravel-api for Hostinger upload:
#   deploy/upload/laravel-api.zip  <- extract OUTSIDE public_html on the server
#
# Copies to a staging dir first, then installs prod deps THERE — the local
# laravel-api keeps its dev dependencies untouched.
$ErrorActionPreference = 'Stop'

$root    = Split-Path -Parent $PSScriptRoot
$apiDir  = Join-Path $root 'laravel-api'
$staging = Join-Path $PSScriptRoot 'upload\laravel-api'
$zipOut  = Join-Path $PSScriptRoot 'upload\laravel-api.zip'

if (Test-Path $staging) { Remove-Item $staging -Recurse -Force }
New-Item -ItemType Directory -Path $staging -Force | Out-Null

# Copy source WITHOUT vendor (reinstalled below), dev state, or secrets.
# scribe.php references classes from a require-dev package — fatal in prod.
robocopy $apiDir $staging /E `
    /XD node_modules tests .git vendor storage .scribe `
    /XF .env .env.* *.apk scribe.php NUL nul .phpunit.result.cache | Out-Null
if ($LASTEXITCODE -gt 7) { throw "robocopy source failed ($LASTEXITCODE)" }

# Storage dirs must exist on the server even though contents stay local.
$storageDirs = @(
    'storage\app', 'storage\app\public', 'storage\app\private',
    'storage\framework', 'storage\framework\cache', 'storage\framework\cache\data',
    'storage\framework\sessions', 'storage\framework\testing', 'storage\framework\views',
    'storage\logs', 'bootstrap\cache'
)
foreach ($d in $storageDirs) {
    New-Item -ItemType Directory -Path (Join-Path $staging $d) -Force | Out-Null
}
robocopy (Join-Path $apiDir 'storage') (Join-Path $staging 'storage') .gitignore /S | Out-Null
Copy-Item (Join-Path $apiDir 'bootstrap\cache\.gitignore') (Join-Path $staging 'bootstrap\cache\') -ErrorAction SilentlyContinue

Push-Location $staging
try {
    composer install --no-dev --optimize-autoloader --no-interaction
    if ($LASTEXITCODE -ne 0) { throw 'composer install failed' }
} finally { Pop-Location }

# Compress-Archive writes backslash entry names which extract as broken flat
# files on Linux — use PHP ZipArchive (forward slashes) instead.
if (Test-Path $zipOut) { Remove-Item $zipOut -Force }
php (Join-Path $PSScriptRoot 'make-zip.php')
if ($LASTEXITCODE -ne 0) { throw 'zip failed' }

$sizeMB = [math]::Round((Get-Item $zipOut).Length / 1MB, 1)
Write-Host "`nDone -> $zipOut ($sizeMB MB)" -ForegroundColor Green
Write-Host 'Extract OUTSIDE public_html (e.g. /home/uXXX/laravel-api), then point'
Write-Host 'the api subdomain document root to laravel-api/public.'
