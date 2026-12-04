<?php

namespace App\Services;

use App\Models\AuditLog;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;

class AuditLogger
{
    /** Attributes that must never be written to the audit trail. */
    private const REDACTED = ['password', 'remember_token', 'path', 'processed_image_path'];

    public static function log(
        string $action,
        ?Model $subject = null,
        ?string $description = null,
        array $oldValues = [],
        array $newValues = [],
        ?User $user = null,
    ): AuditLog {
        $request = request();

        return AuditLog::create([
            'user_id' => ($user ?? auth('api')->user())?->id,
            'action' => $action,
            'auditable_type' => $subject ? class_basename($subject) : null,
            'auditable_id' => $subject?->getKey(),
            'old_values' => self::clean($oldValues) ?: null,
            'new_values' => self::clean($newValues) ?: null,
            'description' => $description ? mb_substr($description, 0, 255) : null,
            'ip_address' => $request?->ip(),
            'user_agent' => $request ? mb_substr((string) $request->userAgent(), 0, 500) : null,
            'created_at' => now(),
        ]);
    }

    /** Old/new values of the attributes changed on a model that was just saved. */
    public static function changes(Model $model): array
    {
        $new = $model->getChanges();
        unset($new['updated_at']);
        $old = array_intersect_key($model->getOriginal(), $new);

        return [$old, $new];
    }

    private static function clean(array $values): array
    {
        return array_diff_key($values, array_flip(self::REDACTED));
    }
}
