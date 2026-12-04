<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use App\Notifications\ResetPasswordCode;
use Tests\TestCase;

class AuthenticationTest extends TestCase
{
    use RefreshDatabase;

    public function test_public_registration_always_creates_a_faculty_account(): void
    {
        $response = $this->postJson('/api/v1/auth/register', [
            'name' => 'New Faculty',
            'email' => 'new@example.com',
            'password' => 'Secret123!',
            'password_confirmation' => 'Secret123!',
            'role' => 'admin',
        ]);

        $response->assertCreated()->assertJsonPath('data.user.role', 'faculty');
        $this->assertDatabaseHas('users', ['email' => 'new@example.com', 'role' => 'faculty']);
    }

    public function test_login_returns_a_token_and_records_last_login(): void
    {
        $user = User::factory()->faculty()->create(['password' => Hash::make('Secret123!')]);

        $this->postJson('/api/v1/auth/login', ['email' => $user->email, 'password' => 'Secret123!'])
            ->assertOk()
            ->assertJsonStructure(['data' => ['authorization' => ['access_token']]]);

        $this->assertNotNull($user->fresh()->last_login_at);
    }

    public function test_login_with_wrong_password_is_rejected(): void
    {
        $user = User::factory()->faculty()->create();

        $this->postJson('/api/v1/auth/login', ['email' => $user->email, 'password' => 'wrong-password'])
            ->assertUnauthorized();
    }

    public function test_deactivated_account_cannot_log_in(): void
    {
        $user = User::factory()->faculty()->inactive()->create(['password' => Hash::make('Secret123!')]);

        $this->postJson('/api/v1/auth/login', ['email' => $user->email, 'password' => 'Secret123!'])
            ->assertForbidden();
    }

    public function test_existing_token_is_blocked_after_deactivation(): void
    {
        $user = User::factory()->faculty()->create();
        $client = $this->actingAsJwt($user);
        $user->update(['is_active' => false]);

        $client->getJson('/api/v1/auth/me')->assertForbidden();
    }

    public function test_protected_routes_require_authentication(): void
    {
        $this->getJson('/api/v1/exam-printing-requests')->assertUnauthorized();
        $this->getJson('/api/v1/dashboard')->assertUnauthorized();
    }

    public function test_logout_revokes_the_token(): void
    {
        $user = User::factory()->faculty()->create();
        $client = $this->actingAsJwt($user);

        $client->postJson('/api/v1/auth/logout')->assertOk();
        $this->app['auth']->forgetGuards();

        $client->getJson('/api/v1/auth/me')->assertUnauthorized();
    }

    public function test_user_can_update_own_profile_but_not_role(): void
    {
        $user = User::factory()->faculty()->create();

        $this->actingAsJwt($user)->patchJson('/api/v1/auth/profile', [
            'name' => 'Updated Name',
            'email' => $user->email,
            'department' => 'CCS',
            'role' => 'admin',
        ])->assertOk()->assertJsonPath('data.department', 'CCS');

        $this->assertSame('faculty', $user->fresh()->role);
    }

    public function test_change_password_requires_the_current_password(): void
    {
        $user = User::factory()->faculty()->create(['password' => Hash::make('Secret123!')]);

        $this->actingAsJwt($user)->putJson('/api/v1/auth/password', [
            'current_password' => 'not-it',
            'password' => 'NewSecret123!',
            'password_confirmation' => 'NewSecret123!',
        ])->assertUnprocessable();

        $this->actingAsJwt($user)->putJson('/api/v1/auth/password', [
            'current_password' => 'Secret123!',
            'password' => 'NewSecret123!',
            'password_confirmation' => 'NewSecret123!',
        ])->assertOk();

        $this->assertTrue(Hash::check('NewSecret123!', $user->fresh()->password));
    }

    public function test_password_can_be_reset_with_emailed_code(): void
    {
        Notification::fake();
        $user = User::factory()->faculty()->create();

        $this->postJson('/api/v1/auth/forgot-password', ['email' => $user->email])->assertOk();

        $token = null;
        Notification::assertSentTo($user, ResetPasswordCode::class, function ($notification) use (&$token) {
            $token = (fn () => $this->token)->call($notification);

            return true;
        });

        $this->postJson('/api/v1/auth/reset-password', [
            'email' => $user->email,
            'token' => $token,
            'password' => 'Reset12345!',
            'password_confirmation' => 'Reset12345!',
        ])->assertOk();

        $this->assertTrue(Hash::check('Reset12345!', $user->fresh()->password));
    }

    public function test_forgot_password_does_not_reveal_unknown_emails(): void
    {
        $this->postJson('/api/v1/auth/forgot-password', ['email' => 'nobody@example.com'])->assertOk();
    }
}
