<?php

namespace App\Services;

use App\Models\Examination;
use App\Models\RecognizedAnswer;
use App\Models\Student;
use App\Models\StudentExamPaper;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Throwable;

/**
 * Sends a stored answer sheet to the OMR service, saves the recognized
 * answers and processed image, then scores the paper.
 */
class PaperRecognizer
{
    public function __construct(private readonly OmrClient $omr, private readonly ExamScoring $scoring)
    {
    }

    public function run(StudentExamPaper $paper): StudentExamPaper
    {
        $paper->refresh()->loadMissing('examination');
        // Only papers waiting for recognition are processed (idempotent: never
        // overwrites reviewed/corrected answers if the job runs twice).
        if ($paper->status !== StudentExamPaper::STATUS_UPLOADED) {
            return $paper;
        }

        $paper->update(['status' => StudentExamPaper::STATUS_PROCESSING, 'processing_message' => 'Recognizing answers...']);

        try {
            $sources = $paper->source_files ?: [['path' => $paper->path, 'name' => $paper->original_name, 'mime' => $paper->mime_type]];
            $files = [];
            $corners = [];
            foreach ($sources as $source) {
                $contents = Storage::disk($paper->disk)->get($source['path']);
                if ($contents === null) {
                    return $this->fail($paper, 'The uploaded file is missing from storage. Upload the paper again.');
                }
                $files[] = [
                    'contents' => $contents,
                    'name' => $source['name'] ?? basename($source['path']),
                    'mime' => $source['mime'] ?? 'application/octet-stream',
                ];
                $corners[] = $source['corners'] ?? null;
            }

            $response = $this->omr->process($files, $paper->examination, array_filter($corners) ? $corners : null);
        } catch (Throwable $e) {
            report($e);

            return $this->fail($paper, $e instanceof \RuntimeException ? $e->getMessage() : 'Recognition failed unexpectedly. Try again.');
        }

        if (!($response['success'] ?? false)) {
            return $this->fail($paper, $response['message'] ?? 'The sheet could not be recognized.', $response);
        }

        $detected = isset($response['studentId']) ? mb_substr(trim((string) $response['studentId']), 0, 50) : null;

        // A readable student ID that already has a paper in this exam means the
        // upload is redundant — flag it instead of leaving an orphan paper.
        if (!$paper->student_id && $detected && ($enrolled = self::enrolledStudent($paper->examination, $detected))) {
            $existing = StudentExamPaper::where('examination_id', $paper->examination_id)
                ->where('student_id', $enrolled->id)->where('id', '!=', $paper->id)->with('result')->first();
            if ($existing) {
                $score = $existing->result ? " (score " . (int) $existing->result->score . "/" . (int) $existing->result->total_points . ")" : '';
                $paper->update(['detected_student_number' => $detected]);

                return $this->fail($paper, "Duplicate upload — {$enrolled->name} ({$enrolled->student_number}) already has a checked paper{$score}. Delete this extra upload.", $response);
            }
        }

        DB::transaction(function () use ($paper, $response, $detected) {
            $disk = Storage::disk($paper->disk);
            // Drop stale previews from a previous run before writing fresh ones.
            $disk->delete(array_filter($paper->page_images ?? []));

            $processedPath = null;
            if (!empty($response['processedImage'])) {
                $processedPath = "exam-papers/{$paper->examination_id}/processed-{$paper->id}.jpg";
                $disk->put($processedPath, base64_decode($response['processedImage']));
            }

            // Every scanned page (answer sheet + written pages) stays viewable.
            $pageImages = [];
            foreach ($response['pagePreviews'] ?? [] as $i => $png) {
                $pagePath = "exam-papers/{$paper->examination_id}/page-{$paper->id}-" . ($i + 1) . '.jpg';
                $disk->put($pagePath, base64_decode($png));
                $pageImages[] = $pagePath;
            }

            $paper->recognizedAnswers()->delete();
            foreach ($response['answers'] as $answer) {
                // Write-in rows with extracted text (digital sheets) are scored
                // against the key; empty ones wait for manual scoring.
                $detected = self::isNoAnswer($answer['detected']) ? null : $answer['detected'];
                $status = $answer['status'] === 'text'
                    ? ($detected ? RecognizedAnswer::STATUS_ANSWERED : RecognizedAnswer::STATUS_BLANK)
                    : $answer['status'];
                $paper->recognizedAnswers()->create([
                    'question_number' => (int) $answer['question'],
                    'detected_answer' => $detected,
                    // Blank and multiple marks score zero until a reviewer decides.
                    'selected_answer' => in_array($status, [RecognizedAnswer::STATUS_ANSWERED, RecognizedAnswer::STATUS_UNCERTAIN], true) ? $detected : null,
                    'status' => $status,
                    'confidence' => $answer['confidence'],
                    'fill_ratios' => $answer['fillRatios'] ?? null,
                ]);
            }

            $warnings = $response['warnings'] ?? [];
            $details = ($paper->omr_details ?? []) + ['matchedBy' => null];

            if (!$paper->student_id && $detected && ($student = self::matchStudent($paper, $detected))) {
                $paper->student_id = $student->id;
                $details['matchedBy'] = $response['studentIdSource'] ?? 'qr';
            } elseif (!$paper->student_id) {
                $warnings[] = $detected
                    ? "Student ID {$detected} is not in this class list. Assign the paper to a student."
                    : 'No student QR code was found. Assign the paper to a student.';
            }

            $paper->fill([
                'detected_student_number' => $detected,
                'processed_image_path' => $processedPath,
                'page_images' => $pageImages ?: null,
                'quality_score' => $response['qualityScore'] ?? null,
                'omr_details' => ['rotation' => $response['rotation'] ?? 0, 'warnings' => $warnings, 'matchedBy' => $details['matchedBy'], 'sheetPages' => $response['sheetPages'] ?? []],
                'processing_message' => $warnings ? implode(' ', $warnings) : 'Recognition completed.',
                'processed_at' => now(),
            ])->save();

            if ($paper->student_id) {
                $this->scoring->score($paper, $paper->uploader, 'recognized');
            } else {
                $flagged = $paper->recognizedAnswers()->whereIn('status', RecognizedAnswer::FLAGGED_STATUSES)->exists();
                $paper->update(['status' => $flagged ? StudentExamPaper::STATUS_NEEDS_REVIEW : StudentExamPaper::STATUS_PROCESSED]);
            }
        });

        return $paper->refresh();
    }

    /**
     * Enrolled student with this ID (case/format-insensitive) who has no other
     * paper in the examination yet.
     */
    /** Placeholder text that means the written item was left blank. */
    public static function isNoAnswer(?string $text): bool
    {
        return $text !== null && (bool) preg_match('/^\(?\s*(no\s*answer|none|n\/?a|blank|wala)\s*\)?\s*$/i', trim($text));
    }

    public static function matchStudent(StudentExamPaper $paper, string $studentNumber): ?Student
    {
        $normalized = self::normalizeId($studentNumber);
        if ($normalized === '') {
            return null;
        }

        $taken = StudentExamPaper::where('examination_id', $paper->examination_id)->whereNotNull('student_id')
            ->where('id', '!=', $paper->id)->pluck('student_id');

        return $paper->examination->students()->whereNotIn('students.id', $taken)->get()
            ->first(fn (Student $s) => self::normalizeId($s->student_number) === $normalized);
    }

    /** Enrolled student whose ID appears in an uploaded file name (e.g. "2023-01458.jpg"). */
    public static function matchFromFilename(Examination $exam, string $filename): ?Student
    {
        $name = self::normalizeId(pathinfo($filename, PATHINFO_FILENAME));
        if (strlen($name) < 5) {
            return null;
        }
        $taken = $exam->papers()->whereNotNull('student_id')->pluck('student_id');

        return $exam->students()->whereNotIn('students.id', $taken)->get()
            ->filter(fn (Student $s) => strlen(self::normalizeId($s->student_number)) >= 5 && str_contains($name, self::normalizeId($s->student_number)))
            ->sortByDesc(fn (Student $s) => strlen($s->student_number))
            ->first();
    }

    public static function normalizeId(string $value): string
    {
        return strtoupper(preg_replace('/[^A-Za-z0-9]/', '', $value));
    }

    /** Enrolled student carrying this ID, whether or not they have a paper yet. */
    public static function enrolledStudent(Examination $exam, string $studentNumber): ?Student
    {
        $normalized = self::normalizeId($studentNumber);
        if ($normalized === '') {
            return null;
        }

        return $exam->students()->get()->first(fn (Student $s) => self::normalizeId($s->student_number) === $normalized);
    }

    private function fail(StudentExamPaper $paper, string $message, array $response = []): StudentExamPaper
    {
        // Show the uploaded page itself as the preview; a stale annotated image
        // from an earlier attempt would be misleading.
        $attributes = [
            'status' => StudentExamPaper::STATUS_FAILED,
            'processing_message' => $message,
            'processed_image_path' => null,
            'processed_at' => now(),
        ];

        if (!empty($response['processedImage'])) {
            $attributes['processed_image_path'] = "exam-papers/{$paper->examination_id}/processed-{$paper->id}.jpg";
            Storage::disk($paper->disk)->put($attributes['processed_image_path'], base64_decode($response['processedImage']));
        }

        $pageImages = [];
        foreach ($response['pagePreviews'] ?? [] as $i => $png) {
            $pagePath = "exam-papers/{$paper->examination_id}/page-{$paper->id}-" . ($i + 1) . '.jpg';
            Storage::disk($paper->disk)->put($pagePath, base64_decode($png));
            $pageImages[] = $pagePath;
        }
        $attributes['page_images'] = $pageImages ?: null;

        $paper->update($attributes);

        return $paper;
    }
}
