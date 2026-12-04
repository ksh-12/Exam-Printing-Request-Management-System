<?php

namespace App\Services;

use App\Models\ExamResult;
use App\Models\ExamResultHistory;
use App\Models\RecognizedAnswer;
use App\Models\StudentExamPaper;
use App\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * Scores a paper from its recognized/corrected answers and the official key.
 *
 * Percentage = score obtained / total possible points × 100 (0 when the
 * total is 0). Supports different point values per question and manual
 * per-item overrides (correct, incorrect, partial credit, unanswered,
 * invalid). Papers that are not yet matched to a student are not scored.
 */
class ExamScoring
{
    public function score(StudentExamPaper $paper, ?User $by = null, string $action = 'scored', ?string $reason = null): ?ExamResult
    {
        if (!$paper->student_id) {
            return null;
        }

        return DB::transaction(function () use ($paper, $by, $action, $reason) {
            $paper->loadMissing('examination.answerKeys');
            $exam = $paper->examination;
            $keys = $exam->answerKeys->keyBy('question_number');
            $answers = $paper->recognizedAnswers()->get()->keyBy('question_number');
            $types = $exam->questionSectionTypes();

            $correct = $incorrect = $unanswered = 0;
            $score = 0.0;
            $total = 0.0;

            foreach ($keys as $number => $key) {
                $points = (float) $key->points;
                $total += $points;
                $answer = $answers->get($number);
                $selected = $answer?->selected_answer;

                switch ($answer?->override_mark) {
                    case 'correct':
                        $correct++;
                        $score += $points;
                        break;
                    case 'partial':
                        // Partial credit counts as not fully correct.
                        $incorrect++;
                        $score += min($points, max(0.0, (float) $answer->awarded_points));
                        break;
                    case 'incorrect':
                    case 'invalid':
                        $incorrect++;
                        break;
                    case 'unanswered':
                        $unanswered++;
                        break;
                    default:
                        if ($selected === null || trim((string) $selected) === '' || PaperRecognizer::isNoAnswer((string) $selected)) {
                            $unanswered++;
                        } elseif ($exam->isTextQuestion($number)) {
                            // Written answers (identification / enumeration) are
                            // compared to the accepted answers on the key;
                            // enumeration earns one point per valid answer.
                            $earned = $key->earnedPoints($selected, (string) ($types[$number] ?? 'identification'));
                            $score += $earned;
                            if ($earned >= $points) {
                                $correct++;
                            } else {
                                $incorrect++;
                            }
                        } elseif ($selected === $key->correct_answer) {
                            $correct++;
                            $score += $points;
                        } else {
                            $incorrect++;
                        }
                }
            }

            $percentage = $total > 0 ? round($score / $total * 100, 2) : 0.0;
            $flagged = $answers->contains(fn (RecognizedAnswer $a) => in_array($a->status, RecognizedAnswer::FLAGGED_STATUSES, true) && !$a->is_corrected);

            $result = ExamResult::firstOrNew(['student_exam_paper_id' => $paper->id]);
            $oldScore = $result->exists ? (float) $result->score : null;

            $reviewStatus = $result->review_status === ExamResult::REVIEW_FINALIZED
                ? ExamResult::REVIEW_FINALIZED
                : ($flagged ? ExamResult::REVIEW_NEEDS_REVIEW : ($keys->isEmpty() ? ExamResult::REVIEW_PENDING : ExamResult::REVIEW_DRAFT));

            $result->fill([
                'examination_id' => $exam->id,
                'student_id' => $paper->student_id,
                'correct_count' => $correct,
                'incorrect_count' => $incorrect,
                'unanswered_count' => $unanswered,
                'score' => round($score, 2),
                'total_points' => round($total, 2),
                'percentage' => $percentage,
                'review_status' => $reviewStatus,
                'checked_at' => now(),
            ])->save();

            if ($oldScore === null || abs($oldScore - $score) > 0.001 || $reason) {
                $this->history($result, $by, $action, $oldScore, $score, $reason);
            }

            if ($paper->status !== StudentExamPaper::STATUS_FINALIZED) {
                $paper->update(['status' => match (true) {
                    $flagged => StudentExamPaper::STATUS_NEEDS_REVIEW,
                    $paper->status === StudentExamPaper::STATUS_DRAFT => StudentExamPaper::STATUS_DRAFT,
                    default => StudentExamPaper::STATUS_PROCESSED,
                }]);
            }

            return $result;
        });
    }

    public function history(ExamResult $result, ?User $by, string $action, ?float $old, ?float $new, ?string $reason = null, array $details = []): void
    {
        ExamResultHistory::create([
            'exam_result_id' => $result->id,
            'user_id' => $by?->id,
            'action' => $action,
            'old_score' => $old,
            'new_score' => $new,
            'details' => $details ?: null,
            'reason' => $reason,
            'created_at' => now(),
        ]);
    }
}
