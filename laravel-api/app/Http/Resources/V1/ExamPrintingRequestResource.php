<?php

namespace App\Http\Resources\V1;

use App\Http\Resources\V1\UserResource;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class ExamPrintingRequestResource extends JsonResource
{
    /**
     * Transform the resource into an array.
     *
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        $isShow = $request->routeIs('exam-printing-requests.show');

        return [
            'type' => 'exam-printing-request',
            'id' => (string) $this->id,

            'attributes' => [
                'requestNumber' => $this->request_number,
                'examType' => $this->exam_type,
                'examTitle' => $this->exam_title,
                'subject' => $this->subject,
                'program' => $this->program,
                'yearLevel' => $this->year_level,
                'section' => $this->section,
                'examDate' => $this->exam_date?->format('Y-m-d'),
                'pages' => $this->pages,
                'copies' => $this->copies,
                'paperSize' => $this->paper_size,
                'paperType' => $this->paper_type,
                'printingMode' => $this->printing_mode,
                'printingSides' => $this->printing_sides,
                'layout' => $this->layout,
                'additionalInstructions' => $this->when($isShow, $this->additional_instructions),
                'estimatedCost' => $this->estimated_cost,
                'costBreakdown' => $this->when($isShow, $this->cost_breakdown),
                'status' => $this->status,
                'remarks' => $this->when(
                    $isShow,
                    $this->remarks
                ),
                'submittedAt' => $this->submitted_at,
                'approvedBy' => $this->approved_by,
                'approvedAt' => $this->approved_at,
                'completedAt' => $this->completed_at,
                'releasedAt' => $this->released_at,
                'archived' => $this->archived_at !== null,
                'archivedAt' => $this->archived_at,
                'createdAt' => $this->created_at,
                'updatedAt' => $this->updated_at,
                'facultyName' => $this->whenLoaded('user', fn () => $this->user?->name),

                'files' => $this->whenLoaded('files', fn () => $this->files->sortByDesc('version')->values()->map(fn ($file) => [
                    'id' => (string) $file->id,
                    'fileType' => $file->file_type,
                    'originalName' => $file->original_name,
                    'mimeType' => $file->mime_type,
                    'size' => (int) $file->size,
                    'version' => (int) $file->version,
                    'createdAt' => $file->created_at,
                ])),

                'statusHistory' => $this->whenLoaded('statusHistories', fn () => $this->statusHistories->sortBy('id')->values()->map(fn ($h) => [
                    'id' => (string) $h->id,
                    'fromStatus' => $h->from_status,
                    'toStatus' => $h->to_status,
                    'changedBy' => $h->changer?->name,
                    'remarks' => $h->remarks,
                    'createdAt' => $h->created_at,
                ])),

                'reviews' => $this->whenLoaded('reviews', fn () => $this->reviews->sortByDesc('id')->values()->map(fn ($r) => [
                    'id' => (string) $r->id,
                    'reviewer' => $r->reviewer?->name,
                    'questionnaireComplete' => $r->questionnaire_complete,
                    'answerKeyComplete' => $r->answer_key_complete,
                    'specificationsVerified' => $r->specifications_verified,
                    'recommendation' => $r->recommendation,
                    'remarks' => $r->remarks,
                    'reviewedAt' => $r->reviewed_at,
                ])),

                'approvals' => $this->whenLoaded('approvals', fn () => $this->approvals->sortByDesc('id')->values()->map(fn ($a) => [
                    'id' => (string) $a->id,
                    'approver' => $a->approver?->name,
                    'decision' => $a->decision,
                    'remarks' => $a->remarks,
                    'decidedAt' => $a->decided_at,
                ])),

                'printingJobId' => $this->whenLoaded('printingJob', fn () => $this->printingJob ? (string) $this->printingJob->id : null),
            ],

            'relationships' => [
                'faculty' => [
                    'data' => [
                        'type' => 'user',
                        'id' => (string) $this->user_id,
                    ],
                    'links' => [
                        'self' => route('faculty.show', [
                            'faculty' => $this->user_id,
                        ]),
                    ],
                ],
            ],

            'includes' => $this->whenLoaded(
                'user',
                fn () => new UserResource($this->user)
            ),

            'links' => [
                'self' => route('exam-printing-requests.show', [
                    'exam_printing_request' => $this->id,
                ]),
            ],
        ];
    }
}
