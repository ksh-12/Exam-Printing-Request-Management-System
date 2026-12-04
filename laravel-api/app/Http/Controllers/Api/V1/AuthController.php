<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\RegisterUserRequest;
use App\Http\Requests\Api\LoginUserRequest;
use App\Models\SystemSetting;
use App\Models\User;
use App\Services\AuditLogger;
use App\Traits\ApiResponses;
use Illuminate\Auth\Events\PasswordReset;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Facades\Storage;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password as PasswordRule;

/**
 * @group Authentication
 *
 * APIs for Faculty registration, user login,
 * JWT token management, and authentication.
 */
class AuthController extends Controller
{
    use ApiResponses;

    /**
     * Register Faculty
     *
     * Register a new Faculty account.
     * New users are automatically assigned the Faculty role.
     *
     * @unauthenticated
     *
     * @response 201 {"status":"success","message":"Faculty registered successfully","data":{"user":{"id":22,"name":"Sample Faculty","email":"faculty@example.com","role":"faculty"},"authorization":{"access_token":"example_jwt_token","token_type":"bearer","expires_in":3600}}}
     */
    public function register(RegisterUserRequest $request): JsonResponse
    {
        if (!SystemSetting::get('allow_faculty_registration', true)) {
            return $this->error('Faculty registration is currently disabled. Please contact the Business Center.', 403);
        }

        $data = $request->validated();

        // The role is always Faculty; any role sent by the client is ignored.
        $user = User::create([
            'name' => $data['name'],
            'email' => $data['email'],
            'password' => Hash::make($data['password']),
            'role' => 'faculty',
            'is_active' => true,
            'last_login_at' => now(),
        ]);

        $token = Auth::guard('api')->login($user);
        AuditLogger::log('auth.registered', $user, "Faculty account registered: {$user->email}", [], [], $user);

        return $this->success('Faculty registered successfully', [
            'user' => $user->fresh(),
            'authorization' => $this->tokenResponse($token),
        ], 201);
    }

    /**
     * Login User
     *
     * Authenticate a Faculty, Staff, or Admin account
     * using an email address and password.
     *
     * Returns a JWT access token for protected API endpoints.
     *
     * @unauthenticated
     *
     * @response 200 {"status":"success","message":"Successfully logged in","data":{"user":{"id":22,"name":"Sample Faculty","email":"faculty@example.com","role":"faculty"},"authorization":{"access_token":"example_jwt_token","token_type":"bearer","expires_in":3600}}}
     * @response 401 {"errors":[{"status":401,"message":"Invalid email or password","source":""}]}
     */
    public function login(LoginUserRequest $request): JsonResponse
    {
        $credentials = $request->validated();

        $token = Auth::guard('api')->attempt($credentials);

        if (!$token) {
            AuditLogger::log('auth.login_failed', null, "Failed login for {$credentials['email']}");

            return $this->error('Invalid email or password', 401);
        }

        /** @var User $user */
        $user = Auth::guard('api')->user();

        if ($user->is_active === false) {
            Auth::guard('api')->logout();

            return $this->error('Your account has been deactivated. Please contact the Business Center administrator.', 403);
        }

        $user->forceFill(['last_login_at' => now()])->save();
        AuditLogger::log('auth.login', $user, "{$user->email} signed in", [], [], $user);

        return $this->ok('Successfully logged in', [
            'user' => $user,
            'authorization' => $this->tokenResponse($token),
        ]);
    }

    /**
     * Get Authenticated User
     *
     * Retrieve the profile of the currently authenticated
     * Faculty, Staff, or Admin user.
     *
     * @authenticated
     *
     * @response 200 {"status":"success","message":"Authenticated user retrieved successfully","data":{"id":22,"name":"Sample Faculty","email":"faculty@example.com","role":"faculty"}}
     * @response 401 {"errors":[{"status":401,"message":"Unauthenticated.","source":""}]}
     */
    public function me(): JsonResponse
    {
        return $this->ok(
            'Authenticated user retrieved successfully',
            Auth::guard('api')->user()
        );
    }

    /**
     * Refresh JWT Token
     *
     * Generate a new JWT access token for an authenticated user.
     *
     * @authenticated
     *
     * @response 200 {"status":"success","message":"Token refreshed successfully","data":{"authorization":{"access_token":"new_example_jwt_token","token_type":"bearer","expires_in":3600}}}
     */
    public function refresh(): JsonResponse
    {
        $token = Auth::guard('api')->refresh();

        return $this->ok('Token refreshed successfully', [
            'authorization' => $this->tokenResponse($token),
        ]);
    }

    /**
     * Logout User
     *
     * Invalidate the current JWT access token
     * and log out the authenticated user.
     *
     * @authenticated
     *
     * @response 200 {"status":"success","message":"Successfully logged out","data":null}
     */
    public function logout(): JsonResponse
    {
        AuditLogger::log('auth.logout', Auth::guard('api')->user(), 'Signed out');
        Auth::guard('api')->logout();

        return $this->ok('Successfully logged out');
    }

    /**
     * Update Profile
     *
     * Update the authenticated user's own profile. Role and status cannot be changed here.
     *
     * @authenticated
     */
    public function updateProfile(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = Auth::guard('api')->user();

        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'email', 'max:255', Rule::unique('users', 'email')->ignore($user->id)],
            'employee_id' => ['nullable', 'string', 'max:50'],
            'department' => ['nullable', 'string', 'max:255'],
            'phone' => ['nullable', 'string', 'max:30'],
        ]);

        $user->update($data);
        [$old, $new] = AuditLogger::changes($user);
        if ($new) {
            AuditLogger::log('user.profile_updated', $user, 'Profile updated', $old, $new, $user);
        }

        return $this->ok('Profile updated successfully', $user->fresh());
    }

    /**
     * Upload / replace the profile photo (JPG, PNG or WEBP, max 5 MB).
     *
     * @authenticated
     */
    public function uploadAvatar(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = Auth::guard('api')->user();
        $request->validate(['avatar' => ['required', 'image', 'mimes:jpg,jpeg,png,webp', 'max:5120']]);

        $old = $user->avatar_path;
        $path = $request->file('avatar')->store("avatars/{$user->id}", 'local');
        $user->forceFill(['avatar_path' => $path])->save();
        if ($old && $old !== $path) {
            Storage::disk('local')->delete($old);
        }
        AuditLogger::log('user.avatar_updated', $user, 'Profile photo updated', [], [], $user);

        return $this->ok('Profile photo updated', $user->fresh());
    }

    /** @authenticated */
    public function removeAvatar(): JsonResponse
    {
        /** @var User $user */
        $user = Auth::guard('api')->user();
        if ($user->avatar_path) {
            Storage::disk('local')->delete($user->avatar_path);
            $user->forceFill(['avatar_path' => null])->save();
            AuditLogger::log('user.avatar_removed', $user, 'Profile photo removed', [], [], $user);
        }

        return $this->ok('Profile photo removed', $user->fresh());
    }

    /**
     * Stream a user's profile photo (any signed-in user may view it).
     *
     * @authenticated
     */
    public function avatar(User $user)
    {
        abort_unless($user->avatar_path && Storage::disk('local')->exists($user->avatar_path), 404, 'No profile photo.');

        return Storage::disk('local')->response($user->avatar_path, null, ['Cache-Control' => 'private, max-age=86400']);
    }

    /**
     * Change Password
     *
     * @authenticated
     */
    public function changePassword(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = Auth::guard('api')->user();

        $data = $request->validate([
            'current_password' => ['required', 'string', 'current_password:api'],
            'password' => ['required', 'string', PasswordRule::min(8), 'confirmed', 'different:current_password'],
        ]);

        $user->update(['password' => Hash::make($data['password'])]);
        AuditLogger::log('auth.password_changed', $user, 'Password changed', [], [], $user);

        return $this->ok('Password updated successfully.');
    }

    /**
     * Forgot Password
     *
     * Email a password reset code. The response is identical whether or not
     * the email exists, to avoid revealing registered accounts.
     *
     * @unauthenticated
     */
    public function forgotPassword(Request $request): JsonResponse
    {
        $data = $request->validate(['email' => ['required', 'email']]);

        $status = Password::sendResetLink(['email' => $data['email']]);

        if ($status === Password::RESET_THROTTLED) {
            return $this->error('Please wait before requesting another reset code.', 429);
        }

        return $this->ok('If the email is registered, a password reset code has been sent.');
    }

    /**
     * Reset Password
     *
     * @unauthenticated
     */
    public function resetPassword(Request $request): JsonResponse
    {
        $data = $request->validate([
            'email' => ['required', 'email'],
            'token' => ['required', 'string'],
            'password' => ['required', 'string', PasswordRule::min(8), 'confirmed'],
        ]);

        $status = Password::reset($data, function (User $user, string $password) {
            $user->forceFill(['password' => Hash::make($password)])->save();
            event(new PasswordReset($user));
            AuditLogger::log('auth.password_reset', $user, 'Password reset via email code', [], [], $user);
        });

        if ($status !== Password::PASSWORD_RESET) {
            return $this->error([[
                'status' => 422,
                'message' => 'The reset code is invalid or has expired.',
                'source' => 'token',
            ]], 422);
        }

        return $this->ok('Your password has been reset. You can now sign in.');
    }

    private function tokenResponse(string $token): array
    {
        return [
            'access_token' => $token,
            'token_type' => 'bearer',
            'expires_in' => Auth::guard('api')->factory()->getTTL() * 60,
        ];
    }
}
