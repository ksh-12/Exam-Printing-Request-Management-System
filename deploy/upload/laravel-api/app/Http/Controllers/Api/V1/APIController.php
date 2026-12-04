<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Traits\ApiResponses;
use Illuminate\Support\Facades\Gate;
use Illuminate\Http\Request;

class APIController extends Controller
{
    use ApiResponses;

    protected function include(string $relationship): bool
    {
        $param = request()->query('include');

        if (!is_string($param) || $param === '') {
            return false;
        }

        $includeValues = explode(',', strtolower($param));

        return in_array(strtolower($relationship), array_map('trim', $includeValues), true);
    }

    /**
 * Check whether the authenticated API user
 * can perform the requested model action.
 */
    protected function isAble(string $ability, mixed $target): bool
    {
        $user = auth('api')->user();

        return $user !== null
            && Gate::forUser($user)->allows($ability, $target);
    }

    /** Standard pagination metadata (same keys as Laravel resource collections). */
    protected function meta(\Illuminate\Contracts\Pagination\LengthAwarePaginator $page): array
    {
        return [
            'current_page' => $page->currentPage(),
            'last_page' => $page->lastPage(),
            'per_page' => $page->perPage(),
            'total' => $page->total(),
        ];
    }
}
