<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\ExamPrintingRequest as PrintRequest;
use App\Models\PrintingIssue;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * @group Reports
 *
 * Printing reports, CSV export, and printing demand prediction.
 */
class ReportController extends APIController
{
    public function printing(Request $request): JsonResponse
    {
        if (!$this->isAble('view-reports', PrintRequest::class)) {
            return $this->notAuthorized('You are not authorized to view reports.');
        }

        $query = $this->rangeQuery($request);
        $rows = (clone $query)->get(['id', 'status', 'pages', 'copies', 'paper_size', 'estimated_cost', 'created_at']);
        $counted = $rows->whereNotIn('status', [PrintRequest::STATUS_DRAFT, PrintRequest::STATUS_REJECTED]);

        $issues = PrintingIssue::query()
            ->whereHas('job', fn (Builder $q) => $q->whereIn('exam_printing_request_id', $rows->pluck('id')))
            ->get(['issue_type']);

        return $this->ok('Printing report', [
            'totals' => [
                'requests' => $rows->count(),
                'copies' => (int) $counted->sum('copies'),
                'pages' => (int) $counted->sum(fn ($r) => $r->pages * $r->copies),
                'estimatedCost' => round((float) $counted->sum('estimated_cost'), 2),
                'issues' => $issues->count(),
            ],
            'byStatus' => $rows->countBy('status'),
            'byMonth' => self::monthly($query),
            'byPaperSize' => $counted->groupBy('paper_size')->map(fn ($g, $size) => ['paperSize' => $size, 'copies' => (int) $g->sum('copies')])->values(),
            'issuesByType' => $issues->countBy('issue_type')->map(fn ($count, $type) => ['issueType' => $type, 'count' => $count])->values(),
        ]);
    }

    public function exportPrinting(Request $request): StreamedResponse|JsonResponse
    {
        if (!$this->isAble('view-reports', PrintRequest::class)) {
            return $this->notAuthorized('You are not authorized to export reports.');
        }

        $query = $this->rangeQuery($request)->with('user')->orderBy('id');

        return response()->streamDownload(function () use ($query) {
            $out = fopen('php://output', 'w');
            fputcsv($out, ['Request No.', 'Faculty', 'Subject', 'Exam Type', 'Program', 'Year', 'Section', 'Exam Date', 'Pages', 'Copies', 'Paper Size', 'Paper Type', 'Mode', 'Layout', 'Estimated Cost', 'Status', 'Submitted', 'Released']);
            $query->chunk(500, function ($chunk) use ($out) {
                foreach ($chunk as $r) {
                    fputcsv($out, [
                        $r->request_number, $r->user?->name, $r->subject, $r->exam_type, $r->program, $r->year_level, $r->section,
                        $r->exam_date?->format('Y-m-d'), $r->pages, $r->copies, $r->paper_size, $r->paper_type, $r->printing_mode,
                        $r->printing_sides, $r->estimated_cost, $r->status, $r->submitted_at?->toDateTimeString(), $r->released_at?->toDateTimeString(),
                    ]);
                }
            });
            fclose($out);
        }, 'printing-report-' . now()->format('Ymd-His') . '.csv', ['Content-Type' => 'text/csv']);
    }

    /**
     * Printing Demand Prediction
     *
     * Forecasts copies per month using least-squares linear regression on the
     * last 12 months of non-draft requests (by exam month), blended 50/50 with a
     * 3-month moving average to dampen outliers. Values are never negative.
     */
    /**
     * Admin-only aggregate of Exam Checker activity. Student-level scores stay
     * private to the owning faculty; only counts and averages are returned.
     */
    public function checkingResults(): JsonResponse
    {
        if (auth('api')->user()?->role !== 'admin') {
            return $this->notAuthorized('Checking results are restricted to administrators.');
        }

        $results = \App\Models\ExamResult::query();
        $finalized = (clone $results)->where('review_status', 'finalized');

        return $this->ok('Checking results summary', [
            'examinations' => \App\Models\Examination::count(),
            'papersChecked' => \App\Models\StudentExamPaper::whereIn('status', ['processed', 'needs_review', 'draft', 'finalized'])->count(),
            'finalized' => (clone $finalized)->count(),
            'inProgress' => (clone $results)->whereIn('review_status', ['pending', 'draft'])->count(),
            'needsReview' => (clone $results)->where('review_status', 'needs_review')->count(),
            'avgPercentage' => round((float) (clone $finalized)->avg('percentage'), 1),
            'manualOverrides' => \App\Models\RecognizedAnswer::where('is_corrected', true)->count(),
            'recentExams' => \App\Models\Examination::with('faculty:id,name')->latest('id')->limit(8)->get()
                ->map(fn ($e) => [
                    'title' => $e->title,
                    'faculty' => $e->faculty?->name,
                    'examDate' => $e->exam_date?->toDateString(),
                    'papers' => $e->papers()->count(),
                    'finalized' => $e->results()->where('review_status', 'finalized')->count(),
                ])->values(),
        ]);
    }

    public function demandForecast(Request $request): JsonResponse
    {
        if (!$this->isAble('view-reports', PrintRequest::class)) {
            return $this->notAuthorized('You are not authorized to view reports.');
        }

        $months = min(6, max(1, (int) $request->query('months', 3)));
        $start = now()->subMonths(11)->startOfMonth();

        $history = self::monthly(
            PrintRequest::query()->whereNotIn('status', [PrintRequest::STATUS_DRAFT, PrintRequest::STATUS_REJECTED])->where('created_at', '>=', $start),
            12,
        )->map(fn ($m) => ['month' => $m['month'], 'copies' => $m['copies']]);

        $y = $history->pluck('copies')->map(fn ($v) => (float) $v)->values();
        $n = $y->count();
        $xMean = ($n - 1) / 2;
        $yMean = $y->avg() ?? 0;
        $den = $y->keys()->sum(fn ($x) => ($x - $xMean) ** 2);
        $slope = $den > 0 ? $y->keys()->sum(fn ($x) => ($x - $xMean) * ($y[$x] - $yMean)) / $den : 0;
        $intercept = $yMean - $slope * $xMean;
        $moving = $y->slice(-3)->avg() ?? 0;

        $forecast = collect(range(1, $months))->map(function ($i) use ($n, $slope, $intercept, $moving) {
            $trend = $intercept + $slope * ($n - 1 + $i);

            return [
                'month' => now()->startOfMonth()->addMonths($i)->format('M Y'),
                'copies' => (int) max(0, round(0.5 * $trend + 0.5 * $moving)),
            ];
        });

        return $this->ok('Printing demand forecast', [
            'method' => 'Linear regression on 12 months of requested copies, blended with a 3-month moving average',
            'history' => $history->values(),
            'forecast' => $forecast->values(),
        ]);
    }

    /**
     * Monthly totals for the given query, filling empty months with zeros.
     * Grouped in PHP so it works on MySQL and SQLite alike.
     */
    public static function monthly(Builder $query, ?int $lastMonths = null): Collection
    {
        $rows = (clone $query)->get(['copies', 'estimated_cost', 'created_at']);
        $grouped = $rows->groupBy(fn ($r) => $r->created_at->format('Y-m'));

        if ($lastMonths) {
            $keys = collect(range($lastMonths - 1, 0))->map(fn ($i) => now()->startOfMonth()->subMonths($i)->format('Y-m'));
        } else {
            $keys = $grouped->keys()->sort()->values();
        }

        return $keys->map(fn ($key) => [
            'month' => Carbon::createFromFormat('Y-m', $key)->format('M Y'),
            'requests' => $grouped->get($key, collect())->count(),
            'copies' => (int) $grouped->get($key, collect())->sum('copies'),
            'cost' => round((float) $grouped->get($key, collect())->sum('estimated_cost'), 2),
        ])->values();
    }

    private function rangeQuery(Request $request): Builder
    {
        $data = $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
        ]);

        return PrintRequest::query()
            ->when($data['from'] ?? null, fn ($q, $from) => $q->whereDate('created_at', '>=', $from))
            ->when($data['to'] ?? null, fn ($q, $to) => $q->whereDate('created_at', '<=', $to));
    }
}
