<?php
// Rebuilds laravel-api.zip with forward-slash entry names so Hostinger's
// File Manager extracts a real directory tree (Compress-Archive writes
// backslash separators which extract as literal filenames on Linux).
$src = realpath(__DIR__ . '/upload/laravel-api');
$out = __DIR__ . '/upload/laravel-api.zip';
if (file_exists($out)) unlink($out);

$z = new ZipArchive();
if ($z->open($out, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
    fwrite(STDERR, "cannot create zip\n");
    exit(1);
}
$it = new RecursiveIteratorIterator(
    new RecursiveDirectoryIterator($src, FilesystemIterator::SKIP_DOTS)
);
$n = 0;
foreach ($it as $f) {
    $rel = str_replace('\\', '/', substr($f->getPathname(), strlen($src) + 1));
    $z->addFile($f->getPathname(), $rel);
    $n++;
}
$z->close();
echo "zipped $n files -> $out (" . round(filesize($out) / 1048576, 1) . " MB)\n";
