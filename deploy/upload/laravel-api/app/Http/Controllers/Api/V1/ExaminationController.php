<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Resources\V1\ExamCheckerPresenter;
use App\Jobs\ProcessStudentPaper;
use App\Models\ExamPrintingRequest;
use App\Models\ExamResult;
use App\Models\Examination;
use App\Models\PrintFile;
use App\Models\StudentExamPaper;
use App\Services\AnswerKeyParser;
use App\Services\AnswerKeyText;
use App\Services\AuditLogger;
use App\Services\ExamScoring;
use App\Services\OmrClient;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * @group Exam Checker - Examinations
 *
 * Examination setup, official answer keys, answer sheet template,
 * class results and CSV export. Owner faculty only.
 */
class ExaminationController extends APIController
{
    private function authorizeOwner(Examination $examination): void
    {
        abort_unless($this->isAble('manage', $examination), 403, 'You can only access your own examinations.');
    }

    private function withCounts(Builder $query): Builder
    {
        return $query->with('answerKeys')->withCount([
            'students',
            'papers',
            'results as finalized_count' => fn (Builder $q) => $q->where('review_status', ExamResult::REVIEW_FINALIZED),
            'results as needs_review_count' => fn (Builder $q) => $q->where('review_status', ExamResult::REVIEW_NEEDS_REVIEW),
        ]);
    }

    public function index(Request $request): JsonResponse
    {
        abort_unless($this->isAble('create', Examination::class), 403, 'Only faculty members can use the Exam Checker.');

        $query = $this->withCounts(Examination::where('user_id', $request->user('api')->id))->latest();

        if ($request->filled('search')) {
            $term = '%' . $request->query('search') . '%';
            $query->where(fn (Builder $q) => $q->where('title', 'like', $term)->orWhere('subject', 'like', $term)->orWhere('section', 'like', $term));
        }

        $page = $query->paginate(15)->withQueryString();

        return response()->json([
            'data' => $page->getCollection()->map(fn ($e) => ExamCheckerPresenter::examination($e))->values(),
            'meta' => $this->meta($page),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        abort_unless($this->isAble('create', Examination::class), 403, 'Only faculty members can create examinations.');

        $exam = Examination::create($this->validated($request) + ['user_id' => $request->user('api')->id]);
        AuditLogger::log('examination.created', $exam, "Created examination {$exam->title}");

        return response()->json(['data' => ExamCheckerPresenter::examination($exam->refresh())], 201);
    }

    public function show(Examination $examination): JsonResponse
    {
        $this->authorizeOwner($examination);
        $exam = $this->withCounts(Examination::whereKey($examination->id))->firstOrFail();

        return response()->json(['data' => ExamCheckerPresenter::examination($exam)]);
    }

    public function update(Request $request, Examination $examination): JsonResponse
    {
        $this->authorizeOwner($examination);
        $attributes = $this->validated($request, $examination);

        $structureChanged = (isset($attributes['question_count']) && (int) $attributes['question_count'] !== $examination->question_count)
            || (isset($attributes['choices']) && $attributes['choices'] !== $examination->choices);

        if ($structureChanged && $examination->results()->where('review_status', ExamResult::REVIEW_FINALIZED)->exists()) {
            abort(409, 'The question count and choices cannot be changed after scores have been finalized.');
        }

        DB::transaction(function () use ($examination, $attributes, $structureChanged) {
            $examination->update($attributes);
            [$old, $new] = AuditLogger::changes($examination);
            if ($new) {
                AuditLogger::log('examination.updated', $examination, "Updated examination {$examination->title}", $old, $new);
            }

            if ($structureChanged) {
                $examination->answerKeys()->where('question_number', '>', $examination->question_count)->delete();
                $examination->answerKeys()->get()->each(function ($key) use ($examination) {
                    if (!$examination->isTextQuestion((int) $key->question_number)
                        && !in_array($key->correct_answer, $examination->allowedChoicesFor((int) $key->question_number), true)) {
                        $key->delete();
                    }
                });
            }
        });

        if ($structureChanged) {
            $ids = $examination->papers()->where('status', '!=', StudentExamPaper::STATUS_FINALIZED)->pluck('id');
            StudentExamPaper::whereIn('id', $ids)->update(['status' => StudentExamPaper::STATUS_UPLOADED, 'processing_message' => 'Waiting for recognition...']);
            $ids->each(fn ($id) => ProcessStudentPaper::dispatchAfterResponse($id));
        }

        return $this->show($examination);
    }

    public function destroy(Examination $examination): JsonResponse
    {
        $this->authorizeOwner($examination);

        if ($examination->results()->where('review_status', ExamResult::REVIEW_FINALIZED)->exists()) {
            abort(409, 'Examinations with finalized results cannot be deleted.');
        }

        AuditLogger::log('examination.deleted', $examination, "Deleted examination {$examination->title}", $examination->only(['title', 'subject', 'section']));
        $examination->papers()->each(fn (StudentExamPaper $paper) => StudentExamPaperController::deleteFiles($paper));
        $examination->delete();

        return $this->ok('Examination deleted.');
    }

    public function answerKey(Examination $examination): JsonResponse
    {
        $this->authorizeOwner($examination);

        return $this->ok('Answer key', [
            'items' => $examination->answerKeys()->get()->map(fn ($k) => [
                'questionNumber' => $k->question_number,
                'correctAnswer' => $k->correct_answer,
                'points' => (float) $k->points,
            ])->values(),
        ]);
    }

    public function saveAnswerKey(Request $request, Examination $examination, ExamScoring $scoring): JsonResponse
    {
        $this->authorizeOwner($examination);

        $draft = $request->boolean('draft');
        $items = $request->validate([
            'items' => $draft ? ['present', 'array', "max:{$examination->question_count}"] : ['required', 'array', "size:{$examination->question_count}"],
            'items.*.questionNumber' => ['required', 'integer', 'between:1,' . $examination->question_count, 'distinct'],
            'items.*.correctAnswer' => ['required', 'string', 'max:255'],
            'items.*.points' => ['required', 'numeric', 'gt:0', 'max:100'],
        ], [
            'items.size' => "Provide an answer for all {$examination->question_count} questions.",
        ])['items'];

        // True/False sheets are bubbled A=True / B=False, so accept T/F/TRUE/FALSE
        // key entries and store them in the sheet's letter encoding.
        $types = $examination->questionSectionTypes();
        $items = array_map(function ($item) use ($types) {
            if (($types[(int) $item['questionNumber']] ?? null) === 'true_false') {
                $up = strtoupper(trim($item['correctAnswer']));
                if (in_array($up, ['T', 'TRUE'], true)) {
                    $item['correctAnswer'] = 'A';
                } elseif (in_array($up, ['F', 'FALSE'], true)) {
                    $item['correctAnswer'] = 'B';
                }
            }
            return $item;
        }, $items);

        // Bubble sections only accept their section's letters (A–J for
        // matching, the exam choices otherwise); text sections accept text.
        foreach ($items as $index => $item) {
            $questionNumber = (int) $item['questionNumber'];
            if (!$examination->isTextQuestion($questionNumber) && !in_array($item['correctAnswer'], $examination->allowedChoicesFor($questionNumber), true)) {
                throw ValidationException::withMessages([
                    "items.{$index}.correctAnswer" => 'The answer must be one of ' . implode(', ', $examination->allowedChoicesFor($questionNumber)) . '.',
                ]);
            }
        }

        DB::transaction(function () use ($examination, $items, $request, $scoring, $draft) {
            $old = $examination->answerKeys()->get()->mapWithKeys(fn ($k) => [$k->question_number => "{$k->correct_answer}:{$k->points}"])->all();

            $examination->answerKeys()->whereNotIn('question_number', array_column($items, 'questionNumber'))->delete();
            foreach ($items as $item) {
                $examination->answerKeys()->updateOrCreate(
                    ['question_number' => $item['questionNumber']],
                    ['correct_answer' => $item['correctAnswer'], 'points' => $item['points']]
                );
            }

            $new = collect($items)->mapWithKeys(fn ($i) => [$i['questionNumber'] => "{$i['correctAnswer']}:" . number_format((float) $i['points'], 2, '.', '')])->all();
            AuditLogger::log('exam_result.answer_key_saved', $examination, ($draft ? 'Saved draft answer key' : 'Saved answer key') . " for {$examination->title}", $old, $new);

            if (count($items) !== $examination->question_count) {
                return; // Incomplete (draft) key: papers are scored once it is complete.
            }

            // Rescore every recognized paper that is not finalized.
            $examination->papers()
                ->whereNotIn('status', [StudentExamPaper::STATUS_FINALIZED, StudentExamPaper::STATUS_UPLOADED, StudentExamPaper::STATUS_PROCESSING, StudentExamPaper::STATUS_FAILED])
                ->get()
                ->each(fn (StudentExamPaper $paper) => $scoring->score($paper, $request->user('api'), 'answer_key_updated'));
        });

        return $this->ok($draft && count($items) !== $examination->question_count ? 'Answer key saved as draft.' : 'Answer key saved.');
    }

    /**
     * Read an official answer key (PDF / Word / Excel / CSV / TXT upload, or the answer key
     * attached to one of the faculty's printing requests) into sections and
     * per-question answers. Nothing is saved.
     */
    public function parseAnswerKey(Request $request, AnswerKeyText $reader, AnswerKeyParser $parser): JsonResponse
    {
        abort_unless($this->isAble('create', Examination::class), 403, 'Only faculty members can use the Exam Checker.');
        $request->validate([
            'file' => ['required_without:examPrintingRequestId', 'file', 'max:20480'],
            'examPrintingRequestId' => ['required_without:file', 'integer'],
        ]);

        if ($request->hasFile('file')) {
            $upload = $request->file('file');
            $contents = (string) file_get_contents($upload->getRealPath());
            $name = $upload->getClientOriginalName();
            $extension = AnswerKeyText::extension($contents, $name);
            if (!in_array($extension, AnswerKeyText::EXTENSIONS, true)) {
                throw ValidationException::withMessages([
                    'file' => in_array($extension, ['doc', 'xls'], true)
                        ? 'Old Office formats are not supported. Save the file as .docx or .xlsx and try again.'
                        : 'Upload a PDF, Word (.docx), Excel (.xlsx), CSV or text answer key.',
                ]);
            }
        } else {
            $printRequest = ExamPrintingRequest::whereKey($request->integer('examPrintingRequestId'))
                ->where('user_id', $request->user('api')->id)
                ->first();
            abort_unless($printRequest, 404, 'Printing request not found.');
            $file = PrintFile::where('exam_printing_request_id', $printRequest->id)
                ->where('file_type', PrintFile::TYPE_ANSWER_KEY)
                ->orderByDesc('version')
                ->first();
            if (!$file) {
                throw ValidationException::withMessages(['examPrintingRequestId' => 'This printing request has no answer key file attached.']);
            }
            $contents = (string) Storage::disk($file->disk)->get($file->path);
            $name = $file->original_name;
        }

        try {
            $text = $reader->extract($contents, $name);
        } catch (\RuntimeException $e) {
            throw ValidationException::withMessages(['file' => $e->getMessage()]);
        }

        $parsed = $parser->parse($text);
        if (!$parsed['items']) {
            throw ValidationException::withMessages(['file' => 'No answers were found in that answer key. Number each answer, e.g. "1. B" or a "1 | B" table row.']);
        }

        return response()->json(['data' => $parsed + ['fileName' => $name]]);
    }

    public function answerSheet(Request $request, Examination $examination, OmrClient $omr)
    {
        $this->authorizeOwner($examination);
        $personalized = $request->boolean('personalized');
        $students = $personalized
            ? $examination->students()->orderBy('name')->get()->map(fn ($s) => ['number' => $s->student_number, 'name' => mb_substr($s->name, 0, 120)])->all()
            : [];
        abort_if($personalized && !$students, 409, 'Add students to the class list before printing personalized answer sheets.');

        try {
            $pdf = $personalized ? $omr->personalizedTemplate($examination, $students) : $omr->template($examination);
        } catch (\RuntimeException $e) {
            abort(503, $e->getMessage());
        }

        $filename = ($personalized ? 'answer-sheets-' : 'answer-sheet-') . preg_replace('/[^A-Za-z0-9]+/', '-', "{$examination->subject}-{$examination->section}") . '.pdf';

        return response($pdf, 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => "attachment; filename=\"{$filename}\"",
        ]);
    }

    public function results(Examination $examination): JsonResponse
    {
        $this->authorizeOwner($examination);

        $results = ExamResult::where('examination_id', $examination->id)->with('student')->get()
            ->sortBy(fn ($r) => $r->student->name, SORT_NATURAL | SORT_FLAG_CASE)->values();
        $checked = $results->where('review_status', '!=', ExamResult::REVIEW_PENDING);
        $percentages = $checked->map(fn ($r) => (float) $r->percentage);

        $bands = [[0, 49.99, 'Below 50%'], [50, 59.99, '50–59%'], [60, 69.99, '60–69%'], [70, 79.99, '70–79%'], [80, 89.99, '80–89%'], [90, 100, '90–100%']];

        return $this->ok('Class results', [
            'examination' => [
                'id' => (string) $examination->id,
                'title' => $examination->title,
                'subject' => $examination->subject,
                'section' => $examination->section,
                'totalPoints' => number_format((float) $examination->answerKeys()->sum('points'), 2, '.', ''),
            ],
            'summary' => [
                'totalStudents' => $examination->students()->count(),
                'totalChecked' => $checked->count(),
                'needsReview' => $results->where('review_status', ExamResult::REVIEW_NEEDS_REVIEW)->count(),
                'finalized' => $results->where('review_status', ExamResult::REVIEW_FINALIZED)->count(),
                'average' => $percentages->isEmpty() ? null : round($percentages->avg(), 2),
                'highest' => $percentages->isEmpty() ? null : $percentages->max(),
                'lowest' => $percentages->isEmpty() ? null : $percentages->min(),
                'distribution' => collect($bands)->map(fn ($b) => [
                    'range' => $b[2],
                    'count' => $percentages->filter(fn ($p) => $p >= $b[0] && $p <= $b[1])->count(),
                ])->values(),
            ],
            'results' => $results->map(fn (ExamResult $r) => [
                'paperId' => (string) $r->student_exam_paper_id,
                'studentNumber' => $r->student->student_number,
                'studentName' => $r->student->name,
                'correctCount' => $r->correct_count,
                'incorrectCount' => $r->incorrect_count,
                'unansweredCount' => $r->unanswered_count,
                'score' => $r->score,
                'totalPoints' => $r->total_points,
                'percentage' => $r->percentage,
                'reviewStatus' => $r->review_status,
                'checkedAt' => $r->checked_at,
            ])->values(),
        ]);
    }

    public function exportResults(Examination $examination): StreamedResponse
    {
        $this->authorizeOwner($examination);
        $results = ExamResult::where('examination_id', $examination->id)->with('student')->get()->sortBy(fn ($r) => $r->student->name);
        AuditLogger::log('exam_result.exported', $examination, "Exported results of {$examination->title}");

        return response()->streamDownload(function () use ($results, $examination) {
            $out = fopen('php://output', 'w');
            fputcsv($out, [$examination->title, $examination->subject, $examination->section]);
            fputcsv($out, ['Student ID', 'Student Name', 'Correct', 'Incorrect', 'Unanswered', 'Score', 'Total Points', 'Percentage', 'Review Status', 'Date Checked']);
            foreach ($results as $r) {
                fputcsv($out, [
                    $r->student->student_number, $r->student->name, $r->correct_count, $r->incorrect_count, $r->unanswered_count,
                    $r->score, $r->total_points, $r->percentage, $r->review_status, $r->checked_at?->toDateTimeString(),
                ]);
            }
            fclose($out);
        }, "exam-results-{$examination->id}.csv", ['Content-Type' => 'text/csv']);
    }

    private function validated(Request $request, ?Examination $existing = null): array
    {
        $req = $existing ? 'sometimes' : 'required';
        $data = $request->validate([
            'data.attributes' => ['required', 'array'],
            'data.attributes.title' => [$req, 'string', 'max:255'],
            'data.attributes.subject' => [$req, 'string', 'max:255'],
            'data.attributes.examType' => [$req, Rule::in(['Prelim', 'Midterm', 'Semi-final', 'Final'])],
            'data.attributes.program' => [$req, 'string', 'max:100'],
            'data.attributes.yearLevel' => [$req, 'string', 'max:50'],
            'data.attributes.section' => [$req, 'string', 'max:50'],
            'data.attributes.examDate' => [$req, 'date_format:Y-m-d'],
            'data.attributes.questionCount' => [$req, 'integer', 'between:1,' . Examination::MAX_QUESTIONS],
            'data.attributes.choices' => [$req, 'array', 'min:2', 'max:4'],
            'data.attributes.choices.*' => ['distinct', Rule::in(Examination::SUPPORTED_CHOICES)],
            'data.attributes.sections' => ['sometimes', 'nullable', 'array'],
            'data.attributes.sections.*.title' => ['required', 'string', 'max:100'],
            'data.attributes.sections.*.type' => ['required', Rule::in(Examination::SECTION_TYPES)],
            'data.attributes.sections.*.items' => ['required', 'integer', 'between:1,' . Examination::MAX_QUESTIONS],
            'data.attributes.sections.*.points' => ['required', 'numeric', 'gt:0', 'max:100'],
            'data.attributes.defaultPoints' => [$req, 'numeric', 'gt:0', 'max:100'],
            'data.attributes.examPrintingRequestId' => ['sometimes', 'nullable', 'integer'],
            'data.attributes.passingScore' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:10000'],
            'data.attributes.answerFormat' => ['sometimes', Rule::in([Examination::FORMAT_LETTERS, Examination::FORMAT_TRUE_FALSE])],
        ])['data']['attributes'];

        if (!empty($data['examPrintingRequestId'])) {
            $owned = ExamPrintingRequest::whereKey($data['examPrintingRequestId'])->where('user_id', $request->user('api')->id)->exists();
            if (!$owned) {
                throw ValidationException::withMessages(['examPrintingRequestId' => 'Select one of your own printing requests.']);
            }
        }

        $map = [
            'title' => 'title', 'subject' => 'subject', 'examType' => 'exam_type', 'program' => 'program', 'yearLevel' => 'year_level',
            'section' => 'section', 'examDate' => 'exam_date', 'questionCount' => 'question_count', 'choices' => 'choices',
            'defaultPoints' => 'default_points', 'examPrintingRequestId' => 'exam_printing_request_id',
            'passingScore' => 'passing_score', 'answerFormat' => 'answer_format', 'sections' => 'sections',
        ];

        $attributes = [];
        foreach ($map as $key => $column) {
            if (array_key_exists($key, $data)) {
                $attributes[$column] = $data[$key];
            }
        }
        if (isset($attributes['choices'])) {
            $attributes['choices'] = array_values(array_intersect(Examination::SUPPORTED_CHOICES, $attributes['choices']));
        }
        if (($attributes['answer_format'] ?? null) === Examination::FORMAT_TRUE_FALSE) {
            // True/False uses the first two bubbles (A = True, B = False).
            $attributes['choices'] = ['A', 'B'];
        }

        return $attributes;
    }
}
