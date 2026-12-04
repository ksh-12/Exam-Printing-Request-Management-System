<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

#[Fillable([
    'exam_printing_request_id',
    'assigned_to',
    'queue_position',
    'status',
    'started_at',
    'completed_at',
    'released_at',
    'released_to',
    'released_by',
    'notes',
])]
class PrintingJob extends Model
{
    public const STATUS_QUEUED = 'queued';
    public const STATUS_PRINTING = 'printing';
    public const STATUS_ON_HOLD = 'on_hold';
    public const STATUS_COMPLETED = 'completed';
    public const STATUS_RELEASED = 'released';

    public const ACTIVE_STATUSES = [self::STATUS_QUEUED, self::STATUS_PRINTING, self::STATUS_ON_HOLD];

    protected function casts(): array
    {
        return [
            'started_at' => 'datetime',
            'completed_at' => 'datetime',
            'released_at' => 'datetime',
        ];
    }

    public function request(): BelongsTo
    {
        return $this->belongsTo(ExamPrintingRequest::class, 'exam_printing_request_id');
    }

    public function assignee(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_to');
    }

    public function releaser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'released_by');
    }

    public function issues(): HasMany
    {
        return $this->hasMany(PrintingIssue::class);
    }
}
