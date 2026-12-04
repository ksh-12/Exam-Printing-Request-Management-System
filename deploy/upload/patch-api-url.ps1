# Rewrites the baked-in API URL inside the STAGED web build (deploy/upload/public_html).
# Run this AFTER you know your Hostinger domain, then upload.
#
# Usage:
#   .\deploy\patch-api-url.ps1 -ApiUrl "https://api.yourdomain.com/api/v1"
param(
    [Parameter(Mandatory = $true)]
    [string]$ApiUrl
)
$ErrorActionPreference = 'Stop'

$staging = Join-Path $PSScriptRoot 'upload\public_html'
if (-not (Test-Path $staging)) { throw "Staging folder not found: $staging" }

$placeholder = 'https://API-DOMAIN-PLACEHOLDER.invalid/api/v1'
$new = $ApiUrl.TrimEnd('/')

$files = Get-ChildItem $staging -Recurse -File -Include *.js,*.html
$count = 0
foreach ($f in $files) {
    $text = [IO.File]::ReadAllText($f.FullName)
    if ($text.Contains($placeholder)) {
        [IO.File]::WriteAllText($f.FullName, $text.Replace($placeholder, $new))
        $count++
        Write-Host "patched: $($f.Name)"
    }
}
if ($count -eq 0) { Write-Host 'WARNING: placeholder not found — was the build already patched?' -ForegroundColor Yellow }
else { Write-Host "`nDone. API URL = $new (patched $count file(s))" -ForegroundColor Green }
