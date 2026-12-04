# Starts the Laravel API + Expo (web & Expo Go) with the CURRENT Wi-Fi IP baked in.
# One command: right-click "Run with PowerShell" or: powershell -File .\start-dev.ps1

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$apiDir = Join-Path $root 'laravel-api'
$appDir = Join-Path $root 'expo-app'

# --- 1. Detect the current LAN IP (prefer the Wi-Fi adapter) -------------------
$ip = (Get-NetIPAddress -AddressFamily IPv4 |
    Where-Object {
        $_.InterfaceAlias -match 'Wi-?Fi|Wireless' -and
        $_.IPAddress -notmatch '^(127\.|169\.254\.)'
    } |
    Select-Object -First 1).IPAddress

if (-not $ip) {
    # Fallback: first non-loopback, non-link-local IPv4
    $ip = (Get-NetIPAddress -AddressFamily IPv4 |
        Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' } |
        Sort-Object InterfaceMetric |
        Select-Object -First 1).IPAddress
}

if (-not $ip) {
    Write-Host 'ERROR: no LAN IP found — connect to Wi-Fi first.' -ForegroundColor Red
    exit 1
}

Write-Host "LAN IP detected: $ip" -ForegroundColor Cyan

# --- 2. Bake the IP into the Expo env files -----------------------------------
Set-Content -Path (Join-Path $appDir '.env')       -Value "EXPO_PUBLIC_API_URL=http://$ip:8002/api/v1`n" -NoNewline
Set-Content -Path (Join-Path $appDir '.env.local') -Value "REACT_NATIVE_PACKAGER_HOSTNAME=$ip`n"        -NoNewline
Write-Host "  expo-app/.env        -> EXPO_PUBLIC_API_URL=http://$ip:8002/api/v1"
Write-Host "  expo-app/.env.local  -> REACT_NATIVE_PACKAGER_HOSTNAME=$ip"

# --- 3. Start Laravel on ALL interfaces (reachable from the phone) -------------
$apiUp = $false
try {
    $r = Invoke-WebRequest -Uri "http://localhost:8002/api/v1/print-rates" -TimeoutSec 3 -UseBasicParsing
    if ($r.StatusCode -in 200,401) { $apiUp = $true }
} catch { if ($_.Exception.Response.StatusCode.value__ -eq 401) { $apiUp = $true } }

if ($apiUp) {
    Write-Host 'Laravel API already running on :8002' -ForegroundColor DarkGray
} else {
    Start-Process powershell -ArgumentList '-NoExit','-Command',"cd '$apiDir'; php artisan serve --host=0.0.0.0 --port=8002"
    Write-Host 'Laravel API starting -> http://0.0.0.0:8002 (new window)' -ForegroundColor Green
}

# --- 4. Start the Python OMR service (Exam Checker scanning) --------------------
$omrDir = Join-Path $root 'omr-service'
$omrUp = $false
try {
    $r = Invoke-WebRequest -Uri 'http://127.0.0.1:8001/health' -TimeoutSec 3 -UseBasicParsing
    if ($r.StatusCode -eq 200) { $omrUp = $true }
} catch {}

if ($omrUp) {
    Write-Host 'OMR service already running on :8001' -ForegroundColor DarkGray
} else {
    Start-Process powershell -ArgumentList '-NoExit','-Command',"cd '$omrDir'; .\.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8001"
    Write-Host 'OMR service starting -> http://127.0.0.1:8001 (new window)' -ForegroundColor Green
}

# --- 5. Start the Laravel queue worker (runs paper recognition jobs) -----------
$workerUp = [bool](Get-CimInstance Win32_Process -Filter "Name='php.exe'" |
    Where-Object { $_.CommandLine -match 'queue:work' })

if ($workerUp) {
    Write-Host 'Queue worker already running' -ForegroundColor DarkGray
} else {
    Start-Process powershell -ArgumentList '-NoExit','-Command',"cd '$apiDir'; php artisan queue:work --sleep=2 --tries=1 --timeout=120"
    Write-Host 'Queue worker starting (new window)' -ForegroundColor Green
}

# --- 6. Start Expo / Metro ------------------------------------------------------
$metroUp = $false
try {
    $r = Invoke-WebRequest -Uri 'http://localhost:8081' -TimeoutSec 3 -UseBasicParsing
    if ($r.StatusCode -eq 200) { $metroUp = $true }
} catch {}

if ($metroUp) {
    Write-Host 'Metro already running on :8081 — restart it to pick up the new .env' -ForegroundColor Yellow
} else {
    Start-Process powershell -ArgumentList '-NoExit','-Command',"cd '$appDir'; npx expo start"
    Write-Host 'Expo starting (new window)' -ForegroundColor Green
}

Write-Host ''
Write-Host 'Done. Once ready:' -ForegroundColor Cyan
Write-Host "  Web app : http://localhost:8081"
Write-Host "  Phone   : Expo Go -> exp://$ip:8081  (or scan the QR in the Expo window)"
Write-Host "  API     : http://$ip:8002/api/v1"
Write-Host ''
Write-Host 'NOTE: in the installed app, use Server -> Change on the login screen'
Write-Host 'and enter your IP with the port, e.g. 10.0.3.242:8002 — no rebuild'
Write-Host 'needed when the IP changes.'
