# ============================================================
# EPRMS - HOSTINGER API URL PATCH SCRIPT
# Expo / React Native Web Deployment
# ============================================================
#
# Purpose:
# Replace invalid API URLs in the staged Expo web build.
#
# Run this script from the expo-app project root.
#
# Usage:
# .\deploy\patch-api-url.ps1 -ApiUrl "https://alive-deepskyblue-whale-37.hostingersite.com/api/v1"
#
# ============================================================

param(
    [Parameter(Mandatory = $true)]
    [string]$ApiUrl
)

$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "============================================" -ForegroundColor Cyan
Write-Host " EPRMS HOSTINGER API URL PATCHER" -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan
Write-Host ""

# ------------------------------------------------------------
# STEP 1: Validate API URL
# ------------------------------------------------------------

$newApiUrl = $ApiUrl.Trim().TrimEnd("/")

try {
    $parsedUrl = [System.Uri]$newApiUrl
}
catch {
    throw "Invalid API URL: $newApiUrl"
}

if (
    -not $parsedUrl.IsAbsoluteUri -or
    $parsedUrl.Scheme -ne "https" -or
    [string]::IsNullOrWhiteSpace($parsedUrl.Host)
) {
    throw "Please provide a valid HTTPS API URL."
}

Write-Host "Target API URL:" -ForegroundColor Yellow
Write-Host $newApiUrl -ForegroundColor Green
Write-Host ""

# ------------------------------------------------------------
# STEP 2: Locate staged frontend build
# ------------------------------------------------------------

$staging = Join-Path $PSScriptRoot "upload\public_html"

if (-not (Test-Path -LiteralPath $staging -PathType Container)) {
    throw "Staging folder not found: $staging"
}

Write-Host "Staging folder found:" -ForegroundColor Green
Write-Host $staging
Write-Host ""

# ------------------------------------------------------------
# STEP 3: URLs to replace
# ------------------------------------------------------------

$oldApiUrls = @(
    "https://API-DOMAIN-PLACEHOLDER.invalid/api/v1",
    "https://api.alive-deepskyblue-whale-37.hostingersite.com/api/v1"
)

# ------------------------------------------------------------
# STEP 4: Find JavaScript and HTML files
# ------------------------------------------------------------

$files = @(
    Get-ChildItem -LiteralPath $staging -Recurse -File |
    Where-Object {
        $_.Extension -in @(".js", ".html", ".mjs")
    }
)

if ($files.Count -eq 0) {
    throw "No JavaScript or HTML files found in staging."
}

Write-Host "Files found: $($files.Count)" -ForegroundColor Cyan
Write-Host "Searching for invalid API URLs..."
Write-Host ""

# ------------------------------------------------------------
# STEP 5: Replace invalid URLs
# ------------------------------------------------------------

$patchedFiles = 0
$totalReplacements = 0

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

foreach ($file in $files) {

    $originalText = [System.IO.File]::ReadAllText(
        $file.FullName
    )

    $updatedText = $originalText
    $fileReplacements = 0

    foreach ($oldUrl in $oldApiUrls) {

        if ($oldUrl -eq $newApiUrl) {
            continue
        }

        $occurrences = (
            $updatedText.Split(
                @($oldUrl),
                [System.StringSplitOptions]::None
            ).Count - 1
        )

        if ($occurrences -gt 0) {

            $updatedText = $updatedText.Replace(
                $oldUrl,
                $newApiUrl
            )

            $fileReplacements += $occurrences
        }
    }

    if ($fileReplacements -gt 0) {

        [System.IO.File]::WriteAllText(
            $file.FullName,
            $updatedText,
            $utf8NoBom
        )

        $patchedFiles++
        $totalReplacements += $fileReplacements

        Write-Host "PATCHED: $($file.Name)" -ForegroundColor Green
        Write-Host "Replacements: $fileReplacements"
    }
}

# ------------------------------------------------------------
# STEP 6: Report result
# ------------------------------------------------------------

Write-Host ""
Write-Host "============================================" -ForegroundColor Cyan

if ($patchedFiles -gt 0) {

    Write-Host "API URL PATCH SUCCESSFUL!" -ForegroundColor Green

    Write-Host ""
    Write-Host "Files patched: $patchedFiles"
    Write-Host "Total replacements: $totalReplacements"

    Write-Host ""
    Write-Host "New API URL:"
    Write-Host $newApiUrl -ForegroundColor Green

    Write-Host ""
    Write-Host "Upload the contents of this folder to Hostinger:"
    Write-Host $staging -ForegroundColor Yellow

}
else {

    Write-Host "NO API URL WAS REPLACED." -ForegroundColor Yellow

    Write-Host ""
    Write-Host "Possible reasons:"
    Write-Host "1. The build already contains the correct API URL."
    Write-Host "2. The build uses a different invalid URL."
    Write-Host "3. Expo needs to be rebuilt with the correct environment variable."

    Write-Host ""
    Write-Host "Check the Expo environment configuration before deployment."
}

Write-Host "============================================" -ForegroundColor Cyan
Write-Host ""   