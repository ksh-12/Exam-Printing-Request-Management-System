<?php

namespace App\Http\Requests\Api\V1;

use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;

class BaseUserRequest extends FormRequest
{
    /**
     * Determine if the user is authorized to make this request.
     */
    public function authorize(): bool
    {
        return false;
    }

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            //
        ];
    }

    public function mappedAttributes(array $otherAttributes = []): array
    {
        $map = [
            'data.attributes.name' => 'name',
            'data.attributes.email' => 'email',
            'data.attributes.role' => 'role',
            'data.attributes.password' => 'password',
            'data.attributes.employeeId' => 'employee_id',
            'data.attributes.department' => 'department',
            'data.attributes.phone' => 'phone',
            'data.attributes.isActive' => 'is_active',
            'data.attributes.assignedSubjects' => 'assigned_subjects',
            'data.attributes.assignedClasses' => 'assigned_classes',
        ];

        $attributes = [];

        foreach ($map as $path => $column) {
            if ($this->exists($path)) {
                $attributes[$column] = $this->input($path);
            }
        }

        if (array_key_exists('is_active', $attributes)) {
            $attributes['is_active'] = filter_var($attributes['is_active'], FILTER_VALIDATE_BOOLEAN);
        }

        return array_merge($attributes, $otherAttributes);
    }

    /** Attribute keys accepted in data.attributes. */
    protected const ALLOWED_ATTRIBUTES = 'array:name,email,role,password,employeeId,department,phone,isActive,assignedSubjects,assignedClasses';

    /** Validation rules for the optional profile attributes. */
    protected function profileRules(): array
    {
        return [
            'data.attributes.employeeId' => ['sometimes', 'nullable', 'string', 'max:50'],
            'data.attributes.department' => ['sometimes', 'nullable', 'string', 'max:255'],
            'data.attributes.phone' => ['sometimes', 'nullable', 'string', 'max:30'],
            'data.attributes.isActive' => ['sometimes', 'boolean'],
            'data.attributes.assignedSubjects' => ['sometimes', 'nullable', 'array'],
            'data.attributes.assignedSubjects.*' => ['string', 'max:255'],
            'data.attributes.assignedClasses' => ['sometimes', 'nullable', 'array'],
            'data.attributes.assignedClasses.*.program' => ['required', 'string', 'max:100'],
            'data.attributes.assignedClasses.*.yearLevel' => ['required', 'string', 'max:50'],
            'data.attributes.assignedClasses.*.section' => ['required', 'string', 'max:50'],
        ];
    }
}
