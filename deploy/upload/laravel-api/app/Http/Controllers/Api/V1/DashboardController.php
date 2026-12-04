<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\ExamPrintingRequest as PrintRequest;
use App\Models\ExamResult;
use App\Models\Examination;
use App\Models\PrintingIssue;
use App\Models\PrintingJob;
use App\Models\StudentExamPaper;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * @group Dashboard
 *
 * Role-specific summary computed from database records.
 */
class DashboardController extends APIController
{
    private const PENDING = [PrintRequest::STATUS_SUBMITTED, PrintRequest::STATUS_UNDER_REVIEW, PrintRequest::STATUS_RECOMMENDED];
    private const IN_PROGRESS = [PrintRequest::STATUS_QUEUED, PrintRequest::STATUS_PRINTING];
    private const DONE = [PrintRequest::STATUS_COMPLETED, PrintRequest::STATUS_RELEASED];

    public function __invoke(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user('api');

        $requests = PrintRequest::query()->when($user->role === 'faculty', fn ($q) => $q->where('user_id', $user->id));
        $byStatus = (clone $requests)->selectRaw('status, COUNT(*) as total')->groupBy('status')->pluck('total', 'status')->map(fn ($v) => (int) $v);
        $count = fn (array $statuses) => (int) $byStatus->only($statuses)->sum();
        $openIssues = PrintingIssue::where('status', PrintingIssue::STATUS_OPEN)->count();

        $data = match ($user->role) {
            'faculty' => [
                'cards' => [
                    ['key' => 'total', 'label' => 'Total Requests', 'value' => (int) $byStatus->sum()],
                    ['key' => 'pending', 'label' => 'Pending Requests', 'value' => $count(self::PENDING)],
                    ['key' => 'revision', 'label' => 'Requires Revision', 'value' => $count([PrintRequest::STATUS_REVISION_REQUIRED])],
                    ['key' => 'approved', 'label' => 'Approved Requests', 'value' => $count([PrintRequest::STATUS_APPROVED])],
                    ['key' => 'in_progress', 'label' => 'Printing in Progress', 'value' => $count(self::IN_PROGRESS)],
                    ['key' => 'completed', 'label' => 'Completed Requests', 'value' => $count(self::DONE)],
                    ['key' => 'cost', 'label' => 'Estimated Printing Costs', 'value' => (float) (clone $requests)->whereNotIn('status', [PrintRequest::STATUS_DRAFT, PrintRequest::STATUS_REJECTED])->sum('estimated_cost'), 'format' => 'currency'],
                ],
                'requestsByStatus' => $byStatus,
                'examSummary' => $this->examSummary($user),
            ],
            'staff' => [
                'cards' => [
                    ['key' => 'pending_review', 'label' => 'Requests Awaiting Review', 'value' => $count([PrintRequest::STATUS_SUBMITTED, PrintRequest::STATUS_UNDER_REVIEW])],
                    ['key' => 'revision', 'label' => 'Requests Requiring Revision', 'value' => $count([PrintRequest::STATUS_REVISION_REQUIRED])],
                    ['key' => 'approved', 'label' => 'Approved Jobs', 'value' => $count([PrintRequest::STATUS_APPROVED, PrintRequest::STATUS_QUEUED])],
                    ['key' => 'active', 'label' => 'Active Printing Jobs', 'value' => PrintingJob::whereIn('status', [PrintingJob::STATUS_PRINTING, PrintingJob::STATUS_ON_HOLD])->count()],
                    ['key' => 'completed', 'label' => 'Completed Printing Jobs', 'value' => PrintingJob::whereIn('status', [PrintingJob::STATUS_COMPLETED, PrintingJob::STATUS_RELEASED])->count()],
                    ['key' => 'issues', 'label' => 'Open Printing Issues', 'value' => $openIssues],
                ],
                'requestsByStatus' => $byStatus,
            ],
            default => [
                'cards' => [
                    ['key' => 'total', 'label' => 'Total Printing Requests', 'value' => (int) $byStatus->sum()],
                    ['key' => 'pending', 'label' => 'Pending Approval', 'value' => $count(self::PENDING)],
                    ['key' => 'workload', 'label' => 'Printing Workload (active jobs)', 'value' => PrintingJob::whereIn('status', PrintingJob::ACTIVE_STATUSES)->count()],
                    ['key' => 'copies', 'label' => 'Total Copies', 'value' => (int) PrintRequest::whereNotIn('status', [PrintRequest::STATUS_DRAFT, PrintRequest::STATUS_REJECTED])->sum('copies')],
                    ['key' => 'cost', 'label' => 'Estimated Printing Costs', 'value' => (float) PrintRequest::whereNotIn('status', [PrintRequest::STATUS_DRAFT, PrintRequest::STATUS_REJECTED])->sum('estimated_cost'), 'format' => 'currency'],
                    ['key' => 'completed', 'label' => 'Completed Requests', 'value' => $count(self::DONE)],
                    ['key' => 'rejected', 'label' => 'Rejected Requests', 'value' => $count([PrintRequest::STATUS_REJECTED])],
                    ['key' => 'issues', 'label' => 'Open Printing Issues', 'value' => $openIssues],
                ],
                'requestsByStatus' => $byStatus,
                'monthlyRequests' => ReportController::monthly(PrintRequest::query()->where('created_at', '>=', now()->subMonths(5)->startOfMonth()), 6),
            ],
        };

        $data['recentNotifications'] = $user->notifications()->limit(5)->get()->map(fn ($n) => NotificationController::transform($n))->values();

        return $this->ok('Dashboard retrieved', $data);
    }

    private function examSummary(User $faculty): array
    {
        $examIds = Examination::where('user_id', $faculty->id)->pluck('id');

        return [
            'examinations' => $examIds->count(),
            'papersChecked' => StudentExamPaper::whereIn('examination_id', $examIds)->whereNotIn('status', [StudentExamPaper::STATUS_UPLOADED, StudentExamPaper::STATUS_PROCESSING])->count(),
            'needsReview' => ExamResult::whereIn('examination_id', $examIds)->where('review_status', ExamResult::REVIEW_NEEDS_REVIEW)->count(),
            'finalized' => ExamResult::whereIn('examination_id', $examIds)->where('review_status', ExamResult::REVIEW_FINALIZED)->count(),
        ];
    }
}
