<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use App\Http\Filters\V1\QueryFilter;
use Illuminate\Database\Eloquent\Builder;

#[Fillable([
    'user_id',
    'request_number',
    'exam_type',
    'exam_title',
    'subject',
    'program',
    'year_level',
    'section',
    'exam_date',
    'pages',
    'copies',
    'paper_size',
    'paper_type',
    'printing_mode',
    'layout',
    'printing_sides',
    'questionnaire_path',
    'answer_key_path',
    'estimated_cost',
    'cost_breakdown',
    'status',
    'remarks',
    'additional_instructions',
    'submitted_at',
    'approved_by',
    'approved_at',
    'completed_at',
    'released_at',
    'archived_at',
])]

class ExamPrintingRequest extends Model
{
    use HasFactory;

    public const STATUS_DRAFT = 'draft';
    public const STATUS_SUBMITTED = 'submitted';
    public const STATUS_UNDER_REVIEW = 'under_review';
    public const STATUS_REVISION_REQUIRED = 'revision_required';
    public const STATUS_RECOMMENDED = 'recommended_for_approval';
    public const STATUS_APPROVED = 'approved';
    public const STATUS_REJECTED = 'rejected';
    public const STATUS_QUEUED = 'queued';
    public const STATUS_PRINTING = 'printing';
    public const STATUS_COMPLETED = 'completed';
    public const STATUS_RELEASED = 'released';

    /** Statuses in which the owning faculty member may edit the request. */
    public const EDITABLE_STATUSES = [self::STATUS_DRAFT, self::STATUS_REVISION_REQUIRED];

    protected static function booted(): void
    {
        static::created(function (ExamPrintingRequest $request) {
            if (!$request->request_number) {
                $request->request_number = sprintf('EPR-%s-%06d', $request->created_at?->format('Y') ?? date('Y'), $request->id);
                $request->saveQuietly();
            }
        });
    }

    protected function casts(): array
    {
        return [
            'exam_date' => 'date',
            'estimated_cost' => 'decimal:2',
            'cost_breakdown' => 'array',
            'submitted_at' => 'datetime',
            'approved_at' => 'datetime',
            'completed_at' => 'datetime',
            'released_at' => 'datetime',
            'archived_at' => 'datetime',
        ];
    }

    /**
     * Get the user that owns the exam printing request.
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function files(): HasMany
    {
        return $this->hasMany(PrintFile::class);
    }

    public function statusHistories(): HasMany
    {
        return $this->hasMany(PrintRequestStatusHistory::class);
    }

    public function reviews(): HasMany
    {
        return $this->hasMany(PrintDocumentReview::class);
    }

    public function approvals(): HasMany
    {
        return $this->hasMany(RequestApproval::class);
    }

    public function printingJob(): HasOne
    {
        return $this->hasOne(PrintingJob::class);
    }

    /** Latest uploaded version of a document type. */
    public function latestFile(string $fileType): ?PrintFile
    {
        return $this->files()->where('file_type', $fileType)->orderByDesc('version')->first();
    }

    public function isEditable(): bool
    {
        return in_array($this->status, self::EDITABLE_STATUSES, true);
    }

    /**
     * Apply query filters.
     */
    public function scopeFilter(
        Builder $builder,
        QueryFilter $filters
    ): Builder {
        return $filters->apply($builder);
    }
}
