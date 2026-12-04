<?php

namespace App\Http\Requests\Api\V1;

use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use App\Models\ExamPrintingRequest;

class UpdateExamPrintingRequest extends BaseExamPrintingRequest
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
        return array_merge_recursive([
            'data' => ['required', 'array'],
            'data.type' => [
                'sometimes', 'required', 'in:exam-printing-request'
            ],
            // Attributes may be omitted when only files are being replaced.
            'data.attributes' => ['required_without_all:questionnaire,answer_key', 'array'],

            // Step 21: Prevent changing the Faculty owner.
            'data.relationships' => ['missing'],
            'data.attributes.userId' => ['missing'],
            'data.attributes.user_id' => ['missing'],
            'data.attributes.facultyId' => ['missing'],
            
            'data.attributes.examType' =>
                ['sometimes', 'required', 'string', 'max:100'],

            'data.attributes.examTitle' =>
                ['sometimes', 'required', 'string', 'max:255'],

            'data.attributes.subject' =>
                ['sometimes', 'required', 'string', 'max:255'],

            'data.attributes.program' =>
                ['sometimes', 'required', 'string', 'max:100'],

            'data.attributes.yearLevel' =>
                ['sometimes', 'required', 'string', 'max:100'],

            'data.attributes.section' =>
                ['sometimes', 'required', 'string', 'max:100'],

            'data.attributes.examDate' =>
                ['sometimes', 'required', 'date_format:Y-m-d', 'after_or_equal:today',
                    function ($attribute, $value, $fail) {
                        if ($value && in_array((int) date('N', strtotime((string) $value)), [6, 7], true)) {
                            $fail('The exam date cannot be a Saturday or Sunday.');
                        }
                    }],

            'data.attributes.pages' =>
                ['sometimes', 'required', 'integer', 'min:1'],

            'data.attributes.copies' =>
                ['sometimes', 'required', 'integer', 'min:1'],

            'data.attributes.paperSize' =>
                ['sometimes', 'required', 'string', 'max:100'],

            'data.attributes.paperType' =>
                ['sometimes', 'required', 'string', 'max:100'],

            'data.attributes.printingMode' =>
                ['sometimes', 'required', 'string', 'max:100'],

            'data.attributes.layout' =>
                ['sometimes', 'required', 'string', 'max:100'],

            'data.attributes.printingSides' => [
                'sometimes',
                'required',
                'in:single_sided,double_sided'
            ],

            'data.attributes.remarks' =>
                ['sometimes', 'nullable', 'string', 'max:1000'],
        ], $this->documentRules());
    }

    /**
     * Descriptions and examples for Scribe PATCH documentation.
     */
    public function bodyParameters(): array
    {
        return [
            'data.type' => [
                'description' => 'The resource type, if provided.',
                'example' => 'exam-printing-request',
            ],
            'data.attributes.examType' => [
                'description' => 'Updated examination type.',
                'example' => 'Final',
            ],
            'data.attributes.examTitle' => [
                'description' => 'Updated examination title.',
                'example' => 'Networking 2 Final Examination',
            ],
            'data.attributes.subject' => [
                'description' => 'Updated subject.',
                'example' => 'Networking 2',
            ],
            'data.attributes.program' => [
                'description' => 'Updated academic program.',
                'example' => 'BSIT',
            ],
            'data.attributes.yearLevel' => [
                'description' => 'Updated year level.',
                'example' => '3rd Year',
            ],
            'data.attributes.section' => [
                'description' => 'Updated class section.',
                'example' => 'F3',
            ],
            'data.attributes.examDate' => [
                'description' => 'Updated examination date (YYYY-MM-DD).',
                'example' => '2026-12-15',
            ],
            'data.attributes.pages' => [
                'description' => 'Updated number of pages.',
                'example' => 8,
            ],
            'data.attributes.copies' => [
                'description' => 'Updated number of copies.',
                'example' => 50,
            ],
            'data.attributes.paperSize' => [
                'description' => 'Updated paper size.',
                'example' => 'A4',
            ],
            'data.attributes.paperType' => [
                'description' => 'Updated paper specification.',
                'example' => 'Bond Paper 80gsm',
            ],
            'data.attributes.printingMode' => [
                'description' => 'Updated printing mode.',
                'example' => 'Black and White',
            ],
            'data.attributes.printingSides' => [
                'description' => 'Updated printing sides.',
                'example' => 'double_sided',
            ],
            'data.attributes.layout' => [
                'description' => 'Updated page orientation.',
                'example' => 'Portrait',
            ],
            'data.attributes.remarks' => [
                'description' => 'Optional updated instructions.',
                'example' => 'Print 50 copies.',
            ],
        ];
    }
}
