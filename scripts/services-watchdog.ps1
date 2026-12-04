# EPRMS backend watchdog — runs hidden at logon via Task Scheduler.
# Starts Laravel API, the Python OMR service, and the queue worker, then
# supervises them forever: if any process exits/crashes it is restarted.
#
# Register once:
#   schtasks /create /tn "EPRMS Backend" /tr "powershell -WindowStyle Hidden -ExecutionPolicy Bypass -File \"%~dp0services-watchdog.ps1\"" /sc onlogon /f

$ErrorActionPreference = 'Continue'

# Single-instance guard — if another watchdog already supervises the
# services, exit quietly (prevents duplicates across logons / manual runs).
$mutex = New-Object System.Threading.Mutex($false, 'EPRMS-Backend-Watchdog')
$acquired = $false
try { $acquired = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $acquired = $true }
if (-not $acquired) { exit }

$root   = 'C:\laragon\www\FinalProject-Exam_Printing_Request'
$apiDir = Join-Path $root 'laravel-api'
$omrDir = Join-Path $root 'omr-service'
$phpExe = 'C:\laragon\bin\php\php-8.3.16-Win32-vs16-x64\php.exe'
$logDir = Join-Path $root 'storage-logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

$services = @(
    @{
        Name    = 'laravel'
        Exe     = $phpExe
        Args    = 'artisan serve --host=0.0.0.0 --port=8002'
        Dir     = $apiDir
        Port    = 8002   # if already listening, considered healthy — never duplicate
    },
    @{
        Name    = 'omr'
        Exe     = (Join-Path $omrDir '.venv\Scripts\python.exe')
        Args    = '-m uvicorn app:app --host 127.0.0.1 --port 8001'
        Dir     = $omrDir
        Port    = 8001
    },
    @{
        Name    = 'queue'
        Exe     = $phpExe
        Args    = 'artisan queue:work --sleep=2 --tries=1 --timeout=120'
        Dir     = $apiDir
        CmdMatch = 'queue:work'   # a worker started by anyone counts as running
    },
    @{
        # Cloudflare quick tunnel exposing the OMR service to the deployed
        # site. Dies on sleep/network hiccups — the watchdog revives it and
        # omr-tunnel-push registers the fresh URL on the server.
        Name     = 'omr-tunnel'
        Exe      = "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe"
        Args     = 'tunnel --url http://127.0.0.1:8001 --no-autoupdate'
        Dir      = $root
        ProcName = 'cloudflared.exe'
        CmdMatch = 'cloudflared.*tunnel'
    },
    @{
        # ngrok static-domain tunnel — the PRIMARY OMR endpoint. The domain
        # (scripts/ngrok-url.txt) never changes, so the server URL is fixed.
        Name     = 'omr-ngrok'
        Exe      = 'powershell.exe'
        Args     = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$(Join-Path $root 'scripts\omr-ngrok.ps1')`""
        Dir      = $root
        ProcName = 'powershell.exe'
        CmdMatch = 'omr-ngrok'
    },
    @{
        # Watches the tunnel logs and registers the current URL on the
        # deployed site (system_settings.omr_service_url).
        Name     = 'omr-tunnel-push'
        Exe      = 'powershell.exe'
        Args     = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$(Join-Path $root 'scripts\omr-tunnel-push.ps1')`""
        Dir      = $root
        ProcName = 'powershell.exe'
        CmdMatch = 'omr-tunnel-push'
    }
)

$procs = @{}

while ($true) {
    foreach ($svc in $services) {
        # Healthy = our own spawned process alive, OR the port already served,
        # OR a matching process started outside the watchdog — never duplicate.
        $p = $procs[$svc.Name]
        if ($null -ne $p -and -not $p.HasExited) { continue }
        $procs[$svc.Name] = $null

        if ($svc.Port -and (Get-NetTCPConnection -State Listen -LocalPort $svc.Port -ErrorAction SilentlyContinue)) { continue }
        $procName = $svc.ProcName; if (-not $procName) { $procName = 'php.exe' }
        if ($svc.CmdMatch -and (Get-CimInstance Win32_Process -Filter "Name='$procName'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match $svc.CmdMatch })) { continue }

        $stdout = Join-Path $logDir ($svc.Name + '.out.log')
        $stderr = Join-Path $logDir ($svc.Name + '.err.log')
        try {
            $procs[$svc.Name] = Start-Process -FilePath $svc.Exe `
                -ArgumentList $svc.Args `
                -WorkingDirectory $svc.Dir `
                -NoNewWindow `
                -RedirectStandardOutput $stdout `
                -RedirectStandardError $stderr `
                -PassThru
        } catch {
            # Keep looping — retry next cycle.
        }
    }
    Start-Sleep -Seconds 5
}
