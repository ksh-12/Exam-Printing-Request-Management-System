<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Blocks deactivated accounts even if they still hold a valid JWT.
 */
class EnsureUserIsActive
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user('api');

        if ($user && $user->is_active === false) {
            try {
                auth('api')->logout();
            } catch (\Throwable) {
                // Token may already be invalid; the account remains blocked either way.
            }

            return response()->json([
                'errors' => [[
                    'status' => 403,
                    'message' => 'Your account has been deactivated. Please contact the Business Center administrator.',
                    'source' => '',
                ]],
            ], 403);
        }

        return $next($request);
    }
}
