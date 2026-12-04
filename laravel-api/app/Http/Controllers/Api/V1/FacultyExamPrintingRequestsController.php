<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\User;
use App\Models\ExamPrintingRequest;
use App\Http\Filters\V1\ExamPrintingRequestFilter;
use App\Http\Resources\V1\ExamPrintingRequestResource;
use App\Http\Requests\Api\V1\StoreExamPrintingRequest;
use App\Http\Requests\Api\V1\ReplaceExamPrintingRequest;
use App\Http\Requests\Api\V1\UpdateExamPrintingRequest;
use Illuminate\Http\Request;

/**
 * @group Faculty Exam Printing Requests
 *
 * APIs for managing examination printing requests
 * belonging to a specific Faculty member.
 *
 * Faculty members can manage their own draft requests.
 * Staff and Admin users can view requests according
 * to the existing access rules.
 */
class FacultyExamPrintingRequestsController extends APIController
{
    /**
     * List Faculty Exam Printing Requests
     *
     * Retrieve paginated examination printing requests
     * belonging to a specific Faculty member.
     *
     * Faculty can view their own requests.
     * Staff and Admin can view Faculty requests.
     *
     * @authenticated
     * @urlParam faculty integer required The Faculty user ID. Example: 22
     * @queryParam page integer Page number. Example: 1
     * @queryParam include string Include Faculty information. Example: faculty
     */
    public function index(Request $request, User $faculty, ExamPrintingRequestFilter $filters)
    {
        $user = $request->user('api');

        abort_unless($faculty->role === 'faculty', 404);

        if (
            !in_array($user->role, ['staff', 'admin'], true) &&
            (int) $user->id !== (int) $faculty->id
        ) {
            abort(403, 'Unauthorized access to these printing requests.');
        }

        $query = ExamPrintingRequest::where('user_id', $faculty->id);

        // Archived requests stay hidden unless ?archived=1 is requested.
        if (!in_array($request->query('archived'), ['1', 'true'], true)) {
            $query->whereNull('archived_at');
        }

        if ($this->include('faculty')) {
            $query->with('user');
        }

        $query->filter($filters);

        if (!$request->filled('sort')) {
            $query->orderBy('id');
        }

        return ExamPrintingRequestResource::collection(
            $query->paginate(15)->withQueryString()
        );
    }

    /**
     * Create Faculty Exam Printing Request
     *
     * Create a new examination printing request for the
     * authenticated Faculty member.
     *
     * Faculty members cannot submit requests on behalf
     * of another Faculty account.
     *
     * @authenticated
     * @urlParam faculty integer required The Faculty user ID. Example: 22
     *
     * @response 201 {"data":{"type":"exam-printing-request","id":"229","attributes":{"status":"draft"}}}
     */
    public function store(StoreExamPrintingRequest $request, User $faculty)
    {
        $user = $request->user('api');

        abort_unless($faculty->role === 'faculty', 404);

        if ((int) $user->id !== (int) $faculty->id) {
            return $this->notAuthorized(
                'You cannot create a request for another faculty.'
            );
        }

        if (!$this->isAble('create', ExamPrintingRequest::class)) {
            return $this->notAuthorized(
                'You are not authorized to create this resource.'
            );
        }

        $attributes = $request->mappedAttributes([
            'user_id' => $faculty->id,
            'status' => 'draft',
        ]);

        if ($message = $this->duplicateMessage($faculty->id, $attributes)) {
            return response()->json([
                'message' => $message,
                'errors' => ['data.attributes.section' => [$message]],
            ], 422);
        }

        $examPrintingRequest = ExamPrintingRequest::create($attributes);

        return (new ExamPrintingRequestResource($examPrintingRequest))
            ->response()
            ->setStatusCode(201);
    }

    /**
     * Show Faculty Exam Printing Request
     *
     * Retrieve a specific examination printing request
     * belonging to the Faculty member in the URL.
     *
     * Faculty members can view their own requests.
     * Staff and Admin users can view authorized requests.
     *
     * @authenticated
     * @urlParam faculty integer required The Faculty user ID. Example: 22
     * @urlParam exam_printing_request integer required The printing request ID. Example: 229
     */
    public function show(Request $request, User $faculty, ExamPrintingRequest $examPrintingRequest) 
    {
        $user = $request->user('api');

        abort_unless($faculty->role === 'faculty', 404);

        if (
            !in_array($user->role, ['staff', 'admin'], true) &&
            (int) $user->id !== (int) $faculty->id
        ) {
            return $this->notAuthorized(
                'You cannot access another faculty account.'
            );
        }

        if ($this->include('faculty')) {
            $examPrintingRequest->load('user');
        }

        return new ExamPrintingRequestResource($examPrintingRequest);
    }

    /**
     * Replace Faculty Exam Printing Request
     *
     * Replace all editable printing details using PUT.
     *
     * Only authorized Faculty users may replace their
     * own draft examination printing requests.
     *
     * All required printing attributes must be provided.
     * Faculty ownership cannot be changed.
     *
     * @authenticated
     * @urlParam faculty integer required The Faculty user ID. Example: 22
     * @urlParam exam_printing_request integer required The printing request ID. Example: 229
     */
    public function replace(
        ReplaceExamPrintingRequest $request,
        User $faculty,
        ExamPrintingRequest $examPrintingRequest
    ) {
        abort_unless($faculty->role === 'faculty', 404);

        if (!$this->isAble('update', $examPrintingRequest)) {
            return $this->notAuthorized(
                'You are not authorized to replace this resource.'
            );
        }

        $attributes = $request->mappedAttributes();

        if ($message = $this->duplicateMessage($faculty->id, $attributes, $examPrintingRequest)) {
            return response()->json([
                'message' => $message,
                'errors' => ['data.attributes.section' => [$message]],
            ], 422);
        }

        $examPrintingRequest->update($attributes);

        return new ExamPrintingRequestResource(
            $examPrintingRequest->refresh()
        );
    }

    /**
     * Update Faculty Exam Printing Request
     *
     * Partially update an examination printing request
     * using PATCH.
     *
     * Faculty members may update their own draft requests
     * according to existing authorization policies.
     *
     * Faculty ownership cannot be changed.
     *
     * @authenticated
     * @urlParam faculty integer required The Faculty user ID. Example: 22
     * @urlParam exam_printing_request integer required The printing request ID. Example: 229
     */
    public function update(UpdateExamPrintingRequest $request, User $faculty, ExamPrintingRequest $examPrintingRequest ) 
    {
        abort_unless($faculty->role === 'faculty', 404);

        if (!$this->isAble('update', $examPrintingRequest)) {
            return $this->notAuthorized(
                'You are not authorized to update this resource.'
            );
        }

        $attributes = $request->mappedAttributes();

        if ($message = $this->duplicateMessage($faculty->id, $attributes, $examPrintingRequest)) {
            return response()->json([
                'message' => $message,
                'errors' => ['data.attributes.section' => [$message]],
            ], 422);
        }

        $examPrintingRequest->update($attributes);

        return new ExamPrintingRequestResource(
            $examPrintingRequest->refresh()
        );
    }

    /**
     * Delete Faculty Exam Printing Request
     *
     * Delete an examination printing request when permitted
     * by the existing authorization policy.
     *
     * @authenticated
     * @urlParam faculty integer required The Faculty user ID. Example: 22
     * @urlParam exam_printing_request integer required The printing request ID. Example: 229
     *
     * @response 200 {"status":"success","message":"Exam printing request successfully deleted.","data":null}
     */
    public function destroy(Request $request, User $faculty, ExamPrintingRequest $examPrintingRequest) 
    {
        abort_unless($faculty->role === 'faculty', 404);

        if (!$this->isAble('delete', $examPrintingRequest)) {
            return $this->notAuthorized(
                'You are not authorized to delete this resource.'
            );
        }

        $examPrintingRequest->delete();

        return $this->ok(
            'Exam printing request successfully deleted.'
        );
    }

    /**
     * Prevent a second request for the same exam type + subject + section.
     * The same subject/section may be requested for a different exam type
     * (e.g. Midterm and Final are both allowed), and rejected requests do
     * not block a new one.
     */
    private function duplicateMessage(int $facultyId, array $attributes, ?ExamPrintingRequest $ignore = null): ?string
    {
        $examType = $attributes['exam_type'] ?? $ignore?->exam_type;
        $subject = $attributes['subject'] ?? $ignore?->subject;
        $section = $attributes['section'] ?? $ignore?->section;

        if (!$examType || !$subject || !$section) {
            return null;
        }

        $exists = ExamPrintingRequest::where('user_id', $facultyId)
            ->where('exam_type', $examType)
            ->where('subject', $subject)
            ->where('section', $section)
            ->whereNotIn('status', [ExamPrintingRequest::STATUS_REJECTED])
            ->when($ignore, fn ($q) => $q->whereKeyNot($ignore->id))
            ->exists();

        return $exists
            ? "Duplicate request: a {$examType} request already exists for this subject and section."
            : null;
    }
}
