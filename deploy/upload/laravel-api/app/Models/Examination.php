<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

#[Fillable([
    'user_id',
    'exam_printing_request_id',
    'title',
    'subject',
    'exam_type',
    'program',
    'year_level',
    'section',
    'exam_date',
    'question_count',
    'choices',
    'sections',
    'default_points',
    'passing_score',
    'answer_format',
    'class_record_path',
    'class_record_name',
    'answer_key_file_path',
    'answer_key_file_name',
])]
#[IlluminateDatabaseEloquentAttributesHidden(['class_record_path', 'answer_key_file_path'])]
class Examination extends Model
{
    use HasFactory;

    public const SUPPORTED_CHOICES = ['A', 'B', 'C', 'D'];
    public const MATCHING_CHOICES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
    public const MAX_QUESTIONS = 100;
    public const FORMAT_LETTERS = 'letters';
    public const FORMAT_TRUE_FALSE = 'true_false';

    /** Section types whose items are answered with text, not bubbles. */
    public const TEXT_SECTION_TYPES = ['identification', 'enumeration'];
    public const SECTION_TYPES = ['multiple_choice', 'true_false', 'matching', 'identification', 'enumeration'];

    protected function casts(): array
    {
        return [
            'exam_date' => 'date',
            'choices' => 'array',
            'sections' => 'array',
            'default_points' => 'decimal:2',
            'passing_score' => 'decimal:2',
            'question_count' => 'integer',
        ];
    }

    public function faculty(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function printingRequest(): BelongsTo
    {
        return $this->belongsTo(ExamPrintingRequest::class, 'exam_printing_request_id');
    }

    public function students(): BelongsToMany
    {
        return $this->belongsToMany(Student::class)->withTimestamps();
    }

    public function answerKeys(): HasMany
    {
        return $this->hasMany(AnswerKey::class)->orderBy('question_number');
    }

    public function papers(): HasMany
    {
        return $this->hasMany(StudentExamPaper::class);
    }

    public function results(): HasMany
    {
        return $this->hasMany(ExamResult::class);
    }

    public function hasCompleteAnswerKey(): bool
    {
        return $this->answerKeys()->count() === $this->question_count;
    }

    /**
     * Map each question number to its section type. Returns an empty array
     * when the exam was created before sections existed (treat all as
     * multiple_choice for backwards compatibility).
     */
    public function questionSectionTypes(): array
    {
        $types = [];
        $next = 1;
        foreach ($this->sections ?? [] as $section) {
            $items = (int) ($section['items'] ?? 0);
            $type = (string) ($section['type'] ?? 'multiple_choice');
            for ($i = 0; $i < $items && $next <= $this->question_count; $i += 1, $next += 1) {
                $types[$next] = $type;
            }
        }

        return $types;
    }

    public function isTextQuestion(int $questionNumber): bool
    {
        $types = $this->questionSectionTypes();
        if (!$types) {
            return false; // Legacy exam: every item is a bubble answer.
        }

        return in_array($types[$questionNumber] ?? null, self::TEXT_SECTION_TYPES, true);
    }

    /**
     * Bubble letters a question accepts: matching sections use A–J,
     * every other objective section uses the exam's configured choices.
     */
    public function allowedChoicesFor(int $questionNumber): array
    {
        $types = $this->questionSectionTypes();

        return ($types[$questionNumber] ?? null) === 'matching'
            ? self::MATCHING_CHOICES
            : ($this->choices ?? self::SUPPORTED_CHOICES);
    }
}
