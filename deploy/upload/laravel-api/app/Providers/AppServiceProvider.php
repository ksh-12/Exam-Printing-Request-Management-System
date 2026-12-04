<?php

namespace App\Providers;

use Illuminate\Support\ServiceProvider;
use App\Models\ExamPrintingRequest;
use App\Policies\V1\ExamPrintingRequestPolicy;
use Illuminate\Support\Facades\Gate;
use App\Models\User;
use App\Permissions\V1\Abilities;
use App\Policies\V1\UserPolicy;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
            Gate::policy(
            ExamPrintingRequest::class,
            ExamPrintingRequestPolicy::class
        );

        Gate::policy(
            User::class, 
            UserPolicy::class
        );

        Gate::policy(\App\Models\Examination::class, \App\Policies\V1\ExaminationPolicy::class);

        // Role + JWT ability gates for non-owned resources.
        $ability = fn (array $roles, string $ability) => fn (User $user, mixed $target = null) =>
            in_array($user->role, $roles, true) && $user->tokenCan($ability);

        Gate::define('view-printing', $ability(['staff', 'admin'], Abilities::VIEW_ALL_REQUESTS));
        Gate::define('manage-printing', $ability(['staff'], Abilities::MANAGE_PRINTING));
        Gate::define('manage-rates', $ability(['admin'], Abilities::MANAGE_RATES));
        Gate::define('view-reports', $ability(['staff', 'admin'], Abilities::VIEW_REPORTS));
        Gate::define('view-audit-logs', $ability(['admin'], Abilities::VIEW_AUDIT_LOGS));
        Gate::define('manage-settings', $ability(['admin'], Abilities::MANAGE_SETTINGS));

        RateLimiter::for('api', fn (Request $request) => Limit::perMinute(120)->by($request->user('api')?->id ?: $request->ip()));
        RateLimiter::for('auth', fn (Request $request) => [
            Limit::perMinute(10)->by($request->ip()),
            Limit::perMinute(5)->by(strtolower((string) $request->input('email')) . '|' . $request->ip()),
        ]);
    }
}
