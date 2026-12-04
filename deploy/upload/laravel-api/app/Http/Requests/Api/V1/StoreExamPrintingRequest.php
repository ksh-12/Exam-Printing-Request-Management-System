<?php

namespace App\Http\Requests\Api\V1;

use Illuminate\Contracts\Validation\ValidationRule;
use App\Permissions\V1\Abilities;

class StoreExamPrintingRequest extends BaseExamPrintingRequest
{
    /**
     * Determine if the user is authorized to make this request.
     */
    public function authorize(): bool
    {
        $user = $this->user('api');

        return $user !== null
            && $user->role === 'faculty'
            && $user->tokenCan(Abilities::CREATE_OWN_REQUEST);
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
                'required',
                'in:exam-printing-request',
            ],
            'data.attributes' => ['required', 'array'],
    
            'data.relationships' => ['missing'],
            'data.attributes.userId' => ['missing'],
            'data.attributes.user_id' => ['missing'],
            'data.attributes.facultyId' => ['missing'],

            'data.attributes.examType' => [
                'required', 'string', 'max:100'
            ],
            'data.attributes.examTitle' => [
                'required', 'string', 'max:255'
            ],
            'data.attributes.subject' => [
                'required', 'string', 'max:255'
            ],
            'data.attributes.program' => [
                'required', 'string', 'max:100'
            ],
            'data.attributes.yearLevel' => [
                'required', 'string', 'max:100'
            ],
            'data.attributes.section' => [
                'required', 'string', 'max:100'
            ],
            'data.attributes.examDate' => [
                'required', 'date_format:Y-m-d', 'after_or_equal:today',
                function ($attribute, $value, $fail) {
                    if ($value && in_array((int) date('N', strtotime((string) $value)), [6, 7], true)) {
                        $fail('The exam date cannot be a Saturday or Sunday.');
                    }
                },
            ],
            'data.attributes.pages' => [
                'required', 'integer', 'min:1'
            ],
            'data.attributes.copies' => [
                'required', 'integer', 'min:1'
            ],
            'data.attributes.paperSize' => [
                'required', 'string', 'max:100'
            ],
            'data.attributes.paperType' => [
                'required', 'string', 'max:100'
            ],
            'data.attributes.printingMode' => [
                'required', 'string', 'max:100'
            ],
            'data.attributes.layout' => [
                'required', 'string', 'max:100'
            ],
            'data.attributes.printingSides' => [
                'required',
                'in:single_sided,double_sided'
            ],
            'data.attributes.remarks' => [
                'nullable', 'string', 'max:1000'
            ],
        ], $this->documentRules());
    }

    /**
     * Descriptions and examples for Scribe API documentation.
     */
    public function bodyParameters(): array
    {
        return [
            'data.type' => [
                'description' => 'The resource type.',
                'example' => 'exam-printing-request',
            ],
            'data.attributes.examType' => [
                'description' => 'Type of examination.',
                'example' => 'Final',
            ],
            'data.attributes.examTitle' => [
                'description' => 'Title of the examination.',
                'example' => 'Platform Technology Final Examination',
            ],
            'data.attributes.subject' => [
                'description' => 'Subject name.',
                'example' => 'Platform Technology',
            ],
            'data.attributes.program' => [
                'description' => 'Academic program.',
                'example' => 'BSIT',
            ],
            'data.attributes.yearLevel' => [
                'description' => 'Year level of the students.',
                'example' => '3rd Year',
            ],
            'data.attributes.section' => [
                'description' => 'Class section.',
                'example' => 'F3',
            ],
            'data.attributes.examDate' => [
                'description' => 'Scheduled examination date (YYYY-MM-DD).',
                'example' => '2026-11-30',
            ],
            'data.attributes.pages' => [
                'description' => 'Number of pages per examination copy.',
                'example' => 6,
            ],
            'data.attributes.copies' => [
                'description' => 'Number of copies to print.',
                'example' => 35,
            ],
            'data.attributes.paperSize' => [
                'description' => 'Paper size.',
                'example' => 'A4',
            ],
            'data.attributes.paperType' => [
                'description' => 'Paper specification.',
                'example' => 'Bond Paper 80gsm',
            ],
            'data.attributes.printingMode' => [
                'description' => 'Color or black-and-white printing.',
                'example' => 'Black and White',
            ],
            'data.attributes.printingSides' => [
                'description' => 'Single-sided or double-sided printing.',
                'example' => 'single_sided',
            ],
            'data.attributes.layout' => [
                'description' => 'Page orientation.',
                'example' => 'Portrait',
            ],
            'data.attributes.remarks' => [
                'description' => 'Optional printing instructions.',
                'example' => 'Please print before the exam date.',
            ],
        ];
    }
}
