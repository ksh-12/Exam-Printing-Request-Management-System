<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Fillable([
    'printing_job_id',
    'reported_by',
    'issue_type',
    'description',
    'status',
    'resolution',
    'resolved_by',
    'resolved_at',
])]
class PrintingIssue extends Model
{
    public const STATUS_OPEN = 'open';
    public const STATUS_RESOLVED = 'resolved';

    public const TYPES = ['paper_jam', 'out_of_ink', 'out_of_paper', 'machine_failure', 'file_problem', 'other'];

    protected function casts(): array
    {
        return ['resolved_at' => 'datetime'];
    }

    public function job(): BelongsTo
    {
        return $this->belongsTo(PrintingJob::class, 'printing_job_id');
    }

    public function reporter(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reported_by');
    }

    public function resolver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'resolved_by');
    }
}
