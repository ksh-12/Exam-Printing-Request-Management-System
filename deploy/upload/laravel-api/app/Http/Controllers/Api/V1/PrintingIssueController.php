<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\PrintingIssue;
use App\Models\PrintingJob;
use App\Services\PrintingWorkflow;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * @group Printing Issues
 */
class PrintingIssueController extends APIController
{
    public function index(Request $request): JsonResponse
    {
        if (!$this->isAble('view-printing', PrintingJob::class)) {
            return $this->notAuthorized('You are not authorized to view printing issues.');
        }

        $query = PrintingIssue::query()->with('job.request', 'reporter', 'resolver')->latest();

        if ($request->filled('status')) {
            $query->where('status', $request->query('status'));
        }

        $page = $query->paginate(15)->withQueryString();

        return response()->json([
            'data' => $page->getCollection()->map(fn (PrintingIssue $issue) => [
                'type' => 'printing-issue',
                'id' => (string) $issue->id,
                'attributes' => self::transformAttributes($issue, $issue->job),
            ])->values(),
            'meta' => $this->meta($page),
        ]);
    }

    public function resolve(Request $request, PrintingIssue $printingIssue, PrintingWorkflow $workflow): JsonResponse
    {
        if (!$this->isAble('manage-printing', PrintingJob::class)) {
            return $this->notAuthorized('Only Business Center staff can resolve printing issues.');
        }

        $data = $request->validate(['resolution' => ['required', 'string', 'max:2000']]);
        $workflow->resolveIssue($printingIssue, $request->user('api'), $data['resolution']);

        return $this->ok('Issue resolved.');
    }

    public static function transformAttributes(PrintingIssue $issue, PrintingJob $job): array
    {
        return [
            'id' => (string) $issue->id,
            'printingJobId' => (string) $job->id,
            'requestId' => (string) $job->exam_printing_request_id,
            'subject' => $job->request?->subject,
            'issueType' => $issue->issue_type,
            'description' => $issue->description,
            'status' => $issue->status,
            'resolution' => $issue->resolution,
            'reportedBy' => $issue->reporter?->name,
            'resolvedBy' => $issue->resolver?->name,
            'resolvedAt' => $issue->resolved_at,
            'createdAt' => $issue->created_at,
        ];
    }
}
