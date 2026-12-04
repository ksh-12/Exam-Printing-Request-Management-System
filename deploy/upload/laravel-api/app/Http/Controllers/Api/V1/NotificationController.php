<?php

namespace App\Http\Controllers\Api\V1;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Notifications\DatabaseNotification;

/**
 * @group Notifications
 *
 * Database notifications of the authenticated user only.
 */
class NotificationController extends APIController
{
    public function index(Request $request): JsonResponse
    {
        $query = $request->user('api')->notifications();

        if ($request->boolean('unread')) {
            $query->whereNull('read_at');
        }

        $page = $query->paginate(20)->withQueryString();

        return response()->json([
            'data' => $page->getCollection()->map(fn (DatabaseNotification $n) => self::transform($n))->values(),
            'meta' => $this->meta($page),
        ]);
    }

    public function unreadCount(Request $request): JsonResponse
    {
        return $this->ok('Unread notifications', ['count' => $request->user('api')->unreadNotifications()->count()]);
    }

    public function markRead(Request $request, string $id): JsonResponse
    {
        // Scoped to the current user, so other users' notifications return 404.
        $notification = $request->user('api')->notifications()->whereKey($id)->firstOrFail();
        $notification->markAsRead();

        return $this->ok('Notification marked as read.', self::transform($notification));
    }

    public function markAllRead(Request $request): JsonResponse
    {
        $request->user('api')->unreadNotifications()->update(['read_at' => now()]);

        return $this->ok('All notifications marked as read.');
    }

    public static function transform(DatabaseNotification $notification): array
    {
        return [
            'id' => $notification->id,
            'type' => $notification->type,
            'data' => $notification->data,
            'readAt' => $notification->read_at,
            'createdAt' => $notification->created_at,
        ];
    }
}
