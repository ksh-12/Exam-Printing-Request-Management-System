<?php

namespace App\Http\Resources\V1;

use App\Models\AnswerKey;
use App\Models\ExamResult;
use App\Models\Examination;
use App\Models\RecognizedAnswer;
use App\Models\Student;
use App\Models\StudentExamPaper;
use Illuminate\Support\Collection;

/**
 * JSON:API-style representations for the Exam Checker endpoints.
 * File paths are never exposed.
 */
class ExamCheckerPresenter
{
    public static function examination(Examination $exam): array
    {
        $keys = $exam->relationLoaded('answerKeys') ? $exam->answerKeys : $exam->answerKeys()->get();
        $checked = $exam->results()->where('review_status', '!=', ExamResult::REVIEW_PENDING)->get(['score', 'total_points', 'percentage']);
        $passing = $exam->passing_score !== null ? (float) $exam->passing_score : null;

        return [
            'type' => 'examination',
            'id' => (string) $exam->id,
            'attributes' => [
                'title' => $exam->title,
                'subject' => $exam->subject,
                'examType' => $exam->exam_type,
                'program' => $exam->program,
                'yearLevel' => $exam->year_level,
                'section' => $exam->section,
                'examDate' => $exam->exam_date?->format('Y-m-d'),
                'questionCount' => $exam->question_count,
                'choices' => $exam->choices,
                'sections' => $exam->sections,
                'defaultPoints' => $exam->default_points,
                'passingScore' => $exam->passing_score,
                'answerFormat' => $exam->answer_format ?? Examination::FORMAT_LETTERS,
                'keyCount' => $keys->count(),
                'classRecordName' => $exam->class_record_name,
                'answerKeyFileName' => $exam->answer_key_file_name,
                'linkedRequestNumber' => $exam->exam_printing_request_id ? $exam->printingRequest?->request_number : null,
                'checkedCount' => $checked->count(),
                'unassignedCount' => $exam->papers()->whereNull('student_id')->count(),
                'meanScore' => $checked->isEmpty() ? null : round((float) $checked->avg('score'), 1),
                'passRate' => $checked->isEmpty() || $passing === null ? null
                    : round($checked->filter(fn ($r) => (float) $r->score >= $passing)->count() / $checked->count() * 100, 1),
                'totalPoints' => number_format((float) $keys->sum('points'), 2, '.', ''),
                'examPrintingRequestId' => $exam->exam_printing_request_id ? (string) $exam->exam_printing_request_id : null,
                'answerKeyConfigured' => $keys->count() === $exam->question_count,
                'studentCount' => (int) ($exam->students_count ?? $exam->students()->count()),
                'paperCount' => (int) ($exam->papers_count ?? $exam->papers()->count()),
                'finalizedCount' => (int) ($exam->finalized_count ?? $exam->results()->where('review_status', ExamResult::REVIEW_FINALIZED)->count()),
                'needsReviewCount' => (int) ($exam->needs_review_count ?? $exam->results()->where('review_status', ExamResult::REVIEW_NEEDS_REVIEW)->count()),
                'createdAt' => $exam->created_at,
            ],
        ];
    }

    public static function student(Student $student, ?StudentExamPaper $paper = null): array
    {
        return [
            'type' => 'student',
            'id' => (string) $student->id,
            'attributes' => [
                'studentNumber' => $student->student_number,
                'name' => $student->name,
                'program' => $student->program,
                'yearLevel' => $student->year_level,
                'section' => $student->section,
                'paperId' => $paper ? (string) $paper->id : null,
                'paperStatus' => $paper?->status,
            ],
        ];
    }

    public static function result(?ExamResult $result): ?array
    {
        if (!$result) {
            return null;
        }

        return [
            'correctCount' => $result->correct_count,
            'incorrectCount' => $result->incorrect_count,
            'unansweredCount' => $result->unanswered_count,
            'score' => $result->score,
            'totalPoints' => $result->total_points,
            'percentage' => $result->percentage,
            'reviewStatus' => $result->review_status,
            'checkedAt' => $result->checked_at,
            'finalizedAt' => $result->finalized_at,
        ];
    }

    /**
     * @param Collection<int, AnswerKey> $keys keyed by question_number
     * @param array<int, string> $types question_number => section type
     */
    public static function answer(RecognizedAnswer $answer, Collection $keys, array $types = []): array
    {
        $key = $keys->get($answer->question_number);
        $points = $key ? (float) $key->points : 0;
        $type = $types[$answer->question_number] ?? null;
        $auto = 0.0;
        if ($key !== null && $answer->selected_answer !== null) {
            $auto = in_array($type, Examination::TEXT_SECTION_TYPES, true)
                ? $key->earnedPoints($answer->selected_answer, (string) $type)
                : ($answer->selected_answer === $key->correct_answer ? $points : 0.0);
        }
        $matches = $points > 0 && $auto >= $points;
        $earned = match ($answer->override_mark) {
            'correct' => $points,
            'partial' => min($points, (float) $answer->awarded_points),
            'incorrect', 'invalid', 'unanswered' => 0.0,
            default => $auto,
        };

        return [
            'id' => (string) $answer->id,
            'questionNumber' => $answer->question_number,
            'detectedAnswer' => $answer->detected_answer,
            'selectedAnswer' => $answer->selected_answer,
            'correctAnswer' => $key?->correct_answer,
            'points' => $points,
            'earnedPoints' => round($earned, 2),
            'isCorrect' => $answer->override_mark ? $answer->override_mark === 'correct' : $matches,
            'overrideMark' => $answer->override_mark,
            'status' => $answer->status,
            'confidence' => $answer->confidence,
            'fillRatios' => $answer->fill_ratios,
            'isCorrected' => $answer->is_corrected,
        ];
    }

    public static function paper(StudentExamPaper $paper, bool $detailed = false): array
    {
        $paper->loadMissing('student', 'result');
        $attributes = [
            'examinationId' => (string) $paper->examination_id,
            'studentId' => $paper->student_id ? (string) $paper->student_id : null,
            'studentNumber' => $paper->student?->student_number,
            'studentName' => $paper->student?->name,
            'detectedStudentNumber' => $paper->detected_student_number,
            'matchedBy' => $paper->omr_details['matchedBy'] ?? ($paper->student_id ? 'manual' : null),
            'warnings' => $paper->omr_details['warnings'] ?? [],
            'flaggedCount' => $paper->recognizedAnswers()->whereIn('status', RecognizedAnswer::FLAGGED_STATUSES)->where('is_corrected', false)->count(),
            'originalName' => $paper->original_name,
            'mimeType' => $paper->mime_type,
            'status' => $paper->status,
            'processingMessage' => $paper->processing_message,
            'qualityScore' => $paper->quality_score,
            'processedAt' => $paper->processed_at,
            'pageCount' => count($paper->page_images ?? []),
            'sheetPages' => $paper->omr_details['sheetPages'] ?? [],
            'result' => self::result($paper->result),
            'createdAt' => $paper->created_at,
        ];

        if ($detailed) {
            $paper->loadMissing('examination.answerKeys', 'recognizedAnswers', 'result.histories.user');
            $keys = $paper->examination->answerKeys->keyBy('question_number');
            $attributes['examinationTitle'] = $paper->examination->title;
            $attributes['examination'] = [
                'subject' => $paper->examination->subject,
                'examType' => $paper->examination->exam_type,
                'program' => $paper->examination->program,
                'yearLevel' => $paper->examination->year_level,
                'section' => $paper->examination->section,
                'questionCount' => $paper->examination->question_count,
                'choices' => $paper->examination->choices,
                'answerFormat' => $paper->examination->answer_format,
                'passingScore' => $paper->examination->passing_score,
            ];
            // Position of this paper in the class (for "Paper 36 of 42").
            $ids = $paper->examination->papers()->orderBy('id')->pluck('id');
            $attributes['position'] = $ids->search($paper->id) + 1;
            $attributes['paperTotal'] = $ids->count();
            $attributes['previousPaperId'] = ($prev = $ids->get($ids->search($paper->id) - 1)) ? (string) $prev : null;
            $attributes['nextPaperId'] = ($next = $ids->get($ids->search($paper->id) + 1)) ? (string) $next : null;
            $types = $paper->examination->questionSectionTypes();
            $attributes['recognizedAnswers'] = $paper->recognizedAnswers->map(fn ($a) => self::answer($a, $keys, $types))->values();
            $attributes['history'] = ($paper->result?->histories ?? collect())->map(fn ($h) => [
                'id' => (string) $h->id,
                'changedBy' => $h->user?->name,
                'action' => $h->action,
                'oldScore' => $h->old_score,
                'newScore' => $h->new_score,
                'reason' => $h->reason,
                'createdAt' => $h->created_at,
            ])->values();
        }

        return ['type' => 'student-exam-paper', 'id' => (string) $paper->id, 'attributes' => $attributes];
    }
}
