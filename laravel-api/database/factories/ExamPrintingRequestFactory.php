<?php

namespace Database\Factories;

use App\Models\User;
use App\Models\ExamPrintingRequest;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<ExamPrintingRequest>
 */
class ExamPrintingRequestFactory extends Factory
{
    protected $model = ExamPrintingRequest::class;

    /**
     * Define the model's default state.
     *
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        $examType = fake()->randomElement([
            'Midterm',
            'Final'
        ]);

        $examTitles = [
            'Midterm' => 'Midterm Examination',
            'Final' => 'Final Examination',
        ];

        return [
            'user_id' => User::factory(),

            'exam_type' => $examType,
            'exam_title' => $examTitles[$examType],

            'subject' => fake()->randomElement([
                'Networking 2',
                'Database Management',
                'Application Development',
                'Platform Technology',
                'Human Computer Interaction'
            ]),

            'program' => 'BSIT',

            'year_level' => fake()->randomElement([
                '1st Year',
                '2nd Year',
                '3rd Year',
                '4th Year'
            ]),

            'section' => fake()->randomElement([
                'F1', 'F2', 'F3'
            ]),

            'exam_date' => fake()->dateTimeBetween(
                '+1 week',
                '+4 months'
            )->format('Y-m-d'),

            'pages' => fake()->numberBetween(2, 10),

            'copies' => fake()->numberBetween(20, 50),

            'paper_size' => fake()->randomElement([
                'A4', 'Letter', 'Legal'
            ]),

            'paper_type' => fake()->randomElement([
                'Bond Paper 70gsm',
                'Bond Paper 80gsm'
            ]),

            'printing_mode' => fake()->randomElement([
                'Black and White',
                'Colored'
            ]),

            'layout' => fake()->randomElement([
                'Portrait',
                'Landscape'
            ]),

            // New column: printing specifications
            'printing_sides' => fake()->randomElement([
                'single_sided',
                'double_sided'
            ]),

            'questionnaire_path' => null,
            'answer_key_path' => null,
            'estimated_cost' => null,

            'status' => 'draft',

            // New columns: request review and tracking
            'remarks' => null,
            'approved_by' => null,
            'approved_at' => null,
            'completed_at' => null,
        ];
    }
}