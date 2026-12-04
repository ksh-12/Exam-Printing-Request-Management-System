<?php

namespace App\Http\Requests\Api\V1;

use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use App\Models\ExamPrintingRequest;
use App\Permissions\V1\Abilities;

class ReplaceExamPrintingRequest extends BaseExamPrintingRequest
{
    /**
     * Determine if the user is authorized to make this request.
     */
    public function authorize(): bool
    {
        $user = $this->user('api');

    $examPrintingRequest = $this->route('exam_printing_request');

    return $user !== null
        && $user->role === 'faculty'
        && $user->tokenCan(Abilities::UPDATE_OWN_REQUEST)
        && $examPrintingRequest instanceof ExamPrintingRequest
        && (int) $examPrintingRequest->user_id === (int) $user->id
        && $examPrintingRequest->status === 'draft';
    }

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'data' => ['required', 'array'],
            'data.type' => ['required', 'in:exam-printing-request'],
            'data.attributes' => ['required', 'array'],

            'data.relationships' => ['missing'],
            'data.attributes.userId' => ['missing'],
            'data.attributes.user_id' => ['missing'],
            'data.attributes.facultyId' => ['missing'],

            'data.attributes.examType' => ['required', 'string', 'max:100'],
            'data.attributes.examTitle' => ['required', 'string', 'max:255'],
            'data.attributes.subject' => ['required', 'string', 'max:255'],
            'data.attributes.program' => ['required', 'string', 'max:100'],
            'data.attributes.yearLevel' => ['required', 'string', 'max:100'],
            'data.attributes.section' => ['required', 'string', 'max:100'],
            'data.attributes.examDate' => ['required', 'date_format:Y-m-d', 'after_or_equal:today',
                function ($attribute, $value, $fail) {
                    if ($value && in_array((int) date('N', strtotime((string) $value)), [6, 7], true)) {
                        $fail('The exam date cannot be a Saturday or Sunday.');
                    }
                }],
            'data.attributes.pages' => ['required', 'integer', 'min:1'],
            'data.attributes.copies' => ['required', 'integer', 'min:1'],
            'data.attributes.paperSize' => ['required', 'string', 'max:100'],
            'data.attributes.paperType' => ['required', 'string', 'max:100'],
            'data.attributes.printingMode' => ['required', 'string', 'max:100'],
            'data.attributes.layout' => ['required', 'string', 'max:100'],
            'data.attributes.printingSides' => [
                'required',
                'in:single_sided,double_sided'
            ],
            'data.attributes.remarks' => ['present', 'nullable', 'string', 'max:1000'],
        ];
    }
}
