<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Fillable([
    'exam_printing_request_id',
    'reviewer_id',
    'questionnaire_complete',
    'answer_key_complete',
    'specifications_verified',
    'recommendation',
    'remarks',
    'reviewed_at',
])]
class PrintDocumentReview extends Model
{
    public const RECOMMEND_APPROVAL = 'recommend_approval';
    public const RECOMMEND_REJECTION = 'recommend_rejection';
    public const REVISION_REQUIRED = 'revision_required';

    protected function casts(): array
    {
        return [
            'questionnaire_complete' => 'boolean',
            'answer_key_complete' => 'boolean',
            'specifications_verified' => 'boolean',
            'reviewed_at' => 'datetime',
        ];
    }

    public function request(): BelongsTo
    {
        return $this->belongsTo(ExamPrintingRequest::class, 'exam_printing_request_id');
    }

    public function reviewer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reviewer_id');
    }
}
