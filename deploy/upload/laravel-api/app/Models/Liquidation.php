<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

#[Fillable([
    'liquidation_number',
    'exam_printing_request_id',
    'status',
    'remarks',
    'return_reason',
    'prepared_by',
    'approved_by',
    'submitted_at',
    'approved_at',
])]
class Liquidation extends Model
{
    public const STATUS_DRAFT = 'draft';
    public const STATUS_SUBMITTED = 'submitted';
    public const STATUS_APPROVED = 'approved';
    public const STATUS_RETURNED = 'returned';

    public const STATUSES = [self::STATUS_DRAFT, self::STATUS_SUBMITTED, self::STATUS_APPROVED, self::STATUS_RETURNED];

    protected function casts(): array
    {
        return [
            'submitted_at' => 'datetime',
            'approved_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (Liquidation $liquidation) {
            if (!$liquidation->liquidation_number) {
                $liquidation->liquidation_number = sprintf('LIQ-%s-%04d', $liquidation->created_at?->format('Y') ?? date('Y'), static::max('id') + 1);
            }
        });
    }

    public function request(): BelongsTo
    {
        return $this->belongsTo(ExamPrintingRequest::class, 'exam_printing_request_id');
    }

    public function entries(): HasMany
    {
        return $this->hasMany(LiquidationEntry::class);
    }

    public function preparedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'prepared_by');
    }

    public function approvedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function collectedTotal(): float
    {
        return (float) $this->entries()->where('type', LiquidationEntry::TYPE_COLLECTION)->sum('amount');
    }

    public function expensesTotal(): float
    {
        return (float) $this->entries()->where('type', LiquidationEntry::TYPE_EXPENSE)->sum('amount');
    }
}
