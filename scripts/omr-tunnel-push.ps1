# OMR tunnel URL pusher — runs hidden, supervised by services-watchdog.ps1.
#
# Two tunnels can expose the local OMR service:
#   1. ngrok static domain  (scripts/ngrok-url.txt) — fixed URL, PRIMARY
#   2. cloudflared quick tunnel — random URL each restart, BACKUP
#
# Every cycle this picks the best LIVE endpoint — ngrok when healthy, else
# the newest cloudflared URL — and registers it on the deployed site
# (POST /api/v1/omr-tunnel, guarded by the OMR token), which stores it in
# system_settings.omr_service_url. Nobody ever edits .env by hand again.

$root      = 'C:\laragon\www\FinalProject-Exam_Printing_Request'
$logDir    = Join-Path $root 'storage-logs'
$apiBase   = 'https://alive-deepskyblue-whale-37.hostingersite.com/api/v1'
$token     = 'f9b8bc46ba924165b0a9a226601d8a62'
$pattern   = 'https://[a-z0-9-]+\.trycloudflare\.com'
$domainFile = Join-Path $root 'scripts\ngrok-url.txt'
$headers   = @{ 'X-OMR-Token' = $token; 'ngrok-skip-browser-warning' = 'true' }

$lastPushed = ''

function Test-Endpoint([string] $url) {
    try {
        $r = Invoke-WebRequest -Uri "$url/health" -Headers @{ 'ngrok-skip-browser-warning' = 'true' } -TimeoutSec 10 -UseBasicParsing
        return $r.StatusCode -eq 200
    } catch { return $false }
}

while ($true) {
    try {
        $desired = $null

        # 1. Primary: the fixed ngrok domain, only when it actually serves.
        $domain = (Get-Content $domainFile -ErrorAction SilentlyContinue | Select-Object -First 1)
        if ($domain) {
            $fixed = 'https://' + ($domain.Trim() -replace '^https?://', '' -replace '/.*$', '')
            if (Test-Endpoint $fixed) { $desired = $fixed }
        }

        # 2. Backup: newest cloudflared URL from the tunnel logs.
        if (-not $desired) {
            $logs = Get-ChildItem (Join-Path $logDir 'omr-tunnel.*.log') -ErrorAction SilentlyContinue |
                Sort-Object LastWriteTime
            $cf = $null
            foreach ($f in $logs) {
                $content = Get-Content $f.FullName -Raw -ErrorAction SilentlyContinue
                if (-not $content) { continue }
                $m = [regex]::Matches($content, $pattern)
                if ($m.Count -gt 0) { $cf = $m[$m.Count - 1].Value }
            }
            if ($cf -and (Test-Endpoint $cf)) { $desired = $cf }
        }

        if ($desired -and $desired -ne $lastPushed) {
            $resp = Invoke-RestMethod -Method Post -Uri "$apiBase/omr-tunnel" `
                -Headers $headers `
                -Body (@{ url = $desired } | ConvertTo-Json) -ContentType 'application/json' `
                -TimeoutSec 20
            if ($resp.success) {
                $lastPushed = $desired
                "$(Get-Date -Format s) registered $desired" | Out-File (Join-Path $logDir 'omr-tunnel-push.log') -Append
            }
        }
    } catch {
        "$(Get-Date -Format s) push failed: $($_.Exception.Message)" |
            Out-File (Join-Path $logDir 'omr-tunnel-push.log') -Append
    }
    Start-Sleep -Seconds 8
}
