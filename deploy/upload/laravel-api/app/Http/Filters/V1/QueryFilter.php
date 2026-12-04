<?php

namespace App\Http\Filters\V1;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;

abstract class QueryFilter
{

    protected Builder $builder;
    protected Request $request;

    protected array $sortable = [];
    /**
     * Create a new class instance.
     */
    public function __construct(Request $request)
    {
        $this->request = $request;
    }

    public function apply(Builder $builder): Builder
    {
        $this->builder = $builder;

        foreach ($this->request->query() as $key => $value) {
            // Sorting is handled separately from normal filters.
            if ($key === 'sort' && is_string($value)) {
                $this->sort($value);
                continue;
            }

            // Keep Step 12 filtering restrictions.
            if (
                in_array($key, static::FILTERS, true) &&
                is_string($value) &&
                method_exists($this, $key)
            ) {
                $this->$key($value);
            }
        }

        return $this->builder;
    }

    protected function sort(string $value): void
    {
        $sortAttributes = explode(',', $value);

        foreach ($sortAttributes as $sortAttribute) {
            $sortAttribute = trim($sortAttribute);

            if ($sortAttribute === '') {
                continue;
            }

            $direction = str_starts_with($sortAttribute, '-')
                ? 'desc'
                : 'asc';

            $sortAttribute = ltrim($sortAttribute, '-');

            // Ignore any field that is not whitelisted.
            if (!array_key_exists($sortAttribute, $this->sortable)) {
                continue;
            }

            // Translate API names into database column names.
            $column = $this->sortable[$sortAttribute];

            $this->builder->orderBy($column, $direction);
        }
    }
}
