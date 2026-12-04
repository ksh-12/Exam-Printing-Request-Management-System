<?php

namespace App\Services;

use DOMDocument;
use DOMNode;
use DOMXPath;
use RuntimeException;
use ZipArchive;

/**
 * Reads a class list file (CSV, Excel .xlsx, or a table in a Word .docx)
 * into rows of trimmed cell strings.
 */
class ClassListReader
{
    public const EXTENSIONS = ['csv', 'txt', 'xlsx', 'docx'];

    /** @return list<list<string>> */
    public static function rows(string $path, string $extension): array
    {
        return match (strtolower($extension)) {
            'xlsx' => self::xlsx($path),
            'docx' => self::docx($path),
            default => self::csv($path),
        };
    }

    private static function csv(string $path): array
    {
        $content = preg_replace('/^\xEF\xBB\xBF/', '', (string) file_get_contents($path));
        if (!mb_check_encoding($content, 'UTF-8')) {
            $content = mb_convert_encoding($content, 'UTF-8', 'Windows-1252');
        }

        $firstLine = strtok($content, "\r\n") ?: '';
        $delimiter = ',';
        foreach (["\t", ';'] as $candidate) {
            if (substr_count($firstLine, $candidate) > substr_count($firstLine, $delimiter)) {
                $delimiter = $candidate;
            }
        }

        $stream = fopen('php://temp', 'r+');
        fwrite($stream, $content);
        rewind($stream);
        $rows = [];
        while (($row = fgetcsv($stream, null, $delimiter, '"', '\\')) !== false) {
            $rows[] = array_map(fn ($cell) => trim((string) $cell), $row);
        }
        fclose($stream);

        return $rows;
    }

    private static function xlsx(string $path): array
    {
        $zip = self::open($path);
        $shared = [];
        if (($xml = $zip->getFromName('xl/sharedStrings.xml')) !== false) {
            $xp = self::xpath($xml);
            foreach ($xp->query('//s:si') as $si) {
                $shared[] = self::text($xp, './/s:t', $si);
            }
        }
        $styles = $zip->getFromName('xl/styles.xml');
        $sheet = $zip->getFromName(self::firstSheetPath($zip));
        $zip->close();
        if ($sheet === false) {
            throw new RuntimeException('The workbook has no worksheet.');
        }
        $formats = $styles === false ? [] : self::cellFormats(self::xpath($styles));

        $xp = self::xpath($sheet);
        $rows = [];
        foreach ($xp->query('//s:sheetData/s:row') as $row) {
            $cells = [];
            foreach ($xp->query('s:c', $row) as $cell) {
                $index = self::columnIndex($cell->getAttribute('r')) ?? count($cells);
                $cells[$index] = trim(match ($cell->getAttribute('t')) {
                    's' => $shared[(int) self::text($xp, 's:v', $cell)] ?? '',
                    'inlineStr' => self::text($xp, './/s:t', $cell),
                    'b' => self::text($xp, 's:v', $cell) === '1' ? 'TRUE' : 'FALSE',
                    'str', 'e' => self::text($xp, 's:v', $cell),
                    default => self::formatNumber(self::text($xp, 's:v', $cell), $formats[(int) $cell->getAttribute('s')] ?? ''),
                });
            }
            $rows[] = $cells ? array_map(fn ($i) => $cells[$i] ?? '', range(0, max(array_keys($cells)))) : [];
        }

        return $rows;
    }

    private static function docx(string $path): array
    {
        $zip = self::open($path);
        $xml = $zip->getFromName('word/document.xml');
        $zip->close();
        if ($xml === false) {
            throw new RuntimeException('The document has no content.');
        }

        $xp = self::xpath($xml);
        $rows = [];
        foreach ($xp->query('//w:tbl//w:tr') as $tr) {
            $cells = [];
            foreach ($xp->query('w:tc', $tr) as $tc) {
                $lines = [];
                foreach ($xp->query('.//w:p', $tc) as $p) {
                    $line = '';
                    // Word stores "-" typed as a non-breaking hyphen as its own element.
                    foreach ($xp->query('.//w:t | .//w:noBreakHyphen', $p) as $node) {
                        $line .= $node->localName === 'noBreakHyphen' ? '-' : $node->textContent;
                    }
                    $lines[] = $line;
                }
                $cells[] = trim(preg_replace('/\s+/u', ' ', implode(' ', $lines)));
            }
            $rows[] = $cells;
        }

        // No table: treat each paragraph as a row separated by tabs or commas.
        if (!$rows) {
            foreach ($xp->query('//w:body/w:p') as $p) {
                $line = '';
                foreach ($xp->query('.//w:r/w:t | .//w:r/w:tab', $p) as $node) {
                    $line .= $node->localName === 'tab' ? "\t" : $node->textContent;
                }
                $rows[] = array_map('trim', preg_split(str_contains($line, "\t") ? '/\t+/' : '/,/', $line));
            }
        }

        return $rows;
    }

    /** @return array<int, string> cell style index => number format code */
    private static function cellFormats(DOMXPath $xp): array
    {
        $codes = [49 => '@'];
        foreach ($xp->query('//s:numFmts/s:numFmt') as $fmt) {
            $codes[(int) $fmt->getAttribute('numFmtId')] = $fmt->getAttribute('formatCode');
        }
        $formats = [];
        foreach ($xp->query('//s:cellXfs/s:xf') as $i => $xf) {
            $formats[$i] = $codes[(int) $xf->getAttribute('numFmtId')] ?? '';
        }

        return $formats;
    }

    /**
     * Show a whole number the way Excel displays it for digit/text formats
     * such as 00000 or "MBC2024-"00000, so IDs keep their leading zeros.
     */
    private static function formatNumber(string $value, string $code): string
    {
        if (!preg_match('/^\d+(\.0+)?$/', $value) || $code === '' || $code === '@') {
            return $value;
        }
        preg_match_all('/"([^"]*)"|\\\\(.)|([0#])|(.)/u', explode(';', $code)[0], $tokens, PREG_SET_ORDER);
        $parts = [];
        $zeros = 0;
        foreach ($tokens as $t) {
            if (isset($t[3]) && $t[3] !== '') {
                $parts[] = ['digit', $t[3]];
                $zeros += $t[3] === '0' ? 1 : 0;
            } elseif (isset($t[4]) && $t[4] !== '') {
                if (!in_array($t[4], ['-', ' ', '/', '(', ')', '_'], true)) {
                    return $value;
                }
                $parts[] = ['text', $t[4]];
            } else {
                $parts[] = ['text', $t[1] !== '' ? $t[1] : ($t[2] ?? '')];
            }
        }
        if (!array_filter($parts, fn ($p) => $p[0] === 'digit')) {
            return $value;
        }

        $digits = str_pad(explode('.', $value)[0], $zeros, '0', STR_PAD_LEFT);
        $out = '';
        $first = null;
        for ($i = count($parts) - 1; $i >= 0; $i--) {
            [$type, $text] = $parts[$i];
            if ($type === 'text') {
                $out = $text . $out;
                continue;
            }
            $out = ($digits === '' ? '' : substr($digits, -1)) . $out;
            $digits = (string) substr($digits, 0, -1);
            $first = strlen($out);
        }

        // Digits beyond the placeholders go in front of the first one, as in Excel.
        return $first === null ? $value : substr($out, 0, strlen($out) - $first) . $digits . substr($out, strlen($out) - $first);
    }

    private static function open(string $path): ZipArchive
    {
        $zip = new ZipArchive();
        if ($zip->open($path, ZipArchive::RDONLY) !== true) {
            throw new RuntimeException('The file is not a valid Office document.');
        }

        return $zip;
    }

    private static function xpath(string $xml): DOMXPath
    {
        $dom = new DOMDocument();
        if (!@$dom->loadXML($xml, LIBXML_NONET | LIBXML_COMPACT)) {
            throw new RuntimeException('The file could not be read.');
        }
        $xp = new DOMXPath($dom);
        $xp->registerNamespace('s', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');
        $xp->registerNamespace('w', 'http://schemas.openxmlformats.org/wordprocessingml/2006/main');

        return $xp;
    }

    private static function text(DOMXPath $xp, string $query, DOMNode $context): string
    {
        $text = '';
        foreach ($xp->query($query, $context) as $node) {
            $text .= $node->textContent;
        }

        return $text;
    }

    private static function firstSheetPath(ZipArchive $zip): string
    {
        $workbook = $zip->getFromName('xl/workbook.xml');
        $rels = $zip->getFromName('xl/_rels/workbook.xml.rels');
        if ($workbook && $rels && preg_match('/<(?:\w+:)?sheet\b[^>]*\br:id="([^"]+)"/', $workbook, $sheet)) {
            preg_match_all('/<Relationship\b[^>]*>/', $rels, $tags);
            foreach ($tags[0] as $tag) {
                if (preg_match('/\bId="([^"]+)"/', $tag, $id) && $id[1] === $sheet[1] && preg_match('/\bTarget="([^"]+)"/', $tag, $target)) {
                    $path = ltrim($target[1], '/');

                    return str_starts_with($path, 'xl/') ? $path : 'xl/' . $path;
                }
            }
        }

        return 'xl/worksheets/sheet1.xml';
    }

    private static function columnIndex(string $reference): ?int
    {
        if (!preg_match('/^([A-Z]+)/', strtoupper($reference), $m)) {
            return null;
        }
        $index = 0;
        foreach (str_split($m[1]) as $letter) {
            $index = $index * 26 + (ord($letter) - 64);
        }

        return $index - 1;
    }
}
