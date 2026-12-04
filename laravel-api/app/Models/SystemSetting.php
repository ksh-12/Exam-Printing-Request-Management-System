<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Cache;

#[Fillable(['key', 'value', 'label', 'type', 'description'])]
class SystemSetting extends Model
{
    private const CACHE_KEY = 'system_settings.all';

    protected static function booted(): void
    {
        static::saved(fn () => Cache::forget(self::CACHE_KEY));
        static::deleted(fn () => Cache::forget(self::CACHE_KEY));
    }

    /** Read a setting value, cast by its declared type. */
    public static function get(string $key, mixed $default = null): mixed
    {
        $settings = Cache::rememberForever(
            self::CACHE_KEY,
            fn () => static::query()->get(['key', 'value', 'type'])->keyBy('key')->map(fn ($s) => ['value' => $s->value, 'type' => $s->type])->all()
        );

        if (!array_key_exists($key, $settings)) {
            return $default;
        }

        ['value' => $value, 'type' => $type] = $settings[$key];

        return match ($type) {
            'boolean' => in_array($value, ['1', 'true', 1, true], true),
            'number' => is_numeric($value) ? $value + 0 : $default,
            default => $value ?? $default,
        };
    }
}
