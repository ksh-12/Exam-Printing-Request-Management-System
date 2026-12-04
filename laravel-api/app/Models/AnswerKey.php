<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Fillable(['examination_id', 'question_number', 'correct_answer', 'points'])]
class AnswerKey extends Model
{
    protected function casts(): array
    {
        return [
            'question_number' => 'integer',
            'points' => 'decimal:2',
        ];
    }

    public function examination(): BelongsTo
    {
        return $this->belongsTo(Examination::class);
    }

    /**
     * Accepted answers for write-in items. The key uses ";" to separate either
     * alternative phrasings (identification) or the list of valid answers
     * (enumeration).
     */
    public function acceptedAnswers(): array
    {
        return array_values(array_filter(
            array_map('trim', explode(';', (string) $this->correct_answer)),
            fn (string $v) => $v !== ''
        ));
    }

    public static function normalizeText(?string $value): string
    {
        $normalized = strtolower((string) $value);
        $normalized = preg_replace('/[^a-z0-9]+/', ' ', $normalized) ?? '';
        $normalized = trim(preg_replace('/\s+/', ' ', $normalized) ?? '');

        return (string) preg_replace('/^(?:the|a|an)\s+/', '', $normalized);
    }

    /**
     * Points earned by a written answer against this key.
     * Identification: matching any accepted variant earns the full points.
     * Enumeration: every distinct valid answer earns 1 point, capped at
     * the item's points.
     */
    public function earnedPoints(?string $selected, string $sectionType = 'identification'): float
    {
        $selected = trim((string) $selected);
        $points = (float) $this->points;
        if ($selected === '' || $points <= 0) {
            return 0.0;
        }

        $accepted = array_map([self::class, 'normalizeText'], $this->acceptedAnswers());

        if ($sectionType === 'enumeration') {
            $earned = 0.0;
            $seen = [];
            foreach (preg_split('/[;,]/', $selected) ?: [] as $part) {
                $normalized = self::normalizeText($part);
                if ($normalized === '' || isset($seen[$normalized])) {
                    continue;
                }
                $seen[$normalized] = true;
                if (in_array($normalized, $accepted, true)) {
                    $earned += 1.0;
                }
            }

            return min($points, $earned);
        }

        return in_array(self::normalizeText($selected), $accepted, true) ? $points : 0.0;
    }
}
