<?php

namespace App\Traits;

use Illuminate\Http\JsonResponse;

trait ApiResponses
{
    protected function ok(string $message, mixed $data = null): JsonResponse
    {
        return $this->success($message, $data, 200);
    }

    protected function success(
        string $message,
        mixed $data = null,
        int $statusCode = 200
    ): JsonResponse {
        return response()->json([
            'status' => 'success',
            'message' => $message,
            'data' => $data,
        ], $statusCode);
    }

    /**
     * Step 25: Standard API error response.
     * Accepts a message or an array of errors.
     */
    protected function error(
        string|array $errors = [],
        ?int $statusCode = null
    ): JsonResponse {
        if (is_string($errors)) {
            return response()->json([
                'errors' => [
                    [
                        'status' => $statusCode ?? 400,
                        'message' => $errors,
                        'source' => '',
                    ],
                ],
            ], $statusCode ?? 400);
        }

        $status = $statusCode ?? ($errors[0]['status'] ?? 500);

        if ($status < 100 || $status > 599) {
            $status = 500;
        }

        return response()->json([
            'errors' => $errors,
        ], $status);
    }

    /**
     * 403 Forbidden: authenticated but not allowed.
     */
    protected function notAuthorized(
        string $message = 'You are not authorized to update this resource.'
    ): JsonResponse {
        return $this->error([
            [
                'status' => 403,
                'message' => $message,
                'source' => '',
            ],
        ], 403);
    }
}