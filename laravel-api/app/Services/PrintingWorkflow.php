<?php

namespace App\Services;

use App\Models\ExamPrintingRequest as PrintRequest;
use App\Models\PrintDocumentReview;
use App\Models\PrintFile;
use App\Models\PrintingIssue;
use App\Models\PrintingJob;
use App\Models\PrintRequestStatusHistory;
use App\Models\RequestApproval;
use App\Models\SystemSetting;
use App\Models\User;
use App\Notifications\PrintRequestUpdated;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Validation\ValidationException;

/**
 * Enforces the printing request workflow:
 * draft → submitted → under_review → recommended_for_approval → approved
 * → queued → printing → completed → released, plus revision_required and rejected.
 *
 * Every transition records status history and an audit entry, and notifies
 * the faculty owner. Printing job status is kept separate but consistent.
 */
class PrintingWorkflow
{
    /** @var array<string, string[]> allowed request status transitions */
    private const TRANSITIONS = [
        PrintRequest::STATUS_DRAFT => [PrintRequest::STATUS_SUBMITTED],
        PrintRequest::STATUS_REVISION_REQUIRED => [PrintRequest::STATUS_SUBMITTED],
        PrintRequest::STATUS_SUBMITTED => [PrintRequest::STATUS_UNDER_REVIEW, PrintRequest::STATUS_DRAFT],
        PrintRequest::STATUS_UNDER_REVIEW => [
            PrintRequest::STATUS_REVISION_REQUIRED,
            PrintRequest::STATUS_RECOMMENDED,
            PrintRequest::STATUS_APPROVED,
            PrintRequest::STATUS_REJECTED,
        ],
        PrintRequest::STATUS_RECOMMENDED => [
            PrintRequest::STATUS_APPROVED,
            PrintRequest::STATUS_REJECTED,
            PrintRequest::STATUS_REVISION_REQUIRED,
        ],
        PrintRequest::STATUS_APPROVED => [PrintRequest::STATUS_QUEUED],
        PrintRequest::STATUS_QUEUED => [PrintRequest::STATUS_PRINTING],
        PrintRequest::STATUS_PRINTING => [PrintRequest::STATUS_COMPLETED],
        PrintRequest::STATUS_COMPLETED => [PrintRequest::STATUS_RELEASED],
    ];

    public function __construct(private readonly PrintCostCalculator $calculator)
    {
    }

    public function canTransition(string $from, string $to): bool
    {
        return in_array($to, self::TRANSITIONS[$from] ?? [], true);
    }

    /** Faculty submits (or resubmits) a draft / returned request. */
    public function submit(PrintRequest $request, User $faculty, ?string $remarks = null): PrintRequest
    {
        return DB::transaction(function () use ($request, $faculty, $remarks) {
            $request = $this->lock($request);

            $missing = [];
            if (!$request->files()->where('file_type', PrintFile::TYPE_QUESTIONNAIRE)->exists()) {
                $missing['questionnaire'] = 'Upload the questionnaire PDF before submitting.';
            }
            if ($missing) {
                throw ValidationException::withMessages($missing);
            }

            // Recalculate on the server using the currently active rates.
            $breakdown = $this->calculator->calculate(
                $request->paper_size,
                $request->paper_type,
                $request->printing_mode,
                $request->printing_sides,
                (int) $request->pages,
                (int) $request->copies,
            );

            $resubmission = $request->status === PrintRequest::STATUS_REVISION_REQUIRED;

            $this->transition($request, PrintRequest::STATUS_SUBMITTED, $faculty, $remarks, [
                'estimated_cost' => $breakdown['total'],
                'cost_breakdown' => $breakdown,
                'submitted_at' => now(),
            ]);

            $this->notifyFaculty($request, 'submitted', $resubmission ? 'Request resubmitted' : 'Request submitted',
                "{$request->request_number} ({$request->subject}) was submitted for review.");
            $this->notifyRole('staff', $request, 'submitted', 'New printing request',
                "{$request->user->name} submitted {$request->request_number} ({$request->subject}) for review.");

            return $request;
        });
    }

    /** Faculty withdraws a still-pending submission back to draft for editing. */
    public function withdraw(PrintRequest $request, User $faculty, ?string $remarks = null): PrintRequest
    {
        return DB::transaction(function () use ($request, $faculty, $remarks) {
            $request = $this->lock($request);

            $this->transition($request, PrintRequest::STATUS_DRAFT, $faculty, $remarks ?? 'Withdrawn by faculty for corrections.', [
                'submitted_at' => null,
            ]);

            $this->notifyFaculty($request, 'withdrawn', 'Request withdrawn',
                "{$request->request_number} ({$request->subject}) was moved back to draft. You can edit and resubmit it.");
            $this->notifyRole('staff', $request, 'withdrawn', 'Request withdrawn',
                "{$request->user->name} withdrew {$request->request_number} ({$request->subject}) back to draft.");

            return $request;
        });
    }

    public function startReview(PrintRequest $request, User $reviewer): PrintRequest
    {
        return DB::transaction(function () use ($request, $reviewer) {
            $request = $this->lock($request);
            $this->transition($request, PrintRequest::STATUS_UNDER_REVIEW, $reviewer, 'Document review started.');
            $this->notifyFaculty($request, 'review_started', 'Review started',
                "The Business Center started reviewing {$request->request_number}.");

            return $request;
        });
    }

    /**
     * Record a staff document review and apply its recommendation.
     *
     * @param array{questionnaireComplete: bool, answerKeyComplete: bool, specificationsVerified: bool, recommendation: string, remarks?: ?string} $data
     */
    public function review(PrintRequest $request, User $reviewer, array $data): PrintDocumentReview
    {
        return DB::transaction(function () use ($request, $reviewer, $data) {
            $request = $this->lock($request);

            if (!in_array($request->status, [PrintRequest::STATUS_SUBMITTED, PrintRequest::STATUS_UNDER_REVIEW], true)) {
                abort(409, 'Only submitted or under-review requests can be reviewed.');
            }

            if ($request->status === PrintRequest::STATUS_SUBMITTED) {
                $this->transition($request, PrintRequest::STATUS_UNDER_REVIEW, $reviewer, 'Document review started.');
            }

            $review = $request->reviews()->create([
                'reviewer_id' => $reviewer->id,
                'questionnaire_complete' => $data['questionnaireComplete'],
                'answer_key_complete' => $data['answerKeyComplete'],
                'specifications_verified' => $data['specificationsVerified'],
                'recommendation' => $data['recommendation'],
                'remarks' => $data['remarks'] ?? null,
                'reviewed_at' => now(),
            ]);

            $remarks = $data['remarks'] ?? null;

            match ($data['recommendation']) {
                PrintDocumentReview::RECOMMEND_APPROVAL => $this->transition($request, PrintRequest::STATUS_RECOMMENDED, $reviewer, $remarks),
                PrintDocumentReview::REVISION_REQUIRED => $this->transition($request, PrintRequest::STATUS_REVISION_REQUIRED, $reviewer, $remarks),
                // A rejection recommendation keeps the request under review for the approver's decision.
                default => $request->update(['remarks' => $remarks]),
            };

            AuditLogger::log('print_request.reviewed', $request, "Review: {$data['recommendation']}", [], $review->only([
                'questionnaire_complete', 'answer_key_complete', 'specifications_verified', 'recommendation', 'remarks',
            ]), $reviewer);

            if ($data['recommendation'] === PrintDocumentReview::REVISION_REQUIRED) {
                $this->notifyFaculty($request, 'revision_required', 'Revision required',
                    "{$request->request_number} was returned for revision" . ($remarks ? ": {$remarks}" : '.'));
            } elseif ($data['recommendation'] === PrintDocumentReview::RECOMMEND_APPROVAL) {
                $this->notifyRole('admin', $request, 'recommended', 'Request recommended for approval',
                    "{$request->request_number} ({$request->subject}) is recommended for approval.");
            } else {
                $this->notifyRole('admin', $request, 'recommended_rejection', 'Rejection recommended',
                    "{$request->request_number} ({$request->subject}) is recommended for rejection.");
            }

            return $review;
        });
    }

    /** Approve or reject. Approved requests are queued for printing. */
    public function decide(PrintRequest $request, User $approver, string $decision, ?string $remarks = null): RequestApproval
    {
        return DB::transaction(function () use ($request, $approver, $decision, $remarks) {
            $request = $this->lock($request);

            if (!in_array($request->status, [PrintRequest::STATUS_UNDER_REVIEW, PrintRequest::STATUS_RECOMMENDED], true)) {
                abort(409, 'Only requests under review or recommended for approval can be decided.');
            }

            $approval = $request->approvals()->create([
                'approver_id' => $approver->id,
                'decision' => $decision,
                'remarks' => $remarks,
                'decided_at' => now(),
            ]);

            if ($decision === RequestApproval::REJECTED) {
                $this->transition($request, PrintRequest::STATUS_REJECTED, $approver, $remarks);
                $this->notifyFaculty($request, 'rejected', 'Request rejected',
                    "{$request->request_number} was rejected" . ($remarks ? ": {$remarks}" : '.'));

                return $approval;
            }

            $this->transition($request, PrintRequest::STATUS_APPROVED, $approver, $remarks, [
                'approved_by' => $approver->id,
                'approved_at' => now(),
            ]);

            $position = (int) PrintingJob::whereIn('status', PrintingJob::ACTIVE_STATUSES)->lockForUpdate()->max('queue_position') + 1;
            $job = $request->printingJob()->create(['status' => PrintingJob::STATUS_QUEUED, 'queue_position' => $position]);

            $this->transition($request, PrintRequest::STATUS_QUEUED, $approver, "Queued for printing (position {$position}).");
            AuditLogger::log('printing_job.queued', $job, "Printing job queued for {$request->request_number}", [], ['queue_position' => $position], $approver);

            $this->notifyFaculty($request, 'approved', 'Request approved',
                "{$request->request_number} was approved and queued for printing (queue position {$position}).");

            return $approval;
        });
    }

    /** Update a printing job: printing | on_hold | completed. */
    public function updateJobStatus(PrintingJob $job, User $staff, string $status, ?string $notes = null): PrintingJob
    {
        return DB::transaction(function () use ($job, $staff, $status, $notes) {
            $job = PrintingJob::whereKey($job->id)->lockForUpdate()->firstOrFail();
            $request = $this->lock($job->request);

            $allowed = [
                PrintingJob::STATUS_PRINTING => [PrintingJob::STATUS_QUEUED, PrintingJob::STATUS_ON_HOLD],
                PrintingJob::STATUS_ON_HOLD => [PrintingJob::STATUS_PRINTING],
                PrintingJob::STATUS_COMPLETED => [PrintingJob::STATUS_PRINTING],
            ];

            if (!in_array($job->status, $allowed[$status] ?? [], true)) {
                abort(409, "A {$job->status} job cannot be changed to {$status}.");
            }

            if ($status === PrintingJob::STATUS_COMPLETED && $job->issues()->where('status', PrintingIssue::STATUS_OPEN)->exists()) {
                abort(409, 'Resolve all open printing issues before marking the job as completed.');
            }

            $old = $job->status;
            $job->fill([
                'status' => $status,
                'assigned_to' => $job->assigned_to ?? $staff->id,
                'notes' => $notes ?? $job->notes,
            ]);
            if ($status === PrintingJob::STATUS_PRINTING && !$job->started_at) {
                $job->started_at = now();
            }
            if ($status === PrintingJob::STATUS_COMPLETED) {
                $job->completed_at = now();
                $job->queue_position = null;
            }
            $job->save();

            AuditLogger::log("printing_job.{$status}", $job, "Job for {$request->request_number}: {$old} → {$status}", ['status' => $old], ['status' => $status], $staff);

            if ($status === PrintingJob::STATUS_PRINTING && $request->status === PrintRequest::STATUS_QUEUED) {
                $this->transition($request, PrintRequest::STATUS_PRINTING, $staff, $notes);
                $this->notifyFaculty($request, 'printing', 'Printing started', "Printing of {$request->request_number} has started.");
            } elseif ($status === PrintingJob::STATUS_ON_HOLD) {
                $this->notifyFaculty($request, 'on_hold', 'Printing on hold', "Printing of {$request->request_number} is on hold" . ($notes ? ": {$notes}" : '.'));
            } elseif ($status === PrintingJob::STATUS_PRINTING) {
                $this->notifyFaculty($request, 'printing', 'Printing resumed', "Printing of {$request->request_number} has resumed.");
            } elseif ($status === PrintingJob::STATUS_COMPLETED) {
                $this->transition($request, PrintRequest::STATUS_COMPLETED, $staff, $notes, ['completed_at' => now()]);
                $this->notifyFaculty($request, 'completed', 'Printing completed',
                    "{$request->request_number} has been printed and is ready for release.");
            }

            return $job;
        });
    }

    public function release(PrintingJob $job, User $staff, string $releasedTo, ?string $notes = null): PrintingJob
    {
        return DB::transaction(function () use ($job, $staff, $releasedTo, $notes) {
            $job = PrintingJob::whereKey($job->id)->lockForUpdate()->firstOrFail();
            $request = $this->lock($job->request);

            if ($job->status !== PrintingJob::STATUS_COMPLETED) {
                abort(409, 'Only completed printing jobs can be released.');
            }

            $job->update([
                'status' => PrintingJob::STATUS_RELEASED,
                'released_at' => now(),
                'released_to' => $releasedTo,
                'released_by' => $staff->id,
                'notes' => $notes ?? $job->notes,
            ]);

            AuditLogger::log('printing_job.released', $job, "Released {$request->request_number} to {$releasedTo}", [], ['released_to' => $releasedTo], $staff);
            $this->transition($request, PrintRequest::STATUS_RELEASED, $staff, "Released to {$releasedTo}.", ['released_at' => now()]);
            $this->notifyFaculty($request, 'released', 'Examination papers released',
                "The printed papers for {$request->request_number} were released to {$releasedTo}.");

            return $job;
        });
    }

    public function reportIssue(PrintingJob $job, User $staff, string $type, string $description): PrintingIssue
    {
        if ($job->status === PrintingJob::STATUS_RELEASED) {
            abort(409, 'Issues cannot be recorded for released jobs.');
        }

        return DB::transaction(function () use ($job, $staff, $type, $description) {
            $issue = $job->issues()->create([
                'reported_by' => $staff->id,
                'issue_type' => $type,
                'description' => $description,
                'status' => PrintingIssue::STATUS_OPEN,
            ]);
            $request = $job->request;

            AuditLogger::log('printing_issue.reported', $issue, "{$type} on {$request->request_number}", [], ['issue_type' => $type, 'description' => $description], $staff);
            $this->notifyFaculty($request, 'issue_reported', 'Printing issue reported',
                "A printing issue was recorded for {$request->request_number}: " . str_replace('_', ' ', $type) . '.');

            return $issue;
        });
    }

    public function resolveIssue(PrintingIssue $issue, User $staff, string $resolution): PrintingIssue
    {
        if ($issue->status !== PrintingIssue::STATUS_OPEN) {
            abort(409, 'This issue is already resolved.');
        }

        $issue->update([
            'status' => PrintingIssue::STATUS_RESOLVED,
            'resolution' => $resolution,
            'resolved_by' => $staff->id,
            'resolved_at' => now(),
        ]);

        AuditLogger::log('printing_issue.resolved', $issue, 'Issue resolved', ['status' => 'open'], ['status' => 'resolved', 'resolution' => $resolution], $staff);

        return $issue;
    }

    public function notifyFaculty(PrintRequest $request, string $event, string $title, string $message): void
    {
        $request->loadMissing('user');
        $request->user?->notify(new PrintRequestUpdated($request, $event, $title, $message));
    }

    private function notifyRole(string $role, PrintRequest $request, string $event, string $title, string $message): void
    {
        $users = User::where('role', $role)->where('is_active', true)->get();
        Notification::send($users, new PrintRequestUpdated($request, $event, $title, $message));
    }

    /**
     * Apply a validated status change and record history + audit.
     */
    private function transition(PrintRequest $request, string $to, ?User $by, ?string $remarks = null, array $attributes = []): void
    {
        $from = $request->status;

        if (!$this->canTransition($from, $to)) {
            abort(409, 'Cannot change the request status from ' . str_replace('_', ' ', $from) . ' to ' . str_replace('_', ' ', $to) . '.');
        }

        $request->update(array_merge($attributes, ['status' => $to, 'remarks' => $remarks ?? $request->remarks]));

        PrintRequestStatusHistory::create([
            'exam_printing_request_id' => $request->id,
            'from_status' => $from,
            'to_status' => $to,
            'changed_by' => $by?->id,
            'remarks' => $remarks,
            'created_at' => now(),
        ]);

        AuditLogger::log("print_request.{$to}", $request, "{$request->request_number}: {$from} → {$to}", ['status' => $from], ['status' => $to], $by);
    }

    private function lock(PrintRequest $request): PrintRequest
    {
        return PrintRequest::whereKey($request->id)->lockForUpdate()->with('user')->firstOrFail();
    }
}
