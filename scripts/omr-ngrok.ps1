# ngrok static-domain tunnel for the OMR service — supervised by
# services-watchdog.ps1. The domain NEVER changes, so the server can keep
# one OMR_SERVICE_URL forever.
#
# The domain lives in scripts/ngrok-url.txt (one line, e.g.
# https://xxxx-yyy.ngrok-free.app). Until that file exists there is nothing
# to tunnel — exit quietly and let the watchdog retry.

$root      = 'C:\laragon\www\FinalProject-Exam_Printing_Request'
$domainFile = Join-Path $root 'scripts\ngrok-url.txt'
$ngrok     = 'C:\laragon\bin\ngrok\ngrok.exe'

$domain = (Get-Content $domainFile -ErrorAction SilentlyContinue | Select-Object -First 1)
if (-not $domain) { exit }
$domain = $domain.Trim() -replace '^https?://', '' -replace '/.*$', ''
if (-not $domain) { exit }

while ($true) {
    & $ngrok http 8001 --url "https://$domain" --log stdout
    Start-Sleep -Seconds 3
}
