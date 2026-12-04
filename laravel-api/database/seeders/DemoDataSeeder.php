<?php

namespace Database\Seeders;

use App\Models\Examination;
use App\Models\ExamPrintingRequest;
use App\Models\PrintDocumentReview;
use App\Models\PrintFile;
use App\Models\PrintRate;
use App\Models\RecognizedAnswer;
use App\Models\RequestApproval;
use App\Models\Student;
use App\Models\StudentExamPaper;
use App\Models\User;
use App\Services\PaperRecognizer;
use App\Services\PrintFileStorage;
use App\Services\PrintingWorkflow;
use Illuminate\Database\Seeder;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;

/**
 * Demo data so every screen can be exercised end-to-end:
 * printing rates, requests across the full workflow (with files, history,
 * notifications and audit), and an Exam Checker examination whose answer
 * sheets are run through the real OMR service.
 *
 * Idempotent: skips modules that already contain their demo records.
 * Run with: php artisan db:seed --class=DemoDataSeeder
 */
class DemoDataSeeder extends Seeder
{
    public function run(): void
    {
        $admin = User::firstOrCreate(
            ['email' => 'admin@minsu.edu.ph'],
            ['name' => 'Admin Demo', 'role' => 'admin', 'password' => Hash::make('password')]
        );
        $staff = User::firstOrCreate(
            ['email' => 'staff@minsu.edu.ph'],
            ['name' => 'Staff Demo', 'role' => 'staff', 'password' => Hash::make('password')]
        );
        $faculty = User::firstOrCreate(
            ['email' => 'faculty@minsu.edu.ph'],
            ['name' => 'Faculty Demo', 'role' => 'faculty', 'password' => Hash::make('password')]
        );
        $otherFaculty = User::where('role', 'faculty')->where('id', '!=', $faculty->id)->first() ?? $faculty;

        $this->seedRates($admin);
        $this->seedRequests($faculty, $staff, $admin, $otherFaculty);
        $this->seedExamChecker($faculty, $otherFaculty);
    }

    private function seedRates(User $admin): void
    {
        if (PrintRate::exists()) {
            return;
        }

        $rates = [
            ['Short Bond B&W (Single)', 'Short', 'Bond Paper', 'Black and White', 'single_sided', PrintRate::UNIT_PER_PAGE, 5.00],
            ['Short Bond B&W (Double)', 'Short', 'Bond Paper', 'Black and White', 'double_sided', PrintRate::UNIT_PER_SHEET, 9.00],
            ['A4 Bond B&W (Single)', 'A4', 'Bond Paper', 'Black and White', 'single_sided', PrintRate::UNIT_PER_PAGE, 6.00],
            ['A4 Bond B&W (Double)', 'A4', 'Bond Paper', 'Black and White', 'double_sided', PrintRate::UNIT_PER_SHEET, 11.00],
            ['Long Bond B&W (Single)', 'Long', 'Bond Paper', 'Black and White', 'single_sided', PrintRate::UNIT_PER_PAGE, 7.00],
            ['Long Bond B&W (Double)', 'Long', 'Bond Paper', 'Black and White', 'double_sided', PrintRate::UNIT_PER_SHEET, 13.00],
            ['A4 Colored (Single)', 'A4', 'Bond Paper', 'Colored', 'single_sided', PrintRate::UNIT_PER_PAGE, 15.00],
            ['A4 Colored (Double)', 'A4', 'Bond Paper', 'Colored', 'double_sided', PrintRate::UNIT_PER_SHEET, 28.00],
        ];

        foreach ($rates as [$name, $size, $type, $mode, $sides, $unit, $price]) {
            PrintRate::create([
                'name' => $name,
                'paper_size' => $size,
                'paper_type' => $type,
                'printing_mode' => $mode,
                'printing_sides' => $sides,
                'pricing_unit' => $unit,
                'rate_per_unit' => $price,
                'is_active' => true,
                'effective_from' => now()->subMonth()->toDateString(),
                'created_by' => $admin->id,
            ]);
        }
    }

    private function seedRequests(User $faculty, User $staff, User $admin, User $otherFaculty): void
    {
        if (ExamPrintingRequest::where('user_id', $faculty->id)->where('exam_title', 'like', '%Demo%')->exists()) {
            return;
        }

        $workflow = app(PrintingWorkflow::class);
        $files = app(PrintFileStorage::class);

        // [exam_type, title, subject, program, year, section, pages, copies, size, mode, sides, scenario]
        $scenarios = [
            ['Midterm', 'IT 305 Demo Midterm Examination', 'IT 305 - Web Systems', 'BSIT', '3rd Year', 'IT-301', 8, 40, 'A4', 'Black and White', 'double_sided', 'draft'],
            ['Final', 'CS 201 Demo Final Examination', 'CS 201 - Data Structures', 'BSCS', '2nd Year', 'CS-201', 10, 35, 'Short', 'Black and White', 'single_sided', 'submitted'],
            ['Prelim', 'GE 104 Demo Prelim Examination', 'GE 104 - Purposive Communication', 'BSED', '1st Year', 'BSE-1A', 6, 45, 'A4', 'Black and White', 'double_sided', 'under_review'],
            ['Midterm', 'BA 210 Demo Midterm Examination', 'BA 210 - Marketing Management', 'BSBA', '2nd Year', 'BA-2B', 7, 38, 'Long', 'Black and White', 'single_sided', 'recommended'],
            ['Final', 'IT 410 Demo Final Examination', 'IT 410 - Capstone Project', 'BSIT', '4th Year', 'IT-401', 12, 30, 'A4', 'Black and White', 'double_sided', 'revision'],
            ['Midterm', 'EN 205 Demo Midterm Examination', 'EN 205 - Technical Writing', 'BSED', '2nd Year', 'BSE-2C', 5, 42, 'Short', 'Black and White', 'double_sided', 'approved'],
            ['Final', 'MA 301 Demo Final Examination', 'MA 301 - Probability & Statistics', 'BSIT', '3rd Year', 'IT-302', 9, 36, 'A4', 'Black and White', 'single_sided', 'printing'],
            ['Prelim', 'GE 102 Demo Prelim Examination', 'GE 102 - Mathematics in the Modern World', 'BSCS', '1st Year', 'CS-102', 6, 44, 'Long', 'Black and White', 'double_sided', 'on_hold'],
            ['Midterm', 'IT 220 Demo Midterm Examination', 'IT 220 - Networking Fundamentals', 'BSIT', '2nd Year', 'IT-202', 8, 33, 'A4', 'Black and White', 'double_sided', 'completed'],
            ['Final', 'PS 110 Demo Final Examination', 'PS 110 - Philippine Government', 'BSBA', '1st Year', 'BA-1A', 7, 40, 'Short', 'Black and White', 'single_sided', 'released'],
            ['Final', 'HI 105 Demo Final Examination', 'HI 105 - Readings in Philippine History', 'BSED', '1st Year', 'BSE-1B', 6, 0, 'A4', 'Black and White', 'single_sided', 'rejected'],
        ];

        $requests = [];
        foreach ($scenarios as [$type, $title, $subject, $program, $year, $section, $pages, $copies, $size, $mode, $sides, $scenario]) {
            $request = ExamPrintingRequest::create([
                'user_id' => $faculty->id,
                'exam_type' => $type,
                'exam_title' => $title,
                'subject' => $subject,
                'program' => $program,
                'year_level' => $year,
                'section' => $section,
                'exam_date' => now()->addDays(rand(10, 30))->toDateString(),
                'pages' => $pages,
                'copies' => max(1, $copies),
                'paper_size' => $size,
                'paper_type' => 'Bond Paper',
                'printing_mode' => $mode,
                'layout' => 'Portrait',
                'printing_sides' => $sides,
                'additional_instructions' => 'Demo request — ' . $scenario,
            ]);
            $requests[$scenario] = $request;

            if ($scenario === 'draft') {
                continue;
            }

            $files->store($request, UploadedFile::fake()->create("{$request->id}-questionnaire.pdf", 128, 'application/pdf'), PrintFile::TYPE_QUESTIONNAIRE, $faculty);
            $files->store($request, UploadedFile::fake()->create("{$request->id}-answer-key.pdf", 64, 'application/pdf'), PrintFile::TYPE_ANSWER_KEY, $faculty);
            $workflow->submit($request, $faculty);
        }

        $workflow->startReview($requests['under_review'], $staff);

        $workflow->review($requests['recommended'], $staff, [
            'questionnaireComplete' => true, 'answerKeyComplete' => true, 'specificationsVerified' => true,
            'recommendation' => PrintDocumentReview::RECOMMEND_APPROVAL,
            'remarks' => 'Documents complete and verified.',
        ]);

        $workflow->review($requests['revision'], $staff, [
            'questionnaireComplete' => false, 'answerKeyComplete' => true, 'specificationsVerified' => true,
            'recommendation' => PrintDocumentReview::REVISION_REQUIRED,
            'remarks' => 'Questionnaire is missing pages 5-6. Please upload the complete file.',
        ]);

        $workflow->review($requests['approved'], $staff, [
            'questionnaireComplete' => true, 'answerKeyComplete' => true, 'specificationsVerified' => true,
            'recommendation' => PrintDocumentReview::RECOMMEND_APPROVAL,
            'remarks' => 'Ready for approval.',
        ]);
        $workflow->decide($requests['approved'], $admin, RequestApproval::APPROVED, 'Approved for printing.');

        foreach (['printing', 'on_hold', 'completed', 'released'] as $key) {
            $request = $requests[$key];
            $workflow->review($request, $staff, [
                'questionnaireComplete' => true, 'answerKeyComplete' => true, 'specificationsVerified' => true,
                'recommendation' => PrintDocumentReview::RECOMMEND_APPROVAL,
            ]);
            $workflow->decide($request, $admin, RequestApproval::APPROVED);
            $workflow->updateJobStatus($request->printingJob, $staff, 'printing', 'Started printing.');
        }

        $workflow->updateJobStatus($requests['on_hold']->printingJob, $staff, 'on_hold', 'Waiting for bond paper restock.');
        $workflow->reportIssue($requests['on_hold']->printingJob, $staff, 'supply_shortage', 'Long bond paper is out of stock; delivery expected tomorrow.');

        $issue = $workflow->reportIssue($requests['completed']->printingJob, $staff, 'paper_jam', 'Paper jam cleared after re-seating the tray.');
        $workflow->resolveIssue($issue, $staff, 'Re-seated the paper tray and reprinted the affected pages.');
        $workflow->updateJobStatus($requests['completed']->printingJob, $staff, 'completed', 'All copies printed.');

        $workflow->updateJobStatus($requests['released']->printingJob, $staff, 'completed');
        $workflow->release($requests['released']->printingJob, $staff, $faculty->name, 'Released at the Business Center counter.');

        $workflow->review($requests['rejected'], $staff, [
            'questionnaireComplete' => true, 'answerKeyComplete' => false, 'specificationsVerified' => true,
            'recommendation' => PrintDocumentReview::RECOMMEND_REJECTION,
            'remarks' => 'Answer key does not match the questionnaire.',
        ]);
        $workflow->decide($requests['rejected'], $admin, RequestApproval::REJECTED, 'Answer key mismatch. Please re-file with the correct key.');

        // A request owned by another faculty member (ownership isolation demo).
        $other = ExamPrintingRequest::create([
            'user_id' => $otherFaculty->id,
            'exam_type' => 'Prelim',
            'exam_title' => 'SC 101 Demo Prelim Examination',
            'subject' => 'SC 101 - Earth Science',
            'program' => 'BSED',
            'year_level' => '1st Year',
            'section' => 'BSE-1D',
            'exam_date' => now()->addDays(21)->toDateString(),
            'pages' => 6,
            'copies' => 30,
            'paper_size' => 'A4',
            'paper_type' => 'Bond Paper',
            'printing_mode' => 'Black and White',
            'layout' => 'Portrait',
            'printing_sides' => 'single_sided',
            'additional_instructions' => 'Demo request — other faculty',
        ]);
        $files->store($other, UploadedFile::fake()->create('sc101-questionnaire.pdf', 96, 'application/pdf'), PrintFile::TYPE_QUESTIONNAIRE, $otherFaculty);
        $files->store($other, UploadedFile::fake()->create('sc101-answer-key.pdf', 48, 'application/pdf'), PrintFile::TYPE_ANSWER_KEY, $otherFaculty);
        $workflow->submit($other, $otherFaculty);
    }

    private function seedExamChecker(User $faculty, User $otherFaculty): void
    {
        $specPath = storage_path('app/demo-sheets/key.json');
        if (!is_file($specPath) || Examination::where('user_id', $faculty->id)->exists()) {
            return;
        }
        $spec = json_decode(file_get_contents($specPath), true, 512, JSON_THROW_ON_ERROR);
        $releasedRequest = ExamPrintingRequest::where('status', ExamPrintingRequest::STATUS_RELEASED)->first();

        $exam = Examination::create([
            'user_id' => $faculty->id,
            'exam_printing_request_id' => $releasedRequest?->id,
            'title' => 'IT 305 Midterm Examination',
            'subject' => 'IT 305 - Web Systems',
            'exam_type' => 'Midterm',
            'program' => 'BSIT',
            'year_level' => '3rd Year',
            'section' => 'IT-301',
            'exam_date' => now()->subDays(3)->toDateString(),
            'question_count' => $spec['questions'],
            'choices' => $spec['choices'],
            'default_points' => 1,
        ]);
        foreach ($spec['key'] as $question => $letter) {
            $exam->answerKeys()->create(['question_number' => (int) $question, 'correct_answer' => $letter, 'points' => 1]);
        }

        $names = [
            'Maria Santos', 'Juan Dela Cruz', 'Ana Reyes', 'Jose Ramos', 'Carla Mendoza',
            'Paolo Villanueva', 'Liza Fernandez', 'Mark Aquino', 'Grace Torres', 'Kevin Garcia',
        ];
        $students = collect($names)->map(fn ($name, $i) => Student::create([
            'student_number' => sprintf('2023-%05d', $i + 101),
            'name' => $name,
            'program' => 'BSIT',
            'year_level' => '3rd Year',
            'section' => 'IT-301',
        ]));
        $exam->students()->sync($students->pluck('id'));

        $recognizer = app(PaperRecognizer::class);
        $sheetFiles = glob(storage_path('app/demo-sheets/sheet-*.jpg'));
        sort($sheetFiles);

        foreach (array_slice($students->all(), 0, count($sheetFiles)) as $i => $student) {
            $src = $sheetFiles[$i];
            $path = "exam-papers/{$exam->id}/demo-{$student->id}.jpg";
            Storage::disk('local')->put($path, file_get_contents($src));

            $paper = StudentExamPaper::create([
                'examination_id' => $exam->id,
                'student_id' => $student->id,
                'uploaded_by' => $faculty->id,
                'original_name' => basename($src),
                'path' => $path,
                'disk' => 'local',
                'mime_type' => 'image/jpeg',
                'size' => filesize($src),
                'status' => StudentExamPaper::STATUS_UPLOADED,
                'processing_message' => 'Waiting for recognition...',
            ]);
            $recognizer->run($paper)->refresh();
        }

        // Correct the faint mark on sheet-03 (question 3) then finalize it,
        // to demonstrate the manual review path.
        $reviewPaper = $exam->papers()->with('recognizedAnswers')->find($exam->papers()->pluck('id')->get(2));
        $uncertain = $reviewPaper?->recognizedAnswers->firstWhere('status', RecognizedAnswer::STATUS_UNCERTAIN);
        if ($reviewPaper && $uncertain) {
            $uncertain->update([
                'selected_answer' => 'D',
                'is_corrected' => true,
                'corrected_by' => $faculty->id,
                'corrected_at' => now(),
            ]);
            app(\App\Services\ExamScoring::class)->score($reviewPaper, $faculty, 'corrected', 'Verified faint mark on question ' . $uncertain->question_number);
            $reviewPaper->result?->update(['review_status' => 'finalized', 'finalized_at' => now(), 'finalized_by' => $faculty->id]);
            $reviewPaper->update(['status' => StudentExamPaper::STATUS_FINALIZED]);
        }

        // Finalize all clean papers (no unverified flagged answers).
        foreach ($exam->papers()->with('result')->where('status', StudentExamPaper::STATUS_PROCESSED)->get() as $paper) {
            if ($paper->result?->review_status === 'needs_review') {
                continue; // Leave sheet-06 (multiple marks) for the review demo.
            }
            $paper->result->update(['review_status' => 'finalized', 'finalized_at' => now(), 'finalized_by' => $faculty->id]);
            $paper->update(['status' => StudentExamPaper::STATUS_FINALIZED]);
        }

        // A second examination without papers, and one owned by other faculty.
        $empty = Examination::create([
            'user_id' => $faculty->id,
            'title' => 'IT 305 Final Examination',
            'subject' => 'IT 305 - Web Systems',
            'exam_type' => 'Final',
            'program' => 'BSIT',
            'year_level' => '3rd Year',
            'section' => 'IT-301',
            'exam_date' => now()->addDays(14)->toDateString(),
            'question_count' => 40,
            'choices' => ['A', 'B', 'C', 'D'],
            'default_points' => 1,
        ]);
        $empty->students()->sync($students->pluck('id'));

        Examination::create([
            'user_id' => $otherFaculty->id,
            'title' => 'SC 101 Prelim Examination',
            'subject' => 'SC 101 - Earth Science',
            'exam_type' => 'Prelim',
            'program' => 'BSED',
            'year_level' => '1st Year',
            'section' => 'BSE-1D',
            'exam_date' => now()->addDays(7)->toDateString(),
            'question_count' => 25,
            'choices' => ['A', 'B', 'C', 'D'],
            'default_points' => 1,
        ]);
    }
}
