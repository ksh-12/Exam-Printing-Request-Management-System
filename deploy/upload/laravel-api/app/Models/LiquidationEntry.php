<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Fillable([
    'liquidation_id',
    'type',
    'amount',
    'payment_method',
    'category',
    'reference_no',
    'description',
    'entry_date',
    'created_by',
])]
class LiquidationEntry extends Model
{
    public const TYPE_COLLECTION = 'collection';
    public const TYPE_EXPENSE = 'expense';

    public const METHODS = ['cash', 'gcash', 'bank_transfer', 'other'];
    public const EXPENSE_CATEGORIES = ['supplies', 'labor', 'utilities', 'other'];

    protected function casts(): array
    {
        return [
            'amount' => 'decimal:2',
            'entry_date' => 'date',
        ];
    }

    public function liquidation(): BelongsTo
    {
        return $this->belongsTo(Liquidation::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
