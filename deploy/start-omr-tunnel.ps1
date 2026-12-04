# Starts the OMR service + Cloudflare tunnel for the deployed site.
# Right-click > "Run with PowerShell" before scanning exams online.
#
# The tunnel URL changes every run. When the cloudflared window shows a
# "https://xxxx.trycloudflare.com" address, update laravel-api/.env on the
# server:  OMR_SERVICE_URL=<that URL>  (token below stays the same).

$root   = Split-Path $PSScriptRoot -Parent
$omrDir = Join-Path $root 'omr-service'
$py     = Join-Path $omrDir '.venv\Scripts\python.exe'
$cf     = "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe"
$token  = 'f9b8bc46ba924165b0a9a226601d8a62'

# 1. OMR service (own window — keep it open)
Start-Process powershell -ArgumentList @(
    '-NoExit', '-Command',
    "cd '$omrDir'; `$env:OMR_SERVICE_TOKEN='$token'; & '$py' -m uvicorn app:app --host 127.0.0.1 --port 8001"
) | Out-Null
Start-Sleep -Seconds 4

# 2. Tunnel (own window — keep it open; it prints the public URL)
Start-Process powershell -ArgumentList @(
    '-NoExit', '-Command', "& '$cf' tunnel --url http://127.0.0.1:8001 --no-autoupdate"
) | Out-Null

Write-Host ''
Write-Host '=============================================='
Write-Host ' OMR + tunnel started in two new windows.'
Write-Host ' In the cloudflared window, find the line like'
Write-Host '   https://xxxx-xxxx.trycloudflare.com'
Write-Host ' then set in laravel-api/.env on the server:'
Write-Host '   OMR_SERVICE_URL=<that URL>'
Write-Host "   OMR_SERVICE_TOKEN=$token"
Write-Host '=============================================='
