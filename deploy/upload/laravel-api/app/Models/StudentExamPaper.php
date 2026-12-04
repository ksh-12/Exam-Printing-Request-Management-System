<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

#[Fillable([
    'examination_id',
    'student_id',
    'detected_student_number',
    'uploaded_by',
    'original_name',
    'path',
    'disk',
    'mime_type',
    'size',
    'source_files',
    'processed_image_path',
    'page_images',
    'status',
    'processing_message',
    'quality_score',
    'omr_details',
    'processed_at',
])]
#[Hidden(['path', 'disk', 'source_files', 'processed_image_path', 'page_images'])]
class StudentExamPaper extends Model
{
    public const STATUS_UPLOADED = 'uploaded';
    public const STATUS_PROCESSING = 'processing';
    public const STATUS_PROCESSED = 'processed';
    public const STATUS_NEEDS_REVIEW = 'needs_review';
    public const STATUS_DRAFT = 'draft';
    public const STATUS_FINALIZED = 'finalized';
    public const STATUS_FAILED = 'failed';

    protected function casts(): array
    {
        return [
            'quality_score' => 'float',
            'omr_details' => 'array',
            'source_files' => 'array',
            'page_images' => 'array',
            'processed_at' => 'datetime',
        ];
    }

    public function examination(): BelongsTo
    {
        return $this->belongsTo(Examination::class);
    }

    public function student(): BelongsTo
    {
        return $this->belongsTo(Student::class);
    }

    public function uploader(): BelongsTo
    {
        return $this->belongsTo(User::class, 'uploaded_by');
    }

    public function recognizedAnswers(): HasMany
    {
        return $this->hasMany(RecognizedAnswer::class)->orderBy('question_number');
    }

    public function result(): HasOne
    {
        return $this->hasOne(ExamResult::class);
    }
}
