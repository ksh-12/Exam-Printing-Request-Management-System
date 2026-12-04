# Builds the Expo web app for Hostinger and stages an upload folder:
#   deploy/upload/public_html/   <- upload everything inside to Hostinger
#
# Usage:  .\deploy\build-web.ps1 -ApiUrl "https://api.yourdomain.com/api/v1"
param(
    [Parameter(Mandatory = $true)]
    [string]$ApiUrl
)
$ErrorActionPreference = 'Stop'

$root    = Split-Path -Parent $PSScriptRoot
$expoDir = Join-Path $root 'expo-app'
$staging = Join-Path $PSScriptRoot 'upload\public_html'

$env:EXPO_PUBLIC_API_URL = $ApiUrl.TrimEnd('/')

Push-Location $expoDir
try {
    npx expo export --platform web --output-dir dist
    if ($LASTEXITCODE -ne 0) { throw 'expo export failed' }
} finally { Pop-Location }

if (Test-Path $staging) { Remove-Item $staging -Recurse -Force }
New-Item -ItemType Directory -Path $staging -Force | Out-Null
Copy-Item (Join-Path $expoDir 'dist\*') $staging -Recurse -Force
Copy-Item (Join-Path $PSScriptRoot 'web.htaccess') (Join-Path $staging '.htaccess') -Force

Write-Host "`nDone. Upload the CONTENTS of this folder to Hostinger public_html:" -ForegroundColor Green
Write-Host "  $staging" -ForegroundColor Cyan
Write-Host "API URL baked in: $env:EXPO_PUBLIC_API_URL"
