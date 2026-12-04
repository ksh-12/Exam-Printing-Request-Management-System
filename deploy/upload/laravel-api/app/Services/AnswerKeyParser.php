<?php

namespace App\Services;

/**
 * Reads an official answer key document (plain text extracted from a PDF,
 * a .txt or a .csv) into exam sections and per-question answers.
 *
 * Understands keys laid out as:
 *   PART I - MULTIPLE CHOICE | 20 points
 *   1. B
 *   PART II - TRUE OR FALSE | 10 points
 *   21. FALSE
 *   PART III - MATCHING TYPE | 10 points
 *   31. H - Load Balancer
 *   PART IV - IDENTIFICATION | 10 points
 *   41. API contract
 *   Accepted: API contract; Interface contract
 *   PART V - ENUMERATION | 10 points
 *   46. Give TWO ...
 *   Accept any two: JSON; XML; CSV
 * and simple keys such as "1. B" / "1,B" lines or a bare "BDAC..." string.
 *
 * True/False answers are returned as "T" / "F"; letters as upper case.
 */
class AnswerKeyParser
{
    private const TYPE_KEYWORDS = [
        'multiple_choice' => '/MULTIPLE/i',
        'true_false' => '/TRUE|FALSE/i',
        'matching' => '/MATCH/i',
        'identification' => '/IDENTIF/i',
        'enumeration' => '/ENUMERAT/i',
    ];

    /**
     * Stricter labels for headers without a "PART" prefix, e.g.
     * "MULTIPLE CHOICE (1-40)" or "IDENTIFICATION (81-90) - 1 POINT EACH".
     */
    private const TYPE_LABELS = [
        'multiple_choice' => '/\bMULTIPLE[\s_-]*CHOICE\b/i',
        'true_false' => '/\bTRUE\s*(?:OR|\/|-|AND)\s*FALSE\b/i',
        'matching' => '/\bMATCHING\b/i',
        'identification' => '/\bIDENTIFICATION\b/i',
        'enumeration' => '/\bENUMERATION\b/i',
    ];

    private const LABELS = [
        'multiple_choice' => 'Multiple Choice',
        'true_false' => 'True or False',
        'matching' => 'Matching Type',
        'identification' => 'Identification',
        'enumeration' => 'Enumeration',
    ];

    /**
     * @return array{
     *   sections: array<int, array{title: string, type: string, items: int, points: float, from: int, to: int}>,
     *   items: array<int, array{questionNumber: int, type: string, answer: string}>,
     *   passingPercentage: float|null
     * }
     */
    public function parse(string $text): array
    {
        $lines = array_values(array_filter(
            array_map(fn ($l) => trim(preg_replace('/\s+/u', ' ', $l)), preg_split('/\R/u', $text) ?: []),
            fn ($l) => $l !== '' && !self::isNoise($l),
        ));

        $sections = [];
        $items = [];
        $current = null;          // index into $sections
        $captureFor = null;       // question number whose accepted answers are being read

        foreach ($lines as $line) {
            if (preg_match('/^SCORING\s+GUIDE\b/i', $line)) {
                break;
            }

            if ($header = self::sectionHeader($line)) {
                $sections[] = $header + ['numbers' => []];
                $current = count($sections) - 1;
                $captureFor = null;
                continue;
            }

            $type = $current !== null ? $sections[$current]['type'] : null;

            // Accepted answers for written items ("Accepted: a; b" / "Accept any two: a; b").
            if ($captureFor !== null && preg_match('/^Accept(?:ed)?(?:\s+any\s+\w+)?\s*:\s*(.*)$/i', $line, $m)) {
                $items[$captureFor]['answer'] = trim($m[1]);
                $items[$captureFor]['accepted'] = true;
                continue;
            }

            if ($type === null || in_array($type, ['multiple_choice', 'true_false', 'matching'], true)) {
                $found = self::objectiveItems($line, $type);
                if ($found) {
                    foreach ($found as [$n, $answer, $itemType]) {
                        $items[$n] = ['questionNumber' => $n, 'type' => $itemType, 'answer' => $answer];
                        if ($current !== null) {
                            $sections[$current]['numbers'][] = $n;
                        }
                    }
                    $captureFor = null;
                    continue;
                }
            }

            if (in_array($type, ['identification', 'enumeration'], true) && preg_match('/^(\d{1,3})\s*[.)]\s*(.+)$/u', $line, $m)) {
                $n = (int) $m[1];
                $answer = trim($m[2]);
                $items[$n] = ['questionNumber' => $n, 'type' => $type, 'answer' => $answer, 'accepted' => str_contains(strtoupper($answer), 'ACCEPT')];
                $sections[$current]['numbers'][] = $n;
                $captureFor = $n;
                continue;
            }

            // Wrapped continuation of an accepted-answers list (previous line ended mid-list or mid-parenthesis).
            if ($captureFor !== null && ($items[$captureFor]['accepted'] ?? false)
                && (preg_match('/[;,]\s*$/', $items[$captureFor]['answer'])
                    || substr_count($items[$captureFor]['answer'], '(') > substr_count($items[$captureFor]['answer'], ')'))) {
                $items[$captureFor]['answer'] = rtrim($items[$captureFor]['answer']) . ' ' . $line;
            }
        }

        if (!$items) {
            $items = self::bareSequence($text);
        }

        ksort($items);

        return [
            'sections' => self::finalizeSections($sections, $items),
            'items' => array_values(array_map(fn ($i) => [
                'questionNumber' => $i['questionNumber'],
                'type' => $i['type'],
                // answer_keys.correct_answer is varchar(255).
                'answer' => mb_substr(rtrim(self::cleanTextAnswer($i['answer']), " ;,"), 0, 255),
            ], $items)),
            'passingPercentage' => self::passingPercentage($text),
        ];
    }

    /**
     * Reduce a written-item answer to what scoring needs: an inline
     * "(Accept: a, b)" / "(Accept any two: a, b)" list becomes the
     * semicolon-separated accepted answers; a leading "Sample:" is dropped.
     */
    private static function cleanTextAnswer(string $answer): string
    {
        if (preg_match('/\(\s*Accept(?:ed)?(?:\s+any\s+\w+)?\s*:\s*(.+)\)\s*$/isu', $answer, $m)) {
            return trim((string) preg_replace('/\s*,\s*/', '; ', trim($m[1])));
        }

        return trim((string) preg_replace('/^Sample\s*:\s*/iu', '', $answer));
    }

    private static function isNoise(string $line): bool
    {
        return (bool) preg_match('/^(Page\s+\d+(\s+of\s+\d+)?|EPRMS TEST MATERIAL\b.*)$/i', $line);
    }

    /** @return array{title: string, type: string, total: float|null, perItem: float|null}|null */
    private static function sectionHeader(string $line): ?array
    {
        // Numbered answer lines ("1. B", "81. JSON ...") are never headers.
        if (preg_match('/^\d{1,3}\s*[.)]/', $line)) {
            return null;
        }

        $perItem = preg_match('/(\d+(?:\.\d+)?)\s*(?:pts?|points?)\s*each\b/i', $line, $pm) ? (float) $pm[1] : null;
        $total = $perItem === null && preg_match('/(\d+(?:\.\d+)?)\s*(?:pts?|points?)\b/i', $line, $pm) ? (float) $pm[1] : null;

        // "PART I - MULTIPLE CHOICE | 10 points"
        if (preg_match('/^PART\s+([IVXLC]+|\d+)\s*[-–—:.]?\s*(.+)$/iu', $line, $m)) {
            foreach (self::TYPE_KEYWORDS as $type => $pattern) {
                if (preg_match($pattern, $m[2])) {
                    return [
                        'title' => 'Part ' . strtoupper($m[1]) . ' – ' . self::LABELS[$type],
                        'type' => $type,
                        'total' => $total,
                        'perItem' => $perItem,
                    ];
                }
            }

            return null;
        }

        // Bare labels: "MULTIPLE CHOICE (1-40)", "IDENTIFICATION (81-90) - 1 POINT EACH".
        foreach (self::TYPE_LABELS as $type => $pattern) {
            if (preg_match($pattern, $line)) {
                return [
                    'title' => self::LABELS[$type],
                    'type' => $type,
                    'total' => $total,
                    'perItem' => $perItem,
                ];
            }
        }

        return null;
    }

    /**
     * Every "N. X" answer on a line (some PDFs put several on one line).
     *
     * @return array<int, array{0: int, 1: string, 2: string}>
     */
    private static function objectiveItems(string $line, ?string $type): array
    {
        $pattern = match ($type) {
            'true_false' => '/(?<!\d)(\d{1,3})\s*[.),:]\s*(TRUE|FALSE|T|F)\b/i',
            'matching' => '/(?<!\d)(\d{1,3})\s*[.),:]\s*([A-J])\b/i',
            'multiple_choice' => '/(?<!\d)(\d{1,3})\s*[.),:]\s*([A-J])\b/i',
            default => '/(?<!\d)(\d{1,3})\s*[.),:\t]\s*(TRUE|FALSE|[A-J])\b/i',
        };
        if (!preg_match_all($pattern, $line, $matches, PREG_SET_ORDER)) {
            return [];
        }

        return array_map(function ($m) use ($type) {
            $raw = strtoupper($m[2]);
            $isTf = in_array($raw, ['TRUE', 'FALSE'], true) || $type === 'true_false';
            $answer = $isTf ? ($raw === 'TRUE' || $raw === 'T' ? 'T' : 'F') : $raw;
            $itemType = $type ?? ($isTf ? 'true_false' : (in_array($raw, ['A', 'B', 'C', 'D'], true) ? 'multiple_choice' : 'matching'));

            return [(int) $m[1], $answer, $itemType];
        }, $matches);
    }

    /** Fallback for a bare "BDAC..." key: consecutive letters become items 1..n. */
    private static function bareSequence(string $text): array
    {
        $letters = preg_replace('/[^A-D]/', '', strtoupper($text));
        $items = [];
        foreach (str_split($letters ?: '') as $i => $letter) {
            if ($letter === '') {
                continue;
            }
            $items[$i + 1] = ['questionNumber' => $i + 1, 'type' => 'multiple_choice', 'answer' => $letter];
        }

        return $items;
    }

    /**
     * Emit the parsed sections, then synthesize sections for any parsed items a
     * header didn't cover (keys without "PART"/label headers at all) so the
     * caller can place every answer instead of skipping it.
     */
    private static function finalizeSections(array $sections, array $items): array
    {
        $out = [];
        $covered = [];
        foreach ($sections as $s) {
            $numbers = array_unique($s['numbers']);
            if (!$numbers) {
                continue;
            }
            sort($numbers);
            $count = count($numbers);
            $points = $s['perItem'] ?? ($s['total'] !== null && $count > 0 ? round($s['total'] / $count, 2) : 1.0);
            $out[] = [
                'title' => $s['title'],
                'type' => $s['type'],
                'items' => $count,
                'points' => $points > 0 ? $points : 1.0,
                'from' => $numbers[0],
                'to' => end($numbers),
            ];
            $covered = array_merge($covered, $numbers);
        }

        // Group uncovered items into runs of consecutive numbers of one type.
        $run = null;
        foreach ($items as $n => $item) {
            if (in_array($n, $covered, true)) {
                continue;
            }
            if ($run === null || $run['type'] !== $item['type'] || $n !== $run['to'] + 1) {
                if ($run !== null) {
                    $out[] = $run;
                }
                $run = ['title' => self::LABELS[$item['type']] ?? ucfirst($item['type']), 'type' => $item['type'], 'items' => 0, 'points' => 1.0, 'from' => $n, 'to' => $n];
            }
            $run['items'] += 1;
            $run['to'] = $n;
        }
        if ($run !== null) {
            $out[] = $run;
        }

        usort($out, fn ($a, $b) => $a['from'] <=> $b['from']);

        return $out;
    }

    private static function passingPercentage(string $text): ?float
    {
        if (preg_match('/Passing(?:\s+score)?\s*:?\s*(\d+(?:\.\d+)?)\s*(?:\/|of)\s*(\d+(?:\.\d+)?)/i', $text, $m) && (float) $m[2] > 0) {
            return round((float) $m[1] / (float) $m[2] * 100, 2);
        }

        return null;
    }
}
