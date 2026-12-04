<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\SystemSetting;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * @group System Settings
 */
class SystemSettingController extends APIController
{
    public function index(): JsonResponse
    {
        if (!$this->isAble('manage-settings', SystemSetting::class)) {
            return $this->notAuthorized('Only administrators can view system settings.');
        }

        return $this->ok('System settings', SystemSetting::orderBy('id')->get()->map(fn (SystemSetting $s) => [
            'key' => $s->key,
            'label' => $s->label,
            'value' => $s->value ?? '',
            'type' => $s->type,
            'description' => $s->description,
        ])->values());
    }

    public function update(Request $request): JsonResponse
    {
        if (!$this->isAble('manage-settings', SystemSetting::class)) {
            return $this->notAuthorized('Only administrators can change system settings.');
        }

        $values = $request->validate(['settings' => ['required', 'array']])['settings'];
        $settings = SystemSetting::whereIn('key', array_keys($values))->get()->keyBy('key');

        $errors = [];
        foreach ($values as $key => $value) {
            $setting = $settings->get($key);
            if (!$setting) {
                $errors[$key] = 'Unknown setting.';
            } elseif ($setting->type === 'number' && $value !== '' && $value !== null && !is_numeric($value)) {
                $errors[$key] = "{$setting->label} must be a number.";
            } elseif ($setting->type === 'boolean' && !in_array((string) $value, ['0', '1', 'true', 'false'], true)) {
                $errors[$key] = "{$setting->label} must be true or false.";
            } elseif (is_string($value) && mb_strlen($value) > 2000) {
                $errors[$key] = "{$setting->label} is too long.";
            }
        }
        if ($errors) {
            throw ValidationException::withMessages($errors);
        }

        DB::transaction(function () use ($values, $settings) {
            foreach ($values as $key => $value) {
                $setting = $settings[$key];
                $new = $setting->type === 'boolean' ? (in_array((string) $value, ['1', 'true'], true) ? '1' : '0') : (string) ($value ?? '');
                if ($new !== (string) $setting->value) {
                    $old = $setting->value;
                    $setting->update(['value' => $new]);
                    AuditLogger::log('setting.updated', $setting, "Changed {$setting->label}", [$key => $old], [$key => $new]);
                }
            }
        });

        return $this->ok('System settings saved.');
    }
}
