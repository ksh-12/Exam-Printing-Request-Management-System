<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Fillable([
    'exam_printing_request_id',
    'file_type',
    'original_name',
    'path',
    'disk',
    'mime_type',
    'size',
    'version',
    'uploaded_by',
])]
#[Hidden(['path', 'disk'])]
class PrintFile extends Model
{
    public const TYPE_QUESTIONNAIRE = 'questionnaire';
    public const TYPE_ANSWER_KEY = 'answer_key';

    public function request(): BelongsTo
    {
        return $this->belongsTo(ExamPrintingRequest::class, 'exam_printing_request_id');
    }

    public function uploader(): BelongsTo
    {
        return $this->belongsTo(User::class, 'uploaded_by');
    }
}
