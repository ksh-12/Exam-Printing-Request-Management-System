<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

#[Fillable([
    'student_exam_paper_id',
    'examination_id',
    'student_id',
    'correct_count',
    'incorrect_count',
    'unanswered_count',
    'score',
    'total_points',
    'percentage',
    'review_status',
    'checked_at',
    'finalized_at',
    'finalized_by',
])]
class ExamResult extends Model
{
    public const REVIEW_PENDING = 'pending';
    public const REVIEW_NEEDS_REVIEW = 'needs_review';
    public const REVIEW_DRAFT = 'draft';
    public const REVIEW_FINALIZED = 'finalized';

    protected function casts(): array
    {
        return [
            'score' => 'decimal:2',
            'total_points' => 'decimal:2',
            'percentage' => 'decimal:2',
            'checked_at' => 'datetime',
            'finalized_at' => 'datetime',
        ];
    }

    public function paper(): BelongsTo
    {
        return $this->belongsTo(StudentExamPaper::class, 'student_exam_paper_id');
    }

    public function examination(): BelongsTo
    {
        return $this->belongsTo(Examination::class);
    }

    public function student(): BelongsTo
    {
        return $this->belongsTo(Student::class);
    }

    public function histories(): HasMany
    {
        return $this->hasMany(ExamResultHistory::class)->latest('created_at');
    }
}
