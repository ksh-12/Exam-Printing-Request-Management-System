<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\PrintingIssue;
use App\Models\PrintingJob;
use App\Services\AuditLogger;
use App\Services\PrintingWorkflow;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * @group Printing Queue
 *
 * Printing jobs created automatically when a request is approved.
 * Staff process jobs; Admin can monitor them.
 */
class PrintingJobController extends APIController
{
    public function __construct(private readonly PrintingWorkflow $workflow)
    {
    }

    public function index(Request $request): JsonResponse
    {
        if (!$this->isAble('view-printing', PrintingJob::class)) {
            return $this->notAuthorized('You are not authorized to view printing jobs.');
        }

        $query = PrintingJob::query()
            ->with('request.user', 'assignee')
            ->withCount(['issues as open_issues' => fn (Builder $q) => $q->where('status', PrintingIssue::STATUS_OPEN)]);

        if ($request->filled('status')) {
            $query->whereIn('status', array_filter(array_map('trim', explode(',', (string) $request->query('status')))));
        }

        if ($request->filled('search')) {
            $term = '%' . $request->query('search') . '%';
            $query->whereHas('request', fn (Builder $q) => $q->where('subject', 'like', $term)
                ->orWhere('request_number', 'like', $term)
                ->orWhereHas('user', fn (Builder $u) => $u->where('name', 'like', $term)));
        }

        // Active jobs in queue order first, then most recent.
        $query->orderByRaw('queue_position IS NULL')->orderBy('queue_position')->orderByDesc('updated_at');

        $page = $query->paginate(15)->withQueryString();

        return response()->json([
            'data' => $page->getCollection()->map(fn (PrintingJob $job) => self::transform($job))->values(),
            'meta' => $this->meta($page),
        ]);
    }

    public function show(PrintingJob $printingJob): JsonResponse
    {
        if (!$this->isAble('view-printing', PrintingJob::class)) {
            return $this->notAuthorized('You are not authorized to view printing jobs.');
        }

        $printingJob->load('request.user', 'assignee', 'issues.reporter', 'issues.resolver');
        $printingJob->open_issues = $printingJob->issues->where('status', PrintingIssue::STATUS_OPEN)->count();

        return response()->json(['data' => self::transform($printingJob, withIssues: true)]);
    }

    public function updateStatus(Request $request, PrintingJob $printingJob): JsonResponse
    {
        if (!$this->isAble('manage-printing', PrintingJob::class)) {
            return $this->notAuthorized('Only Business Center staff can update printing jobs.');
        }

        $data = $request->validate([
            'status' => ['required', Rule::in([PrintingJob::STATUS_PRINTING, PrintingJob::STATUS_ON_HOLD, PrintingJob::STATUS_COMPLETED])],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $job = $this->workflow->updateJobStatus($printingJob, $request->user('api'), $data['status'], $data['notes'] ?? null);

        return $this->ok('Printing job updated.', ['id' => (string) $job->id, 'status' => $job->status]);
    }

    public function release(Request $request, PrintingJob $printingJob): JsonResponse
    {
        if (!$this->isAble('manage-printing', PrintingJob::class)) {
            return $this->notAuthorized('Only Business Center staff can release printed papers.');
        }

        $data = $request->validate([
            'releasedTo' => ['required', 'string', 'max:255'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $job = $this->workflow->release($printingJob, $request->user('api'), $data['releasedTo'], $data['notes'] ?? null);

        return $this->ok('Release recorded.', ['id' => (string) $job->id, 'status' => $job->status]);
    }

    public function reportIssue(Request $request, PrintingJob $printingJob): JsonResponse
    {
        if (!$this->isAble('manage-printing', PrintingJob::class)) {
            return $this->notAuthorized('Only Business Center staff can record printing issues.');
        }

        $data = $request->validate([
            'issueType' => ['required', Rule::in(PrintingIssue::TYPES)],
            'description' => ['required', 'string', 'max:2000'],
        ]);

        $issue = $this->workflow->reportIssue($printingJob, $request->user('api'), $data['issueType'], $data['description']);

        return $this->success('Printing issue recorded.', ['id' => (string) $issue->id], 201);
    }

    public function notifyFaculty(Request $request, PrintingJob $printingJob): JsonResponse
    {
        if (!$this->isAble('manage-printing', PrintingJob::class)) {
            return $this->notAuthorized('Only Business Center staff can send notifications.');
        }

        $data = $request->validate(['message' => ['required', 'string', 'max:1000']]);
        $printRequest = $printingJob->request;

        $this->workflow->notifyFaculty($printRequest, 'message', "Message about {$printRequest->request_number}", $data['message']);
        AuditLogger::log('printing_job.faculty_notified', $printingJob, "Notified faculty about {$printRequest->request_number}", [], ['message' => $data['message']]);

        return $this->ok('Notification sent to the faculty member.');
    }

    public static function transform(PrintingJob $job, bool $withIssues = false): array
    {
        $request = $job->request;

        return [
            'type' => 'printing-job',
            'id' => (string) $job->id,
            'attributes' => [
                'requestId' => (string) $request->id,
                'requestNumber' => $request->request_number,
                'subject' => $request->subject,
                'examType' => $request->exam_type,
                'facultyName' => $request->user?->name,
                'copies' => $request->copies,
                'pages' => $request->pages,
                'paperSize' => $request->paper_size,
                'printingMode' => $request->printing_mode,
                'printingSides' => $request->printing_sides,
                'status' => $job->status,
                'queuePosition' => $job->queue_position,
                'assignedTo' => $job->assignee?->name,
                'startedAt' => $job->started_at,
                'completedAt' => $job->completed_at,
                'releasedAt' => $job->released_at,
                'releasedTo' => $job->released_to,
                'notes' => $job->notes,
                'openIssues' => (int) ($job->open_issues ?? 0),
                'issues' => $withIssues ? $job->issues->sortByDesc('id')->values()->map(fn (PrintingIssue $i) => PrintingIssueController::transformAttributes($i, $job)) : null,
                'createdAt' => $job->created_at,
            ],
        ];
    }
}
