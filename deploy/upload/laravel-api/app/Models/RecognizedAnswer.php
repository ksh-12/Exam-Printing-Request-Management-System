<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Fillable([
    'student_exam_paper_id',
    'question_number',
    'detected_answer',
    'selected_answer',
    'override_mark',
    'awarded_points',
    'status',
    'confidence',
    'fill_ratios',
    'is_corrected',
    'corrected_by',
    'corrected_at',
])]
class RecognizedAnswer extends Model
{
    public const STATUS_ANSWERED = 'answered';
    public const STATUS_BLANK = 'blank';
    public const STATUS_MULTIPLE = 'multiple';
    public const STATUS_UNCERTAIN = 'uncertain';

    /** Statuses that must be verified by the faculty before finalization. */
    public const OVERRIDE_MARKS = ['correct', 'incorrect', 'partial', 'unanswered', 'invalid'];

    public const FLAGGED_STATUSES = [self::STATUS_MULTIPLE, self::STATUS_UNCERTAIN];

    protected function casts(): array
    {
        return [
            'question_number' => 'integer',
            'confidence' => 'float',
            'awarded_points' => 'decimal:2',
            'fill_ratios' => 'array',
            'is_corrected' => 'boolean',
            'corrected_at' => 'datetime',
        ];
    }

    public function paper(): BelongsTo
    {
        return $this->belongsTo(StudentExamPaper::class, 'student_exam_paper_id');
    }
}
