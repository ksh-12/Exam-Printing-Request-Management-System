<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Resources\V1\UserResource;
use App\Models\User;
use App\Http\Filters\V1\FacultyFilter;
use Illuminate\Http\Request;

/**
 * @group Faculty Management
 *
 * APIs for viewing Faculty members and their examination
 * printing requests.
 *
 * Only authenticated Staff and Admin users can access
 * these endpoints.
 */
class FacultyController extends APIController
{
    /**
     * List Faculty
     *
     * Retrieve a paginated list of Faculty members
     * who have submitted examination printing requests.
     *
     * Only Staff and Admin users can access this endpoint.
     *
     * @authenticated
     * @queryParam page integer Page number. Example: 1
     * @queryParam include string Include related exam printing requests. Example: examPrintingRequests
     *
     * @response 403 {"errors":[{"status":403,"message":"The request could not be completed.","source":""}]}
     */
    public function index(Request $request, FacultyFilter $filters)
    {
        abort_unless(
            in_array(auth('api')->user()?->role, ['staff', 'admin'], true),
            403
        );

        $query = User::where('role', 'faculty')
            ->has('examPrintingRequests');

        if ($this->include('examPrintingRequests')) {
            $query->with('examPrintingRequests');
        }

        $query->filter($filters);

        if (!$request->filled('sort')) {
            $query->orderBy('id');
        }

        return UserResource::collection(
            $query->paginate(15)->withQueryString()
        );
    }

    /**
     * Store a newly created resource in storage.
     */
    public function store(Request $request)
    {
        //
    }

    /**
     * Show Faculty
     *
     * Retrieve information about a specific Faculty member.
     * Optionally include their examination printing requests.
     *
     * Only Staff and Admin users can access this endpoint.
     *
     * @authenticated
     * @urlParam faculty integer required The Faculty user ID. Example: 22
     * @queryParam include string Include examination printing requests. Example: examPrintingRequests
     *
     * @response 404 {"errors":[{"status":404,"message":"API endpoint or resource not found.","source":"Route"}]}
     */
    public function show(User $faculty)
    {
        abort_unless(
            in_array(auth('api')->user()?->role, ['staff', 'admin'], true),
            403
        );

        abort_unless($faculty->role === 'faculty', 404);

        if ($this->include('examPrintingRequests')) {
            $faculty->load('examPrintingRequests');
        }

        return new UserResource($faculty);
    }

    /**
     * Update the specified resource in storage.
     */
    public function update(Request $request, string $id)
    {
        //
    }

    /**
     * Remove the specified resource from storage.
     */
    public function destroy(string $id)
    {
        //
    }
}
