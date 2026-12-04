<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Resources\V1\ExamCheckerPresenter;
use App\Jobs\ProcessStudentPaper;
use App\Models\ExamResult;
use App\Models\Examination;
use App\Models\RecognizedAnswer;
use App\Models\StudentExamPaper;
use App\Models\SystemSetting;
use App\Services\AuditLogger;
use App\Services\ExamScoring;
use App\Services\OmrClient;
use App\Services\PaperRecognizer;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * @group Exam Checker - Student Papers
 *
 * Upload scanned answer sheets, run OMR, review recognized answers,
 * correct uncertain results, and finalize verified scores.
 */
class StudentExamPaperController extends APIController
{
    /** One student's paper may span at most this many pages/files. */
    private const MAX_PAGES = 5;

    public function __construct(private readonly ExamScoring $scoring)
    {
    }

    private function authorizePaper(StudentExamPaper $paper): void
    {
        abort_unless($this->isAble('manage', $paper->examination), 403, 'You can only access papers of your own examinations.');
    }

    private function ensureEditable(StudentExamPaper $paper): void
    {
        if ($paper->status === StudentExamPaper::STATUS_FINALIZED) {
            abort(409, 'This score is finalized and can no longer be changed.');
        }
    }

    public function index(Request $request, Examination $examination): JsonResponse
    {
        abort_unless($this->isAble('manage', $examination), 403, 'You can only access your own examinations.');

        $query = $examination->papers()->with('student', 'result')->latest('updated_at');
        if ($request->filled('status')) {
            $query->whereIn('status', array_filter(explode(',', (string) $request->query('status'))));
        }
        if ($request->query('assigned') === '0') {
            $query->whereNull('student_id');
        }
        $page = $query->paginate(min(100, max(1, (int) $request->query('per_page', 25))))->withQueryString();

        return response()->json([
            'data' => $page->getCollection()->map(fn ($p) => ExamCheckerPresenter::paper($p))->values(),
            'meta' => $this->meta($page),
        ]);
    }

    /**
     * Upload Answer Sheet
     *
     * Accepts JPG, PNG, or a scanned PDF (first page). The student is optional:
     * unassigned papers are matched by the student QR code on personalized
     * sheets, by a student ID in the file name, or manually afterwards.
     * Recognition runs right after the response; poll the paper status.
     */
    public function store(Request $request, Examination $examination): JsonResponse
    {
        abort_unless($this->isAble('manage', $examination), 403, 'You can only upload papers to your own examinations.');

        $maxKb = (int) SystemSetting::get('max_upload_mb', 20) * 1024;
        $rules = ['file', 'mimes:jpg,jpeg,png,pdf', 'mimetypes:image/jpeg,image/png,application/pdf', "max:{$maxKb}"];
        $data = $request->validate([
            'student_id' => ['nullable', 'integer'],
            'file' => ['required_without:files', ...$rules],
            // Multi-page papers: several page files (camera captures) in one upload.
            'files' => ['required_without:file', 'array', 'max:' . self::MAX_PAGES],
            'files.*' => $rules,
            // Per-file crop quads drawn in the capture UI: [[x,y] x4] or null.
            'corners' => ['nullable', 'string', 'max:2000'],
        ], ['file.mimes' => 'Upload a JPG, PNG, or PDF answer sheet.', 'file.mimetypes' => 'Upload a JPG, PNG, or PDF answer sheet.']);

        abort_unless($examination->hasCompleteAnswerKey(), 409, 'Set the complete official answer key before uploading answer sheets.');

        $uploads = collect($request->allFiles())->flatten()->filter()->values();
        $matchedBy = null;
        if (!empty($data['student_id'])) {
            abort_unless($examination->students()->whereKey($data['student_id'])->exists(), 422, 'The selected student is not in this class list.');
            $matchedBy = 'manual';
        } else {
            foreach ($uploads as $upload) {
                if ($student = PaperRecognizer::matchFromFilename($examination, $upload->getClientOriginalName())) {
                    $data['student_id'] = $student->id;
                    $matchedBy = 'filename';
                    break;
                }
            }

            // Digital sheets print the student ID on the first page — read it
            // now so a redundant upload is rejected up front instead of
            // becoming an orphan paper.
            if (empty($data['student_id'])) {
                foreach ($uploads as $upload) {
                    if ($upload->getMimeType() !== 'application/pdf' || !($student = $this->studentFromSheetText($examination, $upload))) {
                        continue;
                    }
                    $existing = StudentExamPaper::where('examination_id', $examination->id)->where('student_id', $student->id)->with('result')->first();
                    if ($existing) {
                        $score = $existing->result ? " (score " . (int) $existing->result->score . "/" . (int) $existing->result->total_points . ")" : '';
                        abort(422, "{$student->name} ({$student->student_number}) already has a checked paper{$score}. Delete it first to re-scan.");
                    }
                    $data['student_id'] = $student->id;
                    $matchedBy = 'text';
                    break;
                }
            }
        }

        $paper = DB::transaction(function () use ($examination, $data, $uploads, $request, $matchedBy) {
            $paper = empty($data['student_id']) ? null
                : StudentExamPaper::where('examination_id', $examination->id)->where('student_id', $data['student_id'])->lockForUpdate()->first();
            if ($paper?->status === StudentExamPaper::STATUS_FINALIZED) {
                abort(409, "This student's score is already finalized.");
            }

            $sourceFiles = [];
            $size = 0;
            $cornerList = json_decode((string) ($data['corners'] ?? ''), true) ?: [];
            foreach ($uploads as $index => $upload) {
                $extension = strtolower($upload->getClientOriginalExtension() ?: $upload->extension());
                $sourceFiles[] = [
                    'path' => $upload->storeAs("exam-papers/{$examination->id}", Str::uuid() . ".{$extension}", 'local'),
                    'name' => mb_substr($upload->getClientOriginalName(), 0, 255),
                    'mime' => $upload->getMimeType(),
                    'corners' => $cornerList[$index] ?? null,
                ];
                $size += (int) $upload->getSize();
            }
            $first = $sourceFiles[0];
            $attributes = [
                'uploaded_by' => $request->user('api')->id,
                'original_name' => count($sourceFiles) > 1 ? "{$first['name']} +" . (count($sourceFiles) - 1) . ' page(s)' : $first['name'],
                'path' => $first['path'],
                'disk' => 'local',
                'mime_type' => $first['mime'],
                'size' => $size,
                'source_files' => $sourceFiles,
                'status' => StudentExamPaper::STATUS_UPLOADED,
                'processing_message' => 'Waiting for recognition...',
                'processed_at' => null,
                'omr_details' => ['matchedBy' => $matchedBy],
            ];

            if ($paper) {
                self::deleteFiles($paper);
                $paper->update($attributes + ['processed_image_path' => null, 'page_images' => null, 'quality_score' => null]);
                if ($paper->result) {
                    $this->scoring->history($paper->result, $request->user('api'), 'rescanned', (float) $paper->result->score, null, 'New answer sheet uploaded');
                }
            } else {
                $paper = StudentExamPaper::create($attributes + ['examination_id' => $examination->id, 'student_id' => $data['student_id'] ?? null]);
            }

            AuditLogger::log('exam_result.paper_uploaded', $paper, 'Uploaded answer sheet ' . (empty($data['student_id']) ? '(unassigned)' : "for student #{$data['student_id']}") . " in {$examination->title}");

            return $paper;
        });

        ProcessStudentPaper::dispatchAfterResponse($paper->id);

        return response()->json(['data' => ExamCheckerPresenter::paper($paper->refresh())], 201);
    }

    /**
     * Enrolled student whose printed ID appears inside a digital answer-sheet
     * PDF. Returns null for scanned images or when the OMR service is down —
     * recognition retries the detection later.
     */
    private function studentFromSheetText(Examination $examination, \Illuminate\Http\UploadedFile $upload): ?\App\Models\Student
    {
        try {
            $text = app(OmrClient::class)->extractText(
                (string) file_get_contents($upload->getRealPath()),
                $upload->getClientOriginalName()
            );
        } catch (\Throwable) {
            return null;
        }
        if (!preg_match('/Student\s*ID\s*:?\s*([A-Za-z0-9][A-Za-z0-9\-]{3,49})/i', $text, $m)
            && !preg_match('/\b([A-Z]{2,6}\d{3,}-\d{3,})\b/', $text, $m)) {
            return null;
        }

        return PaperRecognizer::enrolledStudent($examination, $m[1]);
    }

    public function show(StudentExamPaper $paper): JsonResponse
    {
        $this->authorizePaper($paper);

        return response()->json(['data' => ExamCheckerPresenter::paper($paper, detailed: true)]);
    }

    /**
     * `?page=N` serves uploaded page N; the annotated sheet takes the place of
     * its own page (sheetPages[0]) so the viewer only shows the file's pages.
     * Page 0 means the annotated image and falls back to the first preview.
     */
    public function image(Request $request, StudentExamPaper $paper)
    {
        $this->authorizePaper($paper);
        $disk = Storage::disk($paper->disk);
        $page = max(0, (int) $request->query('page', 0));
        $pages = $paper->page_images ?? [];
        $sheetPage = (int) ($paper->omr_details['sheetPages'][0] ?? 0);

        if (($page === 0 || ($sheetPage > 0 && $page === $sheetPage)) && $paper->processed_image_path && $disk->exists($paper->processed_image_path)) {
            return $disk->response($paper->processed_image_path, null, ['Content-Type' => 'image/jpeg', 'Cache-Control' => 'private, no-store']);
        }
        if ($page >= 1 && isset($pages[$page - 1]) && $disk->exists($pages[$page - 1])) {
            return $disk->response($pages[$page - 1], null, ['Content-Type' => 'image/jpeg', 'Cache-Control' => 'private, no-store']);
        }
        if ($page === 0) {
            if (!empty($pages) && $disk->exists($pages[0])) {
                return $disk->response($pages[0], null, ['Content-Type' => 'image/jpeg', 'Cache-Control' => 'private, no-store']);
            }
            if (str_starts_with((string) $paper->mime_type, 'image/') && $disk->exists($paper->path)) {
                return $disk->response($paper->path, null, ['Content-Type' => $paper->mime_type, 'Cache-Control' => 'private, no-store']);
            }
        }

        abort(404, 'No preview image is available yet.');
    }

    public function reprocess(StudentExamPaper $paper): JsonResponse
    {
        $this->authorizePaper($paper);
        $this->ensureEditable($paper);

        $paper->update(['status' => StudentExamPaper::STATUS_UPLOADED, 'processing_message' => 'Waiting for recognition...']);
        ProcessStudentPaper::dispatchAfterResponse($paper->id);
        AuditLogger::log('exam_result.reprocessed', $paper, 'Recognition re-run requested');

        return $this->ok('Recognition queued.');
    }

    /**
     * Assign Student
     *
     * Link an uploaded paper to a roster student when the detector could not
     * read the student ID, or reassign it to a different student.
     */
    public function update(Request $request, StudentExamPaper $paper): JsonResponse
    {
        $this->authorizePaper($paper);
        $this->ensureEditable($paper);
        $exam = $paper->examination;

        $data = $request->validate(['student_id' => ['required', 'integer']]);
        abort_unless($exam->students()->whereKey($data['student_id'])->exists(), 422, 'The selected student is not in this class list.');

        $conflict = $exam->papers()->where('student_id', $data['student_id'])->whereKeyNot($paper->id)->exists();
        abort_if($conflict, 409, 'That student already has a paper for this examination.');

        DB::transaction(function () use ($paper, $data, $request) {
            $previous = $paper->student_id;
            $paper->update(['student_id' => $data['student_id']]);
            AuditLogger::log('exam_result.paper_assigned', $paper, "Assigned paper #{$paper->id} to student #{$data['student_id']}" . ($previous ? " (was #{$previous})" : ''));

            // Recognized but unassigned papers are not scored yet — score now.
            if ($paper->recognizedAnswers()->exists()) {
                $this->scoring->score($paper->refresh(), $request->user('api'), 'assigned');
            }
        });

        return response()->json(['data' => ExamCheckerPresenter::paper($paper->refresh()->load('student', 'result'))]);
    }

    /**
     * Correct Recognized Answers
     *
     * Manual verification/correction; a reason is required and recorded.
     */
    public function correct(Request $request, StudentExamPaper $paper): JsonResponse
    {
        $this->authorizePaper($paper);
        $this->ensureEditable($paper);
        $exam = $paper->examination;

        $data = $request->validate([
            'answers' => ['required', 'array', 'min:1'],
            'answers.*.questionNumber' => ['required', 'integer', 'between:1,' . $exam->question_count, 'distinct'],
            'answers.*.selectedAnswer' => ['present', 'nullable', Rule::in($exam->choices)],
            'reason' => ['required', 'string', 'max:1000'],
        ]);

        $user = $request->user('api');
        DB::transaction(function () use ($paper, $data, $user) {
            $changes = [];
            foreach ($data['answers'] as $item) {
                $answer = $paper->recognizedAnswers()->where('question_number', $item['questionNumber'])->first();
                if (!$answer) {
                    $answer = $paper->recognizedAnswers()->create(['question_number' => $item['questionNumber'], 'status' => RecognizedAnswer::STATUS_UNCERTAIN]);
                }
                $changes[$item['questionNumber']] = ['from' => $answer->selected_answer, 'to' => $item['selectedAnswer']];
                $answer->update([
                    'selected_answer' => $item['selectedAnswer'],
                    'is_corrected' => true,
                    'corrected_by' => $user->id,
                    'corrected_at' => now(),
                ]);
            }

            $before = $paper->result ? (float) $paper->result->score : null;
            $result = $this->scoring->score($paper, $user, 'corrected', $data['reason']);
            $result->histories()->latest('id')->first()?->update(['details' => $changes]);
            AuditLogger::log('exam_result.corrected', $paper, 'Corrected ' . count($changes) . ' answer(s): ' . $data['reason'], ['score' => $before], ['score' => (float) $result->score, 'answers' => $changes], $user);
        });

        $paper->refresh()->load('recognizedAnswers', 'examination.answerKeys');
        $keys = $paper->examination->answerKeys->keyBy('question_number');

        return $this->ok('Corrections saved.', $paper->recognizedAnswers->map(fn ($a) => ExamCheckerPresenter::answer($a, $keys))->values());
    }

    public function saveDraft(Request $request, StudentExamPaper $paper): JsonResponse
    {
        $this->authorizePaper($paper);
        $this->ensureEditable($paper);
        abort_unless($paper->result !== null, 409, 'There is no score to save yet. Wait for recognition to finish.');

        DB::transaction(function () use ($paper, $request) {
            $result = $paper->result;
            if ($result->review_status !== ExamResult::REVIEW_NEEDS_REVIEW) {
                $result->update(['review_status' => ExamResult::REVIEW_DRAFT]);
                $paper->update(['status' => StudentExamPaper::STATUS_DRAFT]);
            }
            $this->scoring->history($result, $request->user('api'), 'saved_draft', (float) $result->score, (float) $result->score);
        });

        return $this->ok('Result saved as draft.');
    }

    /**
     * Finalize Score
     *
     * Requires a complete answer key and verification of every uncertain or
     * multiple-mark item. Finalized scores are locked.
     */
    public function finalize(Request $request, StudentExamPaper $paper): JsonResponse
    {
        $this->authorizePaper($paper);
        $this->ensureEditable($paper);
        $exam = $paper->examination;

        abort_unless($exam->hasCompleteAnswerKey(), 409, 'Configure the complete answer key before finalizing scores.');
        abort_unless($paper->result !== null, 409, 'There is no score to finalize yet.');

        $unverified = $paper->recognizedAnswers()->whereIn('status', RecognizedAnswer::FLAGGED_STATUSES)->where('is_corrected', false)->count();
        if ($unverified > 0) {
            abort(409, "Verify the {$unverified} uncertain or multiple-mark item(s) before finalizing.");
        }

        $data = $request->validate(['reason' => ['nullable', 'string', 'max:1000']]);
        $user = $request->user('api');

        DB::transaction(function () use ($paper, $user, $data) {
            $result = $this->scoring->score($paper, $user, 'recalculated');
            $result->update(['review_status' => ExamResult::REVIEW_FINALIZED, 'finalized_at' => now(), 'finalized_by' => $user->id]);
            $paper->update(['status' => StudentExamPaper::STATUS_FINALIZED]);
            $this->scoring->history($result, $user, 'finalized', (float) $result->score, (float) $result->score, $data['reason'] ?? null);
            AuditLogger::log('exam_result.finalized', $result, "Finalized score {$result->score}/{$result->total_points}", [], ['score' => (float) $result->score], $user);
        });

        return $this->ok('Score finalized.');
    }

    public function destroy(StudentExamPaper $paper): JsonResponse
    {
        $this->authorizePaper($paper);
        $this->ensureEditable($paper);

        AuditLogger::log('exam_result.paper_deleted', $paper, "Deleted paper of student #{$paper->student_id}");
        self::deleteFiles($paper);
        $paper->delete();

        return $this->ok('Paper deleted.');
    }

    public static function deleteFiles(StudentExamPaper $paper): void
    {
        $paths = collect($paper->source_files ?? [])->pluck('path');
        Storage::disk($paper->disk)->delete(
            $paths->merge([$paper->path, $paper->processed_image_path])->merge($paper->page_images ?? [])->filter()->unique()->all()
        );
    }
}
