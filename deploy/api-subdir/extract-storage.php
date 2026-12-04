<?php
// One-shot extractor for print-requests.tar.gz — upload the .tar.gz to
// laravel-api/ (beside storage/), put THIS file in public_html/backend/,
// open /backend/extract-storage.php once, then DELETE this file and the archive.
set_time_limit(300);
error_reporting(E_ALL);
ini_set('display_errors', '1');

$laravel = __DIR__ . '/../../laravel-api';
$archive = $laravel . '/print-requests.tar.gz';
$dest    = $laravel . '/storage/app/private';

if (!file_exists($archive)) {
    exit("archive not found: $archive\n");
}

try {
    $phar = new PharData($archive);
    $phar->extractTo($dest, null, true);
    echo "EXTRACTED -> $dest\n";
    echo '257 dir: ' . var_export(is_dir($dest . '/print-requests/257'), true) . "\n";
    echo '262 dir: ' . var_export(is_dir($dest . '/print-requests/262'), true) . "\n";
} catch (Throwable $e) {
    echo 'FAILED: ' . $e->getMessage() . "\n";
}
