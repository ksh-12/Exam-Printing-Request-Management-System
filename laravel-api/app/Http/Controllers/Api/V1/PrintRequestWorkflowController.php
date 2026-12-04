<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Resources\V1\ExamPrintingRequestResource;
use App\Models\ExamPrintingRequest;
use App\Models\PrintDocumentReview;
use App\Models\PrintFile;
use App\Models\RequestApproval;
use App\Services\AuditLogger;
use App\Services\PrintCostCalculator;
use App\Services\PrintingWorkflow;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * @group Printing Request Workflow
 *
 * Submission, document review, approval decisions, cost estimation,
 * and secure document downloads.
 */
class PrintRequestWorkflowController extends APIController
{
    public function __construct(private readonly PrintingWorkflow $workflow)
    {
    }

    /**
     * Estimate Printing Cost
     *
     * Calculate the cost from the active printing rates without saving anything.
     *
     * @authenticated
     */
    public function estimate(Request $request, PrintCostCalculator $calculator): JsonResponse
    {
        $data = $request->validate([
            'paperSize' => ['required', 'string', 'max:100'],
            'paperType' => ['required', 'string', 'max:100'],
            'printingMode' => ['required', 'string', 'max:100'],
            'printingSides' => ['required', 'in:single_sided,double_sided'],
            'pages' => ['required', 'integer', 'min:1', 'max:10000'],
            'copies' => ['required', 'integer', 'min:1', 'max:100000'],
        ]);

        return $this->ok('Printing cost estimated', $calculator->calculate(
            $data['paperSize'], $data['paperType'], $data['printingMode'], $data['printingSides'], (int) $data['pages'], (int) $data['copies'],
        ));
    }

    /**
     * Submit Request
     *
     * Faculty submits a draft or resubmits a request returned for revision.
     * Both PDFs are required and the cost is recalculated on the server.
     *
     * @authenticated
     */
    public function submit(Request $request, ExamPrintingRequest $examPrintingRequest)
    {
        if (!$this->isAble('submit', $examPrintingRequest)) {
            return $this->notAuthorized('Only the owner can submit a draft or returned request.');
        }

        $data = $request->validate(['remarks' => ['nullable', 'string', 'max:1000']]);
        $updated = $this->workflow->submit($examPrintingRequest, $request->user('api'), $data['remarks'] ?? null);

        return $this->ok('Request submitted for review.', new ExamPrintingRequestResource($updated));
    }

    /**
     * Withdraw Request
     *
     * Faculty pulls a still-pending submission back to draft so it can be
     * corrected and resubmitted.
     *
     * @authenticated
     */
    public function withdraw(Request $request, ExamPrintingRequest $examPrintingRequest)
    {
        if (!$this->isAble('withdraw', $examPrintingRequest)) {
            return $this->notAuthorized('Only the owner can withdraw a request that is still waiting for review.');
        }

        $data = $request->validate(['remarks' => ['nullable', 'string', 'max:1000']]);
        $updated = $this->workflow->withdraw($examPrintingRequest, $request->user('api'), $data['remarks'] ?? null);

        return $this->ok('Request withdrawn to draft.', new ExamPrintingRequestResource($updated));
    }

    /**
     * Start Review
     *
     * @authenticated
     */
    public function startReview(Request $request, ExamPrintingRequest $examPrintingRequest)
    {
        if (!$this->isAble('review', $examPrintingRequest)) {
            return $this->notAuthorized('You are not authorized to review printing requests.');
        }

        $updated = $this->workflow->startReview($examPrintingRequest, $request->user('api'));

        return $this->ok('Review started.', new ExamPrintingRequestResource($updated));
    }

    /**
     * Submit Document Review
     *
     * Record the checklist and a recommendation: recommend_approval,
     * recommend_rejection, or revision_required (returns the request to the faculty).
     *
     * @authenticated
     */
    public function review(Request $request, ExamPrintingRequest $examPrintingRequest): JsonResponse
    {
        if (!$this->isAble('review', $examPrintingRequest)) {
            return $this->notAuthorized('You are not authorized to review printing requests.');
        }

        $data = $request->validate([
            'questionnaireComplete' => ['required', 'boolean'],
            'answerKeyComplete' => ['required', 'boolean'],
            'specificationsVerified' => ['required', 'boolean'],
            'recommendation' => ['required', Rule::in([
                PrintDocumentReview::RECOMMEND_APPROVAL,
                PrintDocumentReview::RECOMMEND_REJECTION,
                PrintDocumentReview::REVISION_REQUIRED,
            ])],
            'remarks' => [
                Rule::requiredIf(fn () => $request->input('recommendation') !== PrintDocumentReview::RECOMMEND_APPROVAL),
                'nullable', 'string', 'max:1000',
            ],
        ]);

        if (
            $data['recommendation'] === PrintDocumentReview::RECOMMEND_APPROVAL
            && !($data['questionnaireComplete'] && $data['answerKeyComplete'] && $data['specificationsVerified'])
        ) {
            return $this->error([[
                'status' => 422,
                'message' => 'All checklist items must be verified before recommending approval.',
                'source' => 'recommendation',
            ]], 422);
        }

        $review = $this->workflow->review($examPrintingRequest, $request->user('api'), $data);

        return $this->success('Review recorded.', ['id' => (string) $review->id, 'recommendation' => $review->recommendation], 201);
    }

    /**
     * Approve or Reject Request
     *
     * Admin and authorized Staff decide. Approved requests are queued for printing.
     *
     * @authenticated
     */
    public function decide(Request $request, ExamPrintingRequest $examPrintingRequest): JsonResponse
    {
        if (!$this->isAble('decide', $examPrintingRequest)) {
            return $this->notAuthorized('You are not authorized to approve or reject printing requests.');
        }

        $data = $request->validate([
            'decision' => ['required', Rule::in([RequestApproval::APPROVED, RequestApproval::REJECTED])],
            'remarks' => ['required_if:decision,rejected', 'nullable', 'string', 'max:1000'],
        ]);

        $approval = $this->workflow->decide($examPrintingRequest, $request->user('api'), $data['decision'], $data['remarks'] ?? null);

        return $this->success(
            $approval->decision === RequestApproval::APPROVED ? 'Request approved and queued for printing.' : 'Request rejected.',
            ['id' => (string) $approval->id, 'decision' => $approval->decision],
            201
        );
    }

    /**
     * Download Request Document
     *
     * Streams a private questionnaire/answer key PDF to authorized users only.
     *
     * @authenticated
     */
    public function download(Request $request, ExamPrintingRequest $examPrintingRequest, PrintFile $file): StreamedResponse|JsonResponse
    {
        if ((int) $file->exam_printing_request_id !== (int) $examPrintingRequest->id) {
            abort(404, 'Document not found.');
        }

        if (!$this->isAble('view', $examPrintingRequest)) {
            return $this->notAuthorized('You are not authorized to download this document.');
        }

        $disk = Storage::disk($file->disk);
        if (!$disk->exists($file->path)) {
            abort(404, 'The document file is missing from storage.');
        }

        AuditLogger::log('print_request.file_downloaded', $examPrintingRequest, "Downloaded {$file->file_type} v{$file->version}");

        $contentType = str_ends_with(strtolower($file->path), '.docx')
            ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            : 'application/pdf';

        return $disk->download($file->path, $file->original_name, ['Content-Type' => $contentType]);
    }
}
