<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\ExamPrintingRequest;
use App\Models\PrintFile;
use App\Http\Resources\V1\ExamPrintingRequestResource;
use App\Http\Filters\V1\ExamPrintingRequestFilter;
use App\Http\Requests\Api\V1\StoreExamPrintingRequest;
use App\Http\Requests\Api\V1\ReplaceExamPrintingRequest;
use App\Http\Requests\Api\V1\UpdateExamPrintingRequest;
use App\Services\AuditLogger;
use App\Services\PrintCostCalculator;
use App\Services\PrintFileStorage;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * @group Exam Printing Requests
 *
 * APIs for managing examination printing requests.
 * Faculty members can submit and manage their own requests.
 * Staff and Admin access depends on existing permissions.
 */


class ExamPrintingRequestController extends APIController
{
    /** Relationships available through ?include= on the show endpoint. */
    private const SHOW_INCLUDES = [
        'faculty' => 'user',
        'files' => 'files',
        'history' => 'statusHistories.changer',
        'reviews' => 'reviews.reviewer',
        'approvals' => 'approvals.approver',
        'job' => 'printingJob',
    ];

    public function __construct(
        private readonly PrintCostCalculator $calculator,
        private readonly PrintFileStorage $fileStorage,
    ) {
    }

    /**
     * List Exam Printing Requests
     *
     * Retrieve paginated examination printing requests.
     * Faculty members only see their own requests.
     *
     * @authenticated
     * @queryParam page integer Page number. Example: 1
     * @queryParam include string Optional related resource to include. Example: faculty
     */
    public function index(Request $request, ExamPrintingRequestFilter $filters)
    {
        $user = $request->user('api');
        $query = ExamPrintingRequest::query();

        // Keep Faculty ownership restriction
        if ($user->role === 'faculty') {
            $query->where('user_id', $user->id);
        }

        // Archived requests stay hidden unless ?archived=1 is requested.
        if (!in_array($request->query('archived'), ['1', 'true'], true)) {
            $query->whereNull('archived_at');
        }

        if ($this->include('faculty')) {
            $query->with('user');
        }
        
        $query->filter($filters);

        return ExamPrintingRequestResource::collection(
            $query->paginate(min(100, max(1, (int) $request->query('per_page', 15))))->withQueryString()
        );
    }
    /**
     * Create Exam Printing Request
     *
     * Create a new examination printing request (draft) with optional
     * questionnaire and answer key PDFs (multipart fields `questionnaire`
     * and `answer_key`). Faculty ownership is assigned from the JWT token.
     *
     * @authenticated
     * @response 201 {"data":{"type":"exam-printing-request","id":"229","attributes":{"status":"draft"}}}
     */
    public function store(StoreExamPrintingRequest $request)
    {
        $user = $request->user('api');

        $attributes = $request->mappedAttributes([
            'user_id' => $user->id,
            'status' => ExamPrintingRequest::STATUS_DRAFT,
        ]);

        $examPrintingRequest = DB::transaction(function () use ($request, $attributes, $user) {
            $examPrintingRequest = ExamPrintingRequest::create(
                $attributes + $this->costAttributes($attributes)
            );

            $this->storeUploadedFiles($request, $examPrintingRequest);

            AuditLogger::log('print_request.created', $examPrintingRequest, "Created {$examPrintingRequest->request_number}", [], [], $user);

            return $examPrintingRequest;
        });

        return (new ExamPrintingRequestResource(
            $examPrintingRequest->load('files')
        ))->response()->setStatusCode(201);
    }
    /**
     * Show Exam Printing Request
     *
     * Retrieve an examination printing request by ID.
     * Faculty members cannot access requests belonging to other users.
     *
     * @authenticated
     * @urlParam exam_printing_request integer required The request ID. Example: 229
     * @queryParam include string Comma-separated: faculty,files,history,reviews,approvals,job. Example: faculty,files,history
     */
    public function show(Request $request, ExamPrintingRequest $exam_printing_request)
    {
        if (!$this->isAble('view', $exam_printing_request)) {
            abort(403, 'Unauthorized access to this printing request.');
        }

        foreach (self::SHOW_INCLUDES as $include => $relation) {
            if ($this->include($include)) {
                $exam_printing_request->load($relation);
            }
        }

        return new ExamPrintingRequestResource($exam_printing_request);
    }
    /**
     * Update Exam Printing Request
     *
     * Partially update an examination printing request using PATCH.
     * Faculty owners may update drafts and requests returned for revision,
     * including replacing the questionnaire/answer key PDFs. For multipart
     * uploads send POST with `_method=PATCH`.
     *
     * @authenticated
     * @urlParam exam_printing_request integer required The request ID. Example: 229
     */
    public function update(UpdateExamPrintingRequest $request, ExamPrintingRequest $examPrintingRequest)
    {
        if ($this->isAble('update', $examPrintingRequest)) {
            DB::transaction(function () use ($request, $examPrintingRequest) {
                $attributes = $request->mappedAttributes();
                $merged = array_merge($examPrintingRequest->only([
                    'paper_size', 'paper_type', 'printing_mode', 'printing_sides', 'pages', 'copies',
                ]), $attributes);

                $examPrintingRequest->update($attributes + $this->costAttributes($merged));
                [$old, $new] = AuditLogger::changes($examPrintingRequest);
                if ($new) {
                    AuditLogger::log('print_request.updated', $examPrintingRequest, "Updated {$examPrintingRequest->request_number}", $old, $new);
                }

                if ($request->boolean('remove_questionnaire')) {
                    $this->fileStorage->deleteType($examPrintingRequest, PrintFile::TYPE_QUESTIONNAIRE, $request->user('api'));
                }
                if ($request->boolean('remove_answer_key')) {
                    $this->fileStorage->deleteType($examPrintingRequest, PrintFile::TYPE_ANSWER_KEY, $request->user('api'));
                }

                $this->storeUploadedFiles($request, $examPrintingRequest);
            });

            return new ExamPrintingRequestResource(
                $examPrintingRequest->refresh()->load('files')
            );
        }

        return $this->notAuthorized(
            'You are not authorized to update this resource.'
        );
    }
    /**
     * Delete Exam Printing Request
     *
     * Delete an examination printing request.
     * Faculty members may delete their own draft requests.
     * Admins may delete requests according to existing permissions.
     *
     * @authenticated
     * @urlParam exam_printing_request integer required The request ID. Example: 229
     */

    public function destroy(Request $request, ExamPrintingRequest $examPrintingRequest)
    {
        $user = $request->user('api');

        // Only the Faculty who owns the request,
        // or Staff/Admin, may delete it.
        $isOwner = $user->role === 'faculty'
            && (int) $examPrintingRequest->user_id === (int) $user->id;

        $isStaffOrAdmin = in_array($user->role, ['staff', 'admin'], true);

        abort_unless($isOwner || $isStaffOrAdmin, 403);

        // Faculty can delete drafts only.
        if ($isOwner) {
            abort_unless($examPrintingRequest->status === 'draft', 403);
        }

        AuditLogger::log('print_request.deleted', $examPrintingRequest, "Deleted {$examPrintingRequest->request_number}", $examPrintingRequest->only(['subject', 'status']));
        $this->fileStorage->deleteAll($examPrintingRequest);
        $examPrintingRequest->delete();

        return $this->ok('Exam printing request successfully deleted.');
    }

    /**
     * Archive Exam Printing Request
     *
     * Hides the request from active lists without deleting it.
     * Staff and administrators only; the request keeps its status.
     *
     * @authenticated
     */
    public function archive(Request $request, ExamPrintingRequest $examPrintingRequest)
    {
        $user = $request->user('api');

        if (!in_array($user->role, ['staff', 'admin'], true)) {
            return $this->notAuthorized('Only staff or administrators can archive printing requests.');
        }

        if ($examPrintingRequest->archived_at === null) {
            $examPrintingRequest->update(['archived_at' => now()]);
            AuditLogger::log('print_request.archived', $examPrintingRequest, "Archived {$examPrintingRequest->request_number}", [], [], $user);
        }

        return (new ExamPrintingRequestResource($examPrintingRequest))->response();
    }

    /**
     * Unarchive Exam Printing Request
     *
     * Restores an archived request back to the active lists.
     * Staff and administrators only.
     *
     * @authenticated
     */
    public function unarchive(Request $request, ExamPrintingRequest $examPrintingRequest)
    {
        $user = $request->user('api');

        if (!in_array($user->role, ['staff', 'admin'], true)) {
            return $this->notAuthorized('Only staff or administrators can unarchive printing requests.');
        }

        if ($examPrintingRequest->archived_at !== null) {
            $examPrintingRequest->update(['archived_at' => null]);
            AuditLogger::log('print_request.unarchived', $examPrintingRequest, "Unarchived {$examPrintingRequest->request_number}", [], [], $user);
        }

        return (new ExamPrintingRequestResource($examPrintingRequest))->response();
    }
    /**
     * Replace Exam Printing Request
     *
     * Replace the editable examination printing details using PUT.
     * All required attributes must be provided.
     * Faculty ownership cannot be changed.
     *
     * @authenticated
     * @urlParam exam_printing_request integer required The request ID. Example: 229
     */

    public function replace(ReplaceExamPrintingRequest $request, ExamPrintingRequest $examPrintingRequest) 
    {
        $attributes = $request->mappedAttributes();

        $examPrintingRequest->update(
            $attributes + $this->costAttributes($attributes)
        );

        return new ExamPrintingRequestResource(
            $examPrintingRequest->refresh()
        );
    }

    /**
     * Estimated cost for draft data. Drafts may be saved before a matching
     * rate exists; submission always recalculates and requires a rate.
     */
    private function costAttributes(array $attributes): array
    {
        $required = ['paper_size', 'paper_type', 'printing_mode', 'printing_sides', 'pages', 'copies'];
        foreach ($required as $key) {
            if (!isset($attributes[$key]) || $attributes[$key] === '') {
                return [];
            }
        }

        try {
            $breakdown = $this->calculator->calculate(
                $attributes['paper_size'],
                $attributes['paper_type'],
                $attributes['printing_mode'],
                $attributes['printing_sides'],
                (int) $attributes['pages'],
                (int) $attributes['copies'],
            );

            return ['estimated_cost' => $breakdown['total'], 'cost_breakdown' => $breakdown];
        } catch (ValidationException) {
            return ['estimated_cost' => null, 'cost_breakdown' => null];
        }
    }

    private function storeUploadedFiles(Request $request, ExamPrintingRequest $examPrintingRequest): void
    {
        $user = $request->user('api');

        if ($request->hasFile('questionnaire')) {
            $this->fileStorage->store($examPrintingRequest, $request->file('questionnaire'), PrintFile::TYPE_QUESTIONNAIRE, $user);
        }

        if ($request->hasFile('answer_key')) {
            $this->fileStorage->store($examPrintingRequest, $request->file('answer_key'), PrintFile::TYPE_ANSWER_KEY, $user);
        }
    }
}
