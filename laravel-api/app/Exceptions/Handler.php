<?php

namespace App\Exceptions;

use Illuminate\Foundation\Exceptions\Handler as ExceptionHandler;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Validation\ValidationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Symfony\Component\HttpKernel\Exception\MethodNotAllowedHttpException;
use Throwable;

class Handler extends ExceptionHandler
{
    public function render($request, Throwable $e)
    {
        if (!$request->is('api/*')) {
            return parent::render($request, $e);
        }

        if ($e instanceof ValidationException) {
            $errors = [];

            foreach ($e->errors() as $field => $messages) {
                foreach ($messages as $message) {
                    $errors[] = [
                        'status' => 422,
                        'message' => $message,
                        'source' => $field,
                    ];
                }
            }

            return response()->json(['errors' => $errors], 422);
        }

        if ($e instanceof AuthenticationException) {
            return $this->apiError(401, 'Unauthenticated.');
        }

        if ($e instanceof AuthorizationException) {
            return $this->apiError(403, 'You are not authorized to perform this action.');
        }

        if ($e instanceof ModelNotFoundException) {
            return $this->apiError(404, 'Resource not found.', $e->getModel());
        }

        if ($e instanceof MethodNotAllowedHttpException) {
            return $this->apiError(405, 'HTTP method not allowed.', 'Method');
        }

        if ($e instanceof NotFoundHttpException) {
            // Route misses carry no message; abort(404, 'reason') carries one.
            $message = $e->getMessage();

            return $this->apiError(
                404,
                $message !== '' ? $message : 'API endpoint or resource not found.',
                'Route'
            );
        }

        if ($e instanceof HttpExceptionInterface) {
            $status = $e->getStatusCode();

            // Client errors (e.g. abort(409, 'reason')) expose their message;
            // server errors never leak internal details.
            return $this->apiError(
                $status,
                $status >= 500
                    ? 'An unexpected server error occurred.'
                    : ($e->getMessage() !== '' ? $e->getMessage() : 'The request could not be completed.')
            );
        }

        report($e);

        return $this->apiError(500, 'An unexpected server error occurred.');
    }

    private function apiError(
        int $status,
        string $message,
        string $source = ''
    ): JsonResponse {
        return response()->json([
            'errors' => [
                [
                    'status' => $status,
                    'message' => $message,
                    'source' => $source,
                ],
            ],
        ], $status);
    }
}