<?php

namespace App\Http\Filters\V1;

class FacultyFilter extends QueryFilter
{
    protected const FILTERS = [
        'name',
    ];

    protected array $sortable = [
        'name'      => 'name',
        'createdAt' => 'created_at',
        'updatedAt' => 'updated_at',
    ];

    // /**
    //  * Create a new class instance.
    //  */
    // public function __construct()
    // {
    //     //
    // }

    public function name(string $value): void
    {
        $search = str_replace('*', '%', $value);

        $this->builder->where('name', 'like', $search);
    }
}
