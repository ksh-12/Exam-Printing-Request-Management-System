<?php
// One-shot extractor — upload laravel-api.tar.gz NEXT TO the laravel-api
// folder (account home), put this file in public_html/backend/, then open
// /backend/extract.php in a browser. DELETE THIS FILE afterwards.
set_time_limit(600);
error_reporting(E_ALL);
ini_set('display_errors', '1');

$home    = '/home/u317918921/domains/alive-deepskyblue-whale-37.hostingersite.com';
$archive = $home . '/laravel-api.tar.gz';
$dest    = $home;

if (!file_exists($archive)) {
    exit("archive not found: $archive\n");
}

try {
    $phar = new PharData($archive);
    $phar->extractTo($dest, null, true);
    echo "EXTRACTED -> $dest\n";
    echo 'function.php exists: ' . var_export(file_exists($dest . '/laravel-api/vendor/symfony/deprecation-contracts/function.php'), true) . "\n";
    echo 'index.php exists: ' . var_export(file_exists($dest . '/laravel-api/public/index.php'), true) . "\n";
} catch (Throwable $e) {
    echo 'FAILED: ' . $e->getMessage() . "\n";
}
