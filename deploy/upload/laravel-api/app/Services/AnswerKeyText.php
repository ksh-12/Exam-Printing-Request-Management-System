<?php

namespace App\Services;

use DOMDocument;
use DOMElement;
use DOMXPath;
use RuntimeException;
use Smalot\PdfParser\Parser as PdfParser;
use Throwable;
use ZipArchive;

/**
 * Turns an answer key document (PDF, Word .docx, Excel .xlsx, CSV or plain
 * text) into text lines that AnswerKeyParser understands.
 */
class AnswerKeyText
{
    public const EXTENSIONS = ['pdf', 'docx', 'xlsx', 'csv', 'txt'];

    private const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

    public function __construct(private OmrClient $omr)
    {
    }

    public static function extension(string $contents, string $name): string
    {
        if (str_starts_with($contents, '%PDF-')) {
            return 'pdf';
        }

        return strtolower(pathinfo($name, PATHINFO_EXTENSION));
    }

    public function extract(string $contents, string $name): string
    {
        return match (self::extension($contents, $name)) {
            'pdf' => $this->pdf($contents, $name),
            'docx' => self::docx($contents),
            'xlsx' => self::table($contents, 'xlsx'),
            'csv' => self::table($contents, 'csv'),
            default => self::plain($contents),
        };
    }

    private function pdf(string $contents, string $name): string
    {
        try {
            $text = (new PdfParser())->parseContent($contents)->getText();
        } catch (Throwable) {
            $text = '';
        }
        if (trim($text) !== '') {
            return $text;
        }

        // Fall back to the OMR service (PyMuPDF) when it is running.
        try {
            return $this->omr->extractText($contents, $name);
        } catch (RuntimeException) {
            throw new RuntimeException('No text was found in that PDF. If it is a scanned image, upload a text-based PDF, Word, Excel or CSV answer key instead.');
        }
    }

    private static function plain(string $contents): string
    {
        $contents = preg_replace('/^\xEF\xBB\xBF/', '', $contents);

        return mb_check_encoding($contents, 'UTF-8') ? $contents : mb_convert_encoding($contents, 'UTF-8', 'Windows-1252');
    }

    /** Spreadsheet / CSV rows become one line each, e.g. ["1", "B"] -> "1. B". */
    private static function table(string $contents, string $extension): string
    {
        $path = tempnam(sys_get_temp_dir(), 'key');
        file_put_contents($path, $contents);
        try {
            $rows = ClassListReader::rows($path, $extension);
        } finally {
            @unlink($path);
        }

        return implode("\n", array_map([self::class, 'joinCells'], $rows));
    }

    /** Paragraphs and table rows of a Word document, in document order. */
    private static function docx(string $contents): string
    {
        $path = tempnam(sys_get_temp_dir(), 'key');
        file_put_contents($path, $contents);
        $zip = new ZipArchive();
        try {
            if ($zip->open($path, ZipArchive::RDONLY) !== true) {
                throw new RuntimeException('The Word file could not be read. Save it as .docx and try again.');
            }
            $document = $zip->getFromName('word/document.xml');
            $numbering = $zip->getFromName('word/numbering.xml');
            $zip->close();
        } finally {
            @unlink($path);
        }
        if ($document === false) {
            throw new RuntimeException('The Word file has no content.');
        }

        $xp = self::xpath($document);
        $formats = $numbering === false ? [] : self::listFormats(self::xpath($numbering));
        $counters = [];
        $lines = [];

        foreach ($xp->query('//w:body//w:p[not(ancestor::w:tbl)] | //w:body//w:tbl[not(ancestor::w:tbl)]') as $node) {
            if ($node->localName === 'tbl') {
                foreach ($xp->query('w:tr', $node) as $tr) {
                    $cells = [];
                    foreach ($xp->query('w:tc', $tr) as $tc) {
                        $parts = [];
                        foreach ($xp->query('.//w:p', $tc) as $p) {
                            $parts[] = self::listPrefix($xp, $p, $formats, $counters) . self::paragraph($xp, $p);
                        }
                        $cells[] = trim(implode(' ', $parts));
                    }
                    $lines[] = self::joinCells($cells);
                }
                continue;
            }

            $text = self::paragraph($xp, $node);
            $prefix = self::listPrefix($xp, $node, $formats, $counters);
            foreach (explode("\n", $text) as $i => $line) {
                $lines[] = ($i === 0 ? $prefix : '') . $line;
            }
        }

        return implode("\n", $lines);
    }

    private static function paragraph(DOMXPath $xp, DOMElement $p): string
    {
        $text = '';
        foreach ($xp->query('.//w:r/w:t | .//w:r/w:tab | .//w:r/w:br | .//w:r/w:cr', $p) as $node) {
            $text .= match ($node->localName) {
                't' => $node->textContent,
                'tab' => "\t",
                default => "\n",
            };
        }

        return $text;
    }

    /**
     * Word's automatic numbering ("1." lists) is not part of the text, so
     * rebuild it for decimal lists.
     *
     * @param array<string, array<int, array{format: string, start: int}>> $formats
     * @param array<string, array<int, int>> $counters
     */
    private static function listPrefix(DOMXPath $xp, DOMElement $p, array $formats, array &$counters): string
    {
        $numId = $xp->query('w:pPr/w:numPr/w:numId', $p)->item(0)?->getAttributeNS(self::W, 'val');
        if ($numId === null || $numId === '' || $numId === '0' || !isset($formats[$numId])) {
            return '';
        }
        $level = (int) ($xp->query('w:pPr/w:numPr/w:ilvl', $p)->item(0)?->getAttributeNS(self::W, 'val') ?? 0);
        $def = $formats[$numId][$level] ?? ['format' => 'decimal', 'start' => 1];

        $counters[$numId][$level] = isset($counters[$numId][$level]) ? $counters[$numId][$level] + 1 : $def['start'];
        foreach (array_keys($counters[$numId]) as $deeper) {
            if ($deeper > $level) {
                unset($counters[$numId][$deeper]);
            }
        }

        return $def['format'] === 'decimal' ? $counters[$numId][$level] . '. ' : '';
    }

    /** @return array<string, array<int, array{format: string, start: int}>> numId => level => format */
    private static function listFormats(DOMXPath $xp): array
    {
        $abstract = [];
        foreach ($xp->query('//w:abstractNum') as $node) {
            foreach ($xp->query('w:lvl', $node) as $lvl) {
                $abstract[$node->getAttributeNS(self::W, 'abstractNumId')][(int) $lvl->getAttributeNS(self::W, 'ilvl')] = [
                    'format' => $xp->query('w:numFmt', $lvl)->item(0)?->getAttributeNS(self::W, 'val') ?? 'decimal',
                    'start' => (int) ($xp->query('w:start', $lvl)->item(0)?->getAttributeNS(self::W, 'val') ?? 1),
                ];
            }
        }

        $formats = [];
        foreach ($xp->query('//w:num') as $num) {
            $abstractId = $xp->query('w:abstractNumId', $num)->item(0)?->getAttributeNS(self::W, 'val');
            if ($abstractId !== null && isset($abstract[$abstractId])) {
                $formats[$num->getAttributeNS(self::W, 'numId')] = $abstract[$abstractId];
            }
        }

        return $formats;
    }

    /** A cell holding only a question number is joined to the next as "N. answer". */
    private static function joinCells(array $cells): string
    {
        $line = '';
        $previous = null;
        foreach ($cells as $cell) {
            $cell = trim((string) $cell);
            if ($cell === '') {
                continue;
            }
            if ($previous === null) {
                $line = $cell;
            } elseif (preg_match('/^\d{1,3}$/', $previous)) {
                $line .= '. ' . $cell;
            } else {
                $line .= ' ' . $cell;
            }
            $previous = $cell;
        }

        return $line;
    }

    private static function xpath(string $xml): DOMXPath
    {
        $dom = new DOMDocument();
        if (!@$dom->loadXML($xml, LIBXML_NONET | LIBXML_COMPACT)) {
            throw new RuntimeException('The file could not be read.');
        }
        $xp = new DOMXPath($dom);
        $xp->registerNamespace('w', self::W);

        return $xp;
    }
}
