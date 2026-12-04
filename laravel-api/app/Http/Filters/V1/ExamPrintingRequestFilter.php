<?php

namespace App\Http\Filters\V1;

class ExamPrintingRequestFilter extends QueryFilter
{

    protected const FILTERS = [
        'status',
        'examType',
        'subject',
        'examDate',
        'createdAt',
        'printingMode',
        'archived',
    ];

    protected array $sortable = [
    'subject'      => 'subject',
    'status'       => 'status',
    'examType'     => 'exam_type',
    'examDate'     => 'exam_date',
    'createdAt'    => 'created_at',
    'updatedAt'    => 'updated_at',
    'pages'        => 'pages',
    'copies'       => 'copies',
];

    /**
     * Create a new class instance.
     */
    // public function __construct()
    // {
    //     //
    // }

    /**
     * Filter by request status.
     */
    public function status(string $value): void
    {
        $statuses = array_filter(array_map(
            'trim',
            explode(',', $value)
        ));

        if ($statuses) {
            $this->builder->whereIn('status', $statuses);
        }
    }

    /**
     * Filter by exam type.
     */
    public function examType(string $value): void
    {
        $types = array_filter(array_map(
            'trim',
            explode(',', $value)
        ));

        if ($types) {
            $this->builder->whereIn('exam_type', $types);
        }
    }

    /**
     * Search by subject using wildcards.
     */
    public function subject(string $value): void
    {
        $search = str_replace('*', '%', $value);

        $this->builder->where('subject', 'like', $search);
    }

    /**
     * Filter by examination date.
     */
    public function examDate(string $value): void
    {
        $this->dateFilter('exam_date', $value);
    }

    /**
     * Filter by creation date.
     */
    public function createdAt(string $value): void
    {
        $this->dateFilter('created_at', $value);
    }

    /**
     * Filter by printing mode.
     */
    public function printingMode(string $value): void
    {
        $this->builder->where('printing_mode', $value);
    }

    /**
     * Show only archived requests when truthy (archived=1).
     */
    public function archived(string $value): void
    {
        if (in_array($value, ['1', 'true'], true)) {
            $this->builder->whereNotNull('archived_at');
        }
    }

    /**
     * Filter by a single date or date range.
     */
    private function dateFilter(string $column, string $value): void
    {
        $dates = array_map('trim', explode(',', $value));

        if (!in_array(count($dates), [1, 2], true)) {
            return;
        }

        foreach ($dates as $date) {
            $parsed = \DateTimeImmutable::createFromFormat(
                '!Y-m-d',
                $date
            );

            if (!$parsed || $parsed->format('Y-m-d') !== $date) {
                return;
            }
        }

        if (count($dates) === 2) {
            $this->builder
                ->whereDate($column, '>=', $dates[0])
                ->whereDate($column, '<=', $dates[1]);
        } else {
            $this->builder->whereDate($column, $dates[0]);
        }
    }

}
