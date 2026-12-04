<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

#[Fillable([
    'name',
    'paper_size',
    'paper_type',
    'printing_mode',
    'printing_sides',
    'pricing_unit',
    'rate_per_unit',
    'is_active',
    'effective_from',
    'effective_to',
    'created_by',
])]
class PrintRate extends Model
{
    use HasFactory, SoftDeletes;

    public const UNIT_PER_PAGE = 'per_page';
    public const UNIT_PER_SHEET = 'per_sheet';

    protected function casts(): array
    {
        return [
            'rate_per_unit' => 'decimal:2',
            'is_active' => 'boolean',
            'effective_from' => 'date',
            'effective_to' => 'date',
        ];
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /** Active rates whose effective window includes the given date. */
    public function scopeApplicable(Builder $query, ?Carbon $date = null): Builder
    {
        $day = ($date ?? now())->toDateString();

        return $query->where('is_active', true)
            ->where(fn (Builder $q) => $q->whereNull('effective_from')->orWhereDate('effective_from', '<=', $day))
            ->where(fn (Builder $q) => $q->whereNull('effective_to')->orWhereDate('effective_to', '>=', $day));
    }
}
