# Exports the local exam_printing_db to deploy/exam_printing_db.sql
# Upload that file via hPanel > phpMyAdmin > Import.
$ErrorActionPreference = 'Stop'

$root   = Split-Path -Parent $PSScriptRoot          # project root
$out    = Join-Path $PSScriptRoot 'exam_printing_db.sql'
$mysqldump = "C:\laragon\bin\mysql\mysql-8.4.3-winx64\bin\mysqldump.exe"
if (-not (Test-Path $mysqldump)) {
    $mysqldump = (Get-ChildItem "C:\laragon\bin\mysql" -Directory |
                  ForEach-Object { Join-Path $_.FullName 'bin\mysqldump.exe' } |
                  Where-Object { Test-Path $_ } | Select-Object -First 1)
}
if (-not $mysqldump) { throw 'mysqldump.exe not found under C:\laragon\bin\mysql' }

& $mysqldump -u root --no-tablespaces --routines --triggers `
    exam_printing_db | Out-File -Encoding utf8 $out

Write-Host "Exported -> $out" -ForegroundColor Green
