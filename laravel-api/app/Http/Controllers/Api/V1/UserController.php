<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\User;
use App\Http\Resources\V1\UserResource;
use App\Http\Requests\Api\V1\StoreUserRequest;
use App\Http\Requests\Api\V1\ReplaceUserRequest;
use App\Http\Requests\Api\V1\UpdateUserRequest;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use App\Services\AuditLogger;

/**
     * @group User Management
     *
     * Admin-only APIs for managing Faculty, Staff, and Admin accounts.
     *
     * All endpoints require JWT authentication and the
     * user:manage permission.
     */
class UserController extends APIController
{
    /**
     * List Users
     *
     * Retrieve a paginated list of user accounts.
     * Accessible only to authorized Admin users.
     *
     * @authenticated
     * @queryParam page integer Page number. Example: 1
     * @queryParam role string Filter users by role. Example: faculty
     * @queryParam name string Search users by name. Example: Juan
     *
     * @response 403 {"errors":[{"status":403,"message":"You are not authorized to view users.","source":""}]}
     */
    public function index(Request $request)
    {
        if (!$this->isAble('viewAny', User::class)) {
            return $this->notAuthorized(
                'You are not authorized to view users.'
            );
        }

        $query = User::query();

        // Filter by role: ?role=faculty
        if ($request->filled('role')) {
            $query->where('role', $request->query('role'));
        }

        // Filter by name: ?name=Juan
        if ($request->filled('name')) {
            $query->where(
                'name',
                'like',
                '%' . $request->query('name') . '%'
            );
        }

        // Filter by account status: ?isActive=1
        if ($request->filled('isActive')) {
            $query->where('is_active', filter_var($request->query('isActive'), FILTER_VALIDATE_BOOLEAN));
        }

        $query->orderBy('id');

        return UserResource::collection(
            $query->paginate(min(100, max(1, (int) $request->query('per_page', 15))))->withQueryString()
        );
    }

    /**
     * Create User
     *
     * Create a new Faculty, Staff, or Admin account.
     * Only authorized Admin users can create accounts.
     *
     * @authenticated
     *
     * @bodyParam data.type string required Resource type. Example: user
     * @bodyParam data.attributes.name string required Full name. Example: Juan Dela Cruz
     * @bodyParam data.attributes.email string required Unique email address. Example: juan@example.com
     * @bodyParam data.attributes.role string required Account role: faculty, staff, or admin. Example: staff
     * @bodyParam data.attributes.password string required Account password, minimum 8 characters. Example: ExamplePass123!
     *
     * @response 201 {"data":{"type":"user","id":"28","attributes":{"name":"Juan Dela Cruz","role":"staff","email":"juan@example.com"}}}
     */
    public function store(StoreUserRequest $request)
    {
        if (!$this->isAble('create', User::class)) {
            return $this->notAuthorized(
                'You are not authorized to create users.'
            );
        }

        $user = User::create(
            $request->mappedAttributes()
        );

        AuditLogger::log('user.created', $user, "Created {$user->role} account {$user->email}", [], $user->only(['name', 'email', 'role']));

        return (new UserResource($user->refresh()))
            ->response()
            ->setStatusCode(201);
    }

    /**
     * Show User
     *
     * Retrieve the details of a specific user account.
     * Accessible only to authorized Admin users.
     *
     * @authenticated
     * @urlParam user integer required The user ID. Example: 22
     */
    public function show(User $user)
    {
        if (!$this->isAble('view', $user)) {
            return $this->notAuthorized(
                'You are not authorized to view this user.'
            );
        }

        return new UserResource($user);
    }

    /**
     * Update User
     *
     * Partially update an existing user account using PATCH.
     * Only the submitted attributes will be updated.
     *
     * The system prevents demoting the last Admin.
     *
     * @authenticated
     * @urlParam user integer required The user ID. Example: 22
     *
     * @bodyParam data.type string Resource type. Example: user
     * @bodyParam data.attributes.name string Updated full name. Example: Updated Faculty
     * @bodyParam data.attributes.email string Updated email address. Example: updated@example.com
     * @bodyParam data.attributes.role string Updated account role. Example: faculty
     * @bodyParam data.attributes.password string Updated password. Example: NewPassword123!
     */
    public function update( UpdateUserRequest $request, User $user)
    { 
        if (!$this->isAble('update', $user)) {
            return $this->notAuthorized(
                'You are not authorized to update this user.'
            );
        }

        $attributes = $request->mappedAttributes();

        if (
            array_key_exists('is_active', $attributes)
            && $attributes['is_active'] === false
            && $user->role === 'admin'
        ) {
            return $this->error('Admin accounts cannot be deactivated.', 409);
        }

        return DB::transaction(function () use ($user, $attributes) {

            // Do not remove (demote or deactivate) the last active admin.
            $removesAdmin = $user->role === 'admin' && (
                (isset($attributes['role']) && $attributes['role'] !== 'admin')
                || (array_key_exists('is_active', $attributes) && $attributes['is_active'] === false)
            );

            if ($removesAdmin) {
                $admins = User::where('role', 'admin')
                    ->where('is_active', true)
                    ->lockForUpdate()
                    ->count();

                if ($admins <= 1) {
                    return $this->error('Cannot demote or deactivate the last active admin.', 409);
                }
            }

            $user->update($attributes);
            [$old, $new] = AuditLogger::changes($user);

            if ($new) {
                $action = array_key_exists('is_active', $new)
                    ? ($new['is_active'] ? 'user.activated' : 'user.deactivated')
                    : 'user.updated';
                AuditLogger::log($action, $user, "Updated account {$user->email}", $old, $new);
            }

            return new UserResource($user->refresh());
        });
    }

   /**
     * Delete User
     *
     * Delete a user account when permitted.
     *
     * The system prevents deleting the last Admin or
     * users with existing exam printing requests.
     *
     * @authenticated
     * @urlParam user integer required The user ID. Example: 28
     *
     * @response 200 {"status":"success","message":"User successfully deleted.","data":null}
     * @response 409 {"message":"Cannot delete a user with existing exam printing requests."}
     */
    public function destroy(User $user)
    {
        if (!$this->isAble('delete', $user)) {
            return $this->notAuthorized(
                'You are not authorized to delete this user.'
            );
        }

        return DB::transaction(function () use ($user) {

            if ($user->role === 'admin') {
                $admins = User::where('role', 'admin')
                    ->lockForUpdate()
                    ->count();

                if ($admins <= 1) {
                    return response()->json([
                        'message' => 'Cannot delete the last admin.'
                    ], 409);
                }
            }

            // Preserve accounts with printing request or examination history.
            if ($user->examPrintingRequests()->exists() || $user->examinations()->exists()) {
                return $this->error(
                    'Cannot delete a user with existing printing or examination records. Deactivate the account instead.',
                    409
                );
            }

            AuditLogger::log('user.deleted', $user, "Deleted account {$user->email}", $user->only(['name', 'email', 'role']));
            $user->delete();

            return $this->ok('User successfully deleted.');
        });

    }

    /**
     * Replace User
     *
     * Replace editable user information using PUT.
     * Name, email, role, and password are required.
     *
     * Only authorized Admin users can replace accounts.
     * The last Admin cannot be demoted.
     *
     * @authenticated
     * @urlParam user integer required The user ID. Example: 22
     *
     * @bodyParam data.type string required Resource type. Example: user
     * @bodyParam data.attributes.name string required Full name. Example: Juan Dela Cruz
     * @bodyParam data.attributes.email string required Email address. Example: juan@example.com
     * @bodyParam data.attributes.role string required User role. Example: staff
     * @bodyParam data.attributes.password string required Password. Example: ExamplePass123!
     */
    public function replace(ReplaceUserRequest $request, User $user) 
    {
        if (!$this->isAble('replace', $user)) {
            return $this->notAuthorized(
                'You are not authorized to replace this user.'
            );
        }

        $attributes = $request->mappedAttributes();

        return DB::transaction(function () use ($user, $attributes) {

            // Do not remove the last admin.
            if (
                $user->role === 'admin'
                && $attributes['role'] !== 'admin'
            ) {
                $admins = User::where('role', 'admin')
                    ->lockForUpdate()
                    ->count();

                if ($admins <= 1) {
                    return response()->json([
                        'message' => 'Cannot demote the last admin.'
                    ], 409);
                }
            }

            $user->update($attributes);

            return new UserResource($user->refresh());
        });
    }

}
