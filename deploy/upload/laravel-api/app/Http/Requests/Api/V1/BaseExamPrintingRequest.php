<?php

namespace App\Http\Requests\Api\V1;

use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;

class BaseExamPrintingRequest extends FormRequest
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
        $attributeMap = [
            'data.attributes.examType' => 'exam_type',
            'data.attributes.examTitle' => 'exam_title',
            'data.attributes.subject' => 'subject',
            'data.attributes.program' => 'program',
            'data.attributes.yearLevel' => 'year_level',
            'data.attributes.section' => 'section',
            'data.attributes.examDate' => 'exam_date',
            'data.attributes.pages' => 'pages',
            'data.attributes.copies' => 'copies',
            'data.attributes.paperSize' => 'paper_size',
            'data.attributes.paperType' => 'paper_type',
            'data.attributes.printingMode' => 'printing_mode',
            'data.attributes.layout' => 'layout',
            'data.attributes.printingSides' => 'printing_sides',
            'data.attributes.remarks' => 'remarks',
            'data.attributes.additionalInstructions' => 'additional_instructions',
        ];

        $attributesToUpdate = [];

        foreach ($attributeMap as $key => $attribute) {
            if ($this->has($key)) {
                $attributesToUpdate[$attribute] = $this->input($key);
            }
        }

        return array_merge($attributesToUpdate, $otherAttributes);
    }

    /**
     * Rules for the optional PDF uploads and extra attributes shared by create/update.
     */
    protected function documentRules(): array
    {
        $maxKb = (int) \App\Models\SystemSetting::get('max_upload_mb', 20) * 1024;
        $pdf = ['sometimes', 'nullable', 'file', 'mimes:pdf', 'mimetypes:application/pdf', "max:{$maxKb}"];
        $pdfOrWord = ['sometimes', 'nullable', 'file', 'mimes:pdf,docx', 'mimetypes:application/pdf,'
            . 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', "max:{$maxKb}"];

        return [
            'questionnaire' => $pdf,
            'answer_key' => $pdfOrWord,
            'data.attributes.additionalInstructions' => ['sometimes', 'nullable', 'string', 'max:2000'],
            // Merged into the existing per-field rules of Store/Update requests.
            'data.attributes.examType' => ['in:Prelim,Midterm,Semi-final,Final'],
            'data.attributes.printingMode' => ['in:Black and White,Colored'],
        ];
    }

    public function messages(): array
    {
        return [
            'data.attributes.examType.required'
                => 'Exam type is required.',
            'data.attributes.examTitle.required'
                => 'Exam title is required.',
            'data.attributes.subject.required'
                => 'Subject is required.',
            'data.attributes.pages.min'
                => 'Number of pages must be at least 1.',
            'data.attributes.copies.min'
                => 'Number of copies must be at least 1.',
            'questionnaire.mimes' => 'The questionnaire must be a PDF file.',
            'questionnaire.mimetypes' => 'The questionnaire must be a PDF file.',
            'answer_key.mimes' => 'The answer key must be a PDF or Word (.docx) file.',
            'answer_key.mimetypes' => 'The answer key must be a PDF or Word (.docx) file.',
        ];
    }
}
