<?php
// One-shot migration runner — upload to public_html/backend/, open
// /backend/migrate.php in a browser ONCE, then DELETE this file.
set_time_limit(300);
error_reporting(E_ALL);
ini_set('display_errors', '1');

$laravel = __DIR__ . '/../../laravel-api';

if (!file_exists($laravel . '/vendor/autoload.php')) {
    exit("laravel-api not found at: $laravel\n");
}

require $laravel . '/vendor/autoload.php';

$app = require $laravel . '/bootstrap/app.php';

$kernel = $app->make(Illuminate\Contracts\Console\Kernel::class);
$status = $kernel->call('migrate', ['--force' => true]);

echo $kernel->output();
exit($status);
