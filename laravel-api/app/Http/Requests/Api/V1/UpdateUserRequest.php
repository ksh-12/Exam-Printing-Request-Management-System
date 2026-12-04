<?php

namespace App\Http\Requests\Api\V1;

use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateUserRequest extends BaseUserRequest
{
    /**
     * Determine if the user is authorized to make this request.
     */
    public function authorize(): bool
    {
        return $this->user('api') !== null;
    }

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        $target = $this->route('user');

        return [
            'data' => ['required', 'array'],
            'data.type' => ['sometimes', 'required', 'in:user'],

            'data.attributes' => [
                'required',
                self::ALLOWED_ATTRIBUTES,
                'min:1',
            ],

            'data.attributes.name' => [
                'sometimes',
                'required',
                'string',
                'max:255',
            ],

            'data.attributes.email' => [
                'sometimes',
                'required',
                'email',
                'max:255',
                Rule::unique('users', 'email')->ignore($target),
            ],

            'data.attributes.role' => [
                'sometimes',
                'required',
                'in:faculty,staff,admin',
            ],

            'data.attributes.password' => [
                'sometimes',
                'required',
                'string',
                'min:8',
            ],

            'data.relationships' => ['missing'],
        ] + $this->profileRules();
    }
}
