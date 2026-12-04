<?php

namespace Tests\Feature;

use App\Models\AuditLog;
use App\Models\ExamPrintingRequest;
use App\Models\PrintRate;
use App\Models\PrintingJob;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class PrintingWorkflowTest extends TestCase
{
    use RefreshDatabase;

    private User $faculty;
    private User $staff;
    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');

        $this->faculty = User::factory()->faculty()->create();
        $this->staff = User::factory()->staff()->create();
        $this->admin = User::factory()->admin()->create();

        PrintRate::create([
            'name' => 'A4 70gsm B&W double',
            'paper_size' => 'A4',
            'paper_type' => 'Bond Paper 70gsm',
            'printing_mode' => 'Black and White',
            'printing_sides' => 'double_sided',
            'pricing_unit' => 'per_page',
            'rate_per_unit' => '0.75',
            'is_active' => true,
        ]);
    }

    private function attributes(array $overrides = []): array
    {
        return array_merge([
            'examType' => 'Midterm',
            'examTitle' => 'Midterm Examination in Databases',
            'subject' => 'Database Systems',
            'program' => 'BSIT',
            'yearLevel' => '2nd Year',
            'section' => 'F1',
            'examDate' => now()->addMonth()->toDateString(),
            'pages' => 4,
            'copies' => 40,
            'paperSize' => 'A4',
            'paperType' => 'Bond Paper 70gsm',
            'printingMode' => 'Black and White',
            'printingSides' => 'double_sided',
            'layout' => 'Portrait',
        ], $overrides);
    }

    private function createRequest(bool $withFiles = true): ExamPrintingRequest
    {
        $payload = ['data' => ['type' => 'exam-printing-request', 'attributes' => $this->attributes()]];
        if ($withFiles) {
            $payload['questionnaire'] = UploadedFile::fake()->create('questionnaire.pdf', 200, 'application/pdf');
            $payload['answer_key'] = UploadedFile::fake()->create('key.pdf', 50, 'application/pdf');
        }

        $id = $this->actingAsJwt($this->faculty)->post('/api/v1/exam-printing-requests', $payload)
            ->assertCreated()
            ->json('data.id');

        return ExamPrintingRequest::findOrFail($id);
    }

    public function test_faculty_creates_request_with_private_pdfs_and_server_side_cost(): void
    {
        $request = $this->createRequest();

        $this->assertSame('draft', $request->status);
        $this->assertSame('120.00', $request->estimated_cost); // 4 pages × 40 copies × ₱0.75
        $this->assertCount(2, $request->files);
        foreach ($request->files as $file) {
            Storage::disk('local')->assertExists($file->path);
        }
        $this->assertMatchesRegularExpression('/^EPR-\d{4}-\d{6}$/', $request->request_number);
    }

    public function test_answer_key_may_be_word_but_not_excel(): void
    {
        $docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
        $payload = fn (UploadedFile $key) => [
            'data' => ['type' => 'exam-printing-request', 'attributes' => $this->attributes()],
            'questionnaire' => UploadedFile::fake()->create('questionnaire.pdf', 200, 'application/pdf'),
            'answer_key' => $key,
        ];

        $id = $this->actingAsJwt($this->faculty)
            ->post('/api/v1/exam-printing-requests', $payload(UploadedFile::fake()->create('key.docx', 50, $docx)))
            ->assertCreated()
            ->json('data.id');
        $file = ExamPrintingRequest::findOrFail($id)->files()->where('file_type', 'answer_key')->firstOrFail();
        $this->assertStringEndsWith('.docx', $file->path);
        $this->actingAsJwt($this->faculty)
            ->get("/api/v1/exam-printing-requests/{$id}/files/{$file->id}/download")
            ->assertOk()
            ->assertHeader('Content-Type', $docx);

        $xlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        $this->actingAsJwt($this->faculty)
            ->post('/api/v1/exam-printing-requests', $payload(UploadedFile::fake()->create('key.xlsx', 50, $xlsx)))
            ->assertStatus(422)
            ->assertJsonPath('errors.0.source', 'answer_key');
        $this->actingAsJwt($this->faculty)
            ->post('/api/v1/exam-printing-requests', [
                ...$payload(UploadedFile::fake()->create('key.pdf', 50, 'application/pdf')),
                'questionnaire' => UploadedFile::fake()->create('questionnaire.docx', 50, $docx),
            ])
            ->assertStatus(422)
            ->assertJsonPath('errors.0.source', 'questionnaire');
    }

    public function test_non_pdf_uploads_are_rejected(): void
    {
        $this->actingAsJwt($this->faculty)->post('/api/v1/exam-printing-requests', [
            'data' => ['type' => 'exam-printing-request', 'attributes' => $this->attributes()],
            'questionnaire' => UploadedFile::fake()->create('virus.exe', 10, 'application/x-msdownload'),
        ])->assertUnprocessable();

        $this->assertDatabaseCount('exam_printing_requests', 0);
    }

    public function test_submission_requires_both_documents(): void
    {
        $request = $this->createRequest(withFiles: false);

        $this->actingAsJwt($this->faculty)->postJson("/api/v1/exam-printing-requests/{$request->id}/submit")
            ->assertUnprocessable();

        $this->assertSame('draft', $request->fresh()->status);
    }

    public function test_full_workflow_from_draft_to_release(): void
    {
        $request = $this->createRequest();
        $base = "/api/v1/exam-printing-requests/{$request->id}";

        $this->actingAsJwt($this->faculty)->postJson("{$base}/submit")->assertOk();
        $this->assertSame('submitted', $request->fresh()->status);
        $this->assertNotNull($request->fresh()->cost_breakdown);

        $this->actingAsJwt($this->staff)->postJson("{$base}/start-review")->assertOk();
        $this->actingAsJwt($this->staff)->postJson("{$base}/reviews", [
            'questionnaireComplete' => true,
            'answerKeyComplete' => true,
            'specificationsVerified' => true,
            'recommendation' => 'recommend_approval',
        ])->assertCreated();
        $this->assertSame('recommended_for_approval', $request->fresh()->status);

        $this->actingAsJwt($this->admin)->postJson("{$base}/decision", ['decision' => 'approved'])->assertCreated();
        $this->assertSame('queued', $request->fresh()->status);

        $job = PrintingJob::where('exam_printing_request_id', $request->id)->firstOrFail();
        $jobUrl = "/api/v1/printing-jobs/{$job->id}";

        $this->actingAsJwt($this->staff)->postJson("{$jobUrl}/status", ['status' => 'printing'])->assertOk();
        $this->assertSame('printing', $request->fresh()->status);

        $issueId = $this->actingAsJwt($this->staff)->postJson("{$jobUrl}/issues", ['issueType' => 'paper_jam', 'description' => 'Tray 2 jammed'])
            ->assertCreated()->json('data.id');

        // Open issues block completion.
        $this->actingAsJwt($this->staff)->postJson("{$jobUrl}/status", ['status' => 'completed'])->assertStatus(409);

        $this->actingAsJwt($this->staff)->postJson("/api/v1/printing-issues/{$issueId}/resolve", ['resolution' => 'Cleared jam'])->assertOk();
        $this->actingAsJwt($this->staff)->postJson("{$jobUrl}/status", ['status' => 'completed'])->assertOk();
        $this->assertSame('completed', $request->fresh()->status);

        $this->actingAsJwt($this->staff)->postJson("{$jobUrl}/release", ['releasedTo' => 'Prof. Santos'])->assertOk();

        $request->refresh();
        $this->assertSame('released', $request->status);
        $this->assertNotNull($request->released_at);
        $this->assertSame(
            ['submitted', 'under_review', 'recommended_for_approval', 'approved', 'queued', 'printing', 'completed', 'released'],
            $request->statusHistories()->orderBy('id')->pluck('to_status')->all()
        );
        $this->assertEqualsCanonicalizing(
            ['submitted', 'review_started', 'approved', 'printing', 'issue_reported', 'completed', 'released'],
            $this->faculty->notifications()->pluck('type')->map(fn ($t) => str_replace('print_request.', '', $t))->all()
        );
        $this->assertTrue($this->admin->notifications()->where('type', 'print_request.recommended')->exists());
        $this->assertTrue($this->staff->notifications()->where('type', 'print_request.submitted')->exists());
        $this->assertTrue(AuditLog::where('action', 'print_request.released')->exists());
    }

    public function test_revision_and_resubmission(): void
    {
        $request = $this->createRequest();
        $base = "/api/v1/exam-printing-requests/{$request->id}";
        $this->actingAsJwt($this->faculty)->postJson("{$base}/submit")->assertOk();

        $this->actingAsJwt($this->staff)->postJson("{$base}/reviews", [
            'questionnaireComplete' => false,
            'answerKeyComplete' => true,
            'specificationsVerified' => true,
            'recommendation' => 'revision_required',
            'remarks' => 'Page 3 is missing',
        ])->assertCreated();
        $this->assertSame('revision_required', $request->fresh()->status);

        $this->actingAsJwt($this->faculty)->post("{$base}", [
            '_method' => 'PATCH',
            'data' => ['type' => 'exam-printing-request', 'attributes' => ['pages' => 5]],
            'questionnaire' => UploadedFile::fake()->create('fixed.pdf', 200, 'application/pdf'),
        ])->assertOk();

        $this->assertSame(2, $request->fresh()->latestFile('questionnaire')->version);
        $this->actingAsJwt($this->faculty)->postJson("{$base}/submit")->assertOk();
        $this->assertSame('submitted', $request->fresh()->status);
        $this->assertSame('150.00', $request->fresh()->estimated_cost);
    }

    public function test_staff_can_approve_and_reject_like_admin(): void
    {
        $request = $this->createRequest();
        $base = "/api/v1/exam-printing-requests/{$request->id}";
        $this->actingAsJwt($this->faculty)->postJson("{$base}/submit")->assertOk();
        $this->actingAsJwt($this->staff)->postJson("{$base}/start-review")->assertOk();

        $this->actingAsJwt($this->staff)->postJson("{$base}/decision", ['decision' => 'rejected'])->assertUnprocessable();
        $this->actingAsJwt($this->staff)->postJson("{$base}/decision", ['decision' => 'rejected', 'remarks' => 'Duplicate request'])->assertCreated();

        $this->assertSame('rejected', $request->fresh()->status);
    }

    public function test_faculty_cannot_review_or_decide(): void
    {
        $request = $this->createRequest();
        $base = "/api/v1/exam-printing-requests/{$request->id}";
        $this->actingAsJwt($this->faculty)->postJson("{$base}/submit")->assertOk();

        $this->actingAsJwt($this->faculty)->postJson("{$base}/start-review")->assertForbidden();
        $this->actingAsJwt($this->faculty)->postJson("{$base}/decision", ['decision' => 'approved'])->assertForbidden();
    }

    public function test_invalid_status_changes_are_refused(): void
    {
        $request = $this->createRequest();

        $this->actingAsJwt($this->admin)->postJson("/api/v1/exam-printing-requests/{$request->id}/decision", ['decision' => 'approved'])
            ->assertStatus(409);
        $this->assertSame('draft', $request->fresh()->status);
    }

    public function test_faculty_cannot_access_other_faculty_requests_or_documents(): void
    {
        $request = $this->createRequest();
        $other = User::factory()->faculty()->create();
        $fileId = $request->files->first()->id;

        $this->actingAsJwt($other)->getJson("/api/v1/exam-printing-requests/{$request->id}")->assertForbidden();
        $this->actingAsJwt($other)->get("/api/v1/exam-printing-requests/{$request->id}/files/{$fileId}/download")->assertForbidden();
        $this->actingAsJwt($other)->postJson("/api/v1/exam-printing-requests/{$request->id}/submit")->assertForbidden();
    }

    public function test_authorized_users_can_download_documents(): void
    {
        $request = $this->createRequest();
        $fileId = $request->files->first()->id;

        $this->actingAsJwt($this->faculty)->get("/api/v1/exam-printing-requests/{$request->id}/files/{$fileId}/download")->assertOk();
        $this->actingAsJwt($this->staff)->get("/api/v1/exam-printing-requests/{$request->id}/files/{$fileId}/download")->assertOk();
    }

    public function test_faculty_cannot_manage_printing_queue(): void
    {
        $this->actingAsJwt($this->faculty)->getJson('/api/v1/printing-jobs')->assertForbidden();
        $this->actingAsJwt($this->faculty)->getJson('/api/v1/reports/printing')->assertForbidden();
    }

    public function test_dashboard_reflects_database_counts(): void
    {
        $this->createRequest();

        $cards = collect($this->actingAsJwt($this->faculty)->getJson('/api/v1/dashboard')->assertOk()->json('data.cards'))->keyBy('key');

        $this->assertSame(1, $cards['total']['value']);
    }
}
