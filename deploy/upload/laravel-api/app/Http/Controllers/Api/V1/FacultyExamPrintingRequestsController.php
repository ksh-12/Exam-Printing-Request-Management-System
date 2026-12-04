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

        $examPrintingRequest->update(
            $request->mappedAttributes()
        );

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

        $examPrintingRequest->update(
            $request->mappedAttributes()
        );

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
}
