<?php

namespace Tests\Feature;

use App\Models\Examination;
use App\Models\ExamResult;
use App\Models\Student;
use App\Models\StudentExamPaper;
use App\Models\User;
use App\Services\ExamScoring;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class ExamCheckerTest extends TestCase
{
    use RefreshDatabase;

    private User $faculty;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        config(['services.omr.url' => 'http://omr.test']);
        $this->faculty = User::factory()->faculty()->create();
    }

    /** Fake OMR response: q1=A answered, q2=C answered, q3 uncertain (B), q4 blank. */
    private function fakeOmr(array $answers = null): void
    {
        $answers ??= [
            ['question' => 1, 'detected' => 'A', 'status' => 'answered', 'confidence' => 0.95, 'fillRatios' => []],
            ['question' => 2, 'detected' => 'C', 'status' => 'answered', 'confidence' => 0.9, 'fillRatios' => []],
            ['question' => 3, 'detected' => 'B', 'status' => 'uncertain', 'confidence' => 0.2, 'fillRatios' => []],
            ['question' => 4, 'detected' => null, 'status' => 'blank', 'confidence' => 0.9, 'fillRatios' => []],
        ];
        Http::fake(['omr.test/process' => Http::response([
            'success' => true, 'qualityScore' => 0.8, 'rotation' => 0, 'warnings' => [], 'answers' => $answers,
            'processedImage' => base64_encode('png-bytes'),
        ])]);
    }

    private function createExam(): Examination
    {
        $id = $this->actingAsJwt($this->faculty)->postJson('/api/v1/examinations', ['data' => ['attributes' => [
            'title' => 'Midterm Quiz', 'subject' => 'Databases', 'examType' => 'Midterm', 'program' => 'BSIT',
            'yearLevel' => '2nd Year', 'section' => 'F1', 'examDate' => '2026-11-20',
            'questionCount' => 4, 'choices' => ['A', 'B', 'C', 'D'], 'defaultPoints' => 1,
        ]]])->assertCreated()->json('data.id');

        $exam = Examination::findOrFail($id);
        // Different point values per question: total = 1 + 2 + 3 + 4 = 10.
        $this->actingAsJwt($this->faculty)->putJson("/api/v1/examinations/{$id}/answer-key", ['items' => [
            ['questionNumber' => 1, 'correctAnswer' => 'A', 'points' => 1],
            ['questionNumber' => 2, 'correctAnswer' => 'B', 'points' => 2],
            ['questionNumber' => 3, 'correctAnswer' => 'B', 'points' => 3],
            ['questionNumber' => 4, 'correctAnswer' => 'D', 'points' => 4],
        ]])->assertOk();

        return $exam;
    }

    private function enroll(Examination $exam, string $number = '2024-0001'): Student
    {
        $id = $this->actingAsJwt($this->faculty)->postJson("/api/v1/examinations/{$exam->id}/students", ['data' => ['attributes' => [
            'studentNumber' => $number, 'name' => 'Dela Cruz, Juan',
        ]]])->assertCreated()->json('data.id');

        return Student::findOrFail($id);
    }

    private function upload(Examination $exam, Student $student): StudentExamPaper
    {
        $id = $this->actingAsJwt($this->faculty)->post("/api/v1/examinations/{$exam->id}/papers", [
            'student_id' => $student->id,
            'file' => UploadedFile::fake()->image('sheet.jpg', 1300, 1800),
        ])->assertCreated()->json('data.id');

        return StudentExamPaper::findOrFail($id);
    }

    public function test_examination_setup_validates_configuration(): void
    {
        $this->actingAsJwt($this->faculty)->postJson('/api/v1/examinations', ['data' => ['attributes' => [
            'title' => 'X', 'subject' => 'Y', 'examType' => 'Quiz', 'program' => 'BSIT', 'yearLevel' => '1st Year', 'section' => 'A',
            'examDate' => '2026-11-20', 'questionCount' => 150, 'choices' => ['A', 'E'], 'defaultPoints' => 0,
        ]]])->assertUnprocessable()->assertJsonFragment(['source' => 'data.attributes.questionCount']);
    }

    public function test_answer_key_must_cover_every_question(): void
    {
        $exam = $this->createExam();

        $this->actingAsJwt($this->faculty)->putJson("/api/v1/examinations/{$exam->id}/answer-key", ['items' => [
            ['questionNumber' => 1, 'correctAnswer' => 'A', 'points' => 1],
        ]])->assertUnprocessable();
    }

    public function test_recognition_scoring_review_and_finalization(): void
    {
        $this->fakeOmr();
        $exam = $this->createExam();
        $paper = $this->upload($exam, $this->enroll($exam));

        $paper->refresh();
        $this->assertSame('needs_review', $paper->status);
        $this->assertCount(4, $paper->recognizedAnswers);
        Storage::disk('local')->assertExists($paper->processed_image_path);

        // q1 correct (1), q2 wrong, q3 uncertain B = correct (3), q4 blank.
        $result = $paper->result;
        $this->assertSame([2, 1, 1], [$result->correct_count, $result->incorrect_count, $result->unanswered_count]);
        $this->assertSame('4.00', $result->score);
        $this->assertSame('10.00', $result->total_points);
        $this->assertSame('40.00', $result->percentage);

        $url = "/api/v1/student-exam-papers/{$paper->id}";
        $this->actingAsJwt($this->faculty)->postJson("{$url}/finalize")->assertStatus(409);

        $this->actingAsJwt($this->faculty)->patchJson("{$url}/answers", [
            'answers' => [['questionNumber' => 3, 'selectedAnswer' => 'B'], ['questionNumber' => 4, 'selectedAnswer' => 'D']],
            'reason' => 'Verified against the paper',
        ])->assertOk();

        $result->refresh();
        $this->assertSame('8.00', $result->score);
        $this->assertSame('80.00', $result->percentage);
        $this->assertSame('draft', $result->review_status);

        $this->actingAsJwt($this->faculty)->postJson("{$url}/finalize")->assertOk();
        $this->assertSame('finalized', $result->fresh()->review_status);
        $this->assertSame('finalized', $paper->fresh()->status);

        $this->actingAsJwt($this->faculty)->patchJson("{$url}/answers", [
            'answers' => [['questionNumber' => 2, 'selectedAnswer' => 'B']], 'reason' => 'late change',
        ])->assertStatus(409);

        $history = $this->actingAsJwt($this->faculty)->getJson($url)->assertOk()->json('data.attributes.history');
        $this->assertContains('corrected', array_column($history, 'action'));
        $this->assertContains('finalized', array_column($history, 'action'));
        $this->assertDatabaseHas('audit_logs', ['action' => 'exam_result.finalized']);
    }

    public function test_class_results_summary_and_csv_export(): void
    {
        $this->fakeOmr();
        $exam = $this->createExam();
        $this->upload($exam, $this->enroll($exam, '2024-0001'));
        $this->upload($exam, $this->enroll($exam, '2024-0002'));

        $data = $this->actingAsJwt($this->faculty)->getJson("/api/v1/examinations/{$exam->id}/results")->assertOk()->json('data');

        $this->assertSame(2, $data['summary']['totalChecked']);
        $this->assertSame(2, $data['summary']['needsReview']);
        $this->assertEquals(40, $data['summary']['average']);
        $this->assertCount(2, $data['results']);

        $csv = $this->actingAsJwt($this->faculty)->get("/api/v1/examinations/{$exam->id}/results/export")->assertOk()->streamedContent();
        $this->assertStringContainsString('2024-0002', $csv);
    }

    public function test_omr_failure_marks_paper_failed_with_message(): void
    {
        Http::fake(['omr.test/process' => Http::response(['success' => false, 'message' => 'Could not locate the four corner markers.'], 422)]);
        $exam = $this->createExam();
        $paper = $this->upload($exam, $this->enroll($exam));

        $paper->refresh();
        $this->assertSame('failed', $paper->status);
        $this->assertStringContainsString('corner markers', $paper->processing_message);
        $this->assertNull($paper->result);
    }

    public function test_upload_rejects_unsupported_files_and_unenrolled_students(): void
    {
        $exam = $this->createExam();
        $student = $this->enroll($exam);
        $stranger = Student::create(['student_number' => '9999', 'name' => 'Not Enrolled']);

        $this->actingAsJwt($this->faculty)->post("/api/v1/examinations/{$exam->id}/papers", [
            'student_id' => $student->id, 'file' => UploadedFile::fake()->create('notes.docx', 10, 'application/msword'),
        ])->assertUnprocessable();

        $this->actingAsJwt($this->faculty)->post("/api/v1/examinations/{$exam->id}/papers", [
            'student_id' => $stranger->id, 'file' => UploadedFile::fake()->image('sheet.jpg'),
        ])->assertUnprocessable();
    }

    public function test_other_faculty_and_staff_cannot_access_examination_records(): void
    {
        $this->fakeOmr();
        $exam = $this->createExam();
        $paper = $this->upload($exam, $this->enroll($exam));

        $otherFaculty = User::factory()->faculty()->create();
        $staff = User::factory()->staff()->create();
        $admin = User::factory()->admin()->create();

        foreach ([$otherFaculty, $staff, $admin] as $user) {
            $this->actingAsJwt($user)->getJson("/api/v1/examinations/{$exam->id}/results")->assertForbidden();
            $this->actingAsJwt($user)->getJson("/api/v1/student-exam-papers/{$paper->id}")->assertForbidden();
            $this->actingAsJwt($user)->get("/api/v1/student-exam-papers/{$paper->id}/image")->assertForbidden();
        }
        $this->actingAsJwt($otherFaculty)->getJson('/api/v1/examinations')->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_scoring_handles_zero_total_points_without_division_error(): void
    {
        $exam = Examination::create([
            'user_id' => $this->faculty->id, 'title' => 'No key', 'subject' => 'S', 'exam_type' => 'Final', 'program' => 'P',
            'year_level' => '1', 'section' => 'A', 'question_count' => 2, 'choices' => ['A', 'B'], 'default_points' => 1,
        ]);
        $student = Student::create(['student_number' => '1', 'name' => 'A']);
        $paper = StudentExamPaper::create(['examination_id' => $exam->id, 'student_id' => $student->id, 'original_name' => 'a.jpg', 'path' => 'x', 'status' => 'processing']);
        $paper->recognizedAnswers()->create(['question_number' => 1, 'detected_answer' => 'A', 'selected_answer' => 'A', 'status' => 'answered']);

        $result = app(ExamScoring::class)->score($paper);

        $this->assertSame('0.00', $result->percentage);
        $this->assertSame(ExamResult::REVIEW_PENDING, $result->review_status);
    }

    public function test_csv_student_import(): void
    {
        $exam = $this->createExam();
        $csv = UploadedFile::fake()->createWithContent('class.csv', "student_number,name\n2024-1,Santos Ana\n2024-2,Reyes Ben\n" . str_repeat('9', 51) . ",X\n");

        $this->actingAsJwt($this->faculty)->post("/api/v1/examinations/{$exam->id}/students/import", ['file' => $csv])
            ->assertOk()->assertJsonPath('data.added', 2)->assertJsonPath('data.skipped', 1);
        $this->assertSame(2, $exam->students()->count());
    }

    private function officeFile(string $name, array $entries): UploadedFile
    {
        $path = tempnam(sys_get_temp_dir(), 'cls');
        $zip = new \ZipArchive();
        $zip->open($path, \ZipArchive::OVERWRITE);
        foreach ($entries as $entry => $content) {
            $zip->addFromString($entry, $content);
        }
        $zip->close();

        return new UploadedFile($path, $name, null, null, true);
    }

    public function test_docx_class_list_import_assigns_temporary_ids(): void
    {
        $exam = $this->createExam();
        $cell = fn (string $text) => "<w:tc><w:p><w:r><w:t>{$text}</w:t></w:r></w:p></w:tc>";
        $row = fn (array $cells) => '<w:tr>' . implode('', array_map($cell, $cells)) . '</w:tr>';
        $xml = '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
            . '<w:p><w:r><w:t>CLASS LIST</w:t></w:r></w:p><w:tbl>'
            . $row(['No.', 'First Name', 'Last Name']) . $row(['', 'Lyndy', 'Belarmino']) . $row(['', 'John Andrei', 'Casuga']) . $row(['', '', ''])
            . '</w:tbl></w:body></w:document>';
        $docx = fn () => $this->officeFile('BSIT_Class_List.docx', ['word/document.xml' => $xml]);

        $this->actingAsJwt($this->faculty)->post("/api/v1/examinations/{$exam->id}/students/import", ['file' => $docx()])
            ->assertOk()->assertJsonPath('data.added', 2)->assertJsonPath('data.generated', 2);
        $this->assertSame(['BSITF1-001', 'BSITF1-002'], $exam->students()->orderBy('student_number')->pluck('student_number')->all());
        $this->assertSame('Belarmino, Lyndy', Student::where('student_number', 'BSITF1-001')->value('name'));

        $this->actingAsJwt($this->faculty)->post("/api/v1/examinations/{$exam->id}/students/import", ['file' => $docx()])
            ->assertOk()->assertJsonPath('data.added', 0)->assertJsonPath('data.skipped', 2);
        $this->assertSame(2, $exam->students()->count());
    }

    public function test_docx_class_list_import_keeps_student_ids_from_the_file(): void
    {
        $exam = $this->createExam();
        $cell = fn (string $text) => "<w:tc><w:p><w:r><w:t>{$text}</w:t></w:r></w:p></w:tc>";
        $numbered = '<w:tc><w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr></w:p></w:tc>';
        $row = fn (array $cells, bool $data = true) => '<w:tr>' . ($data ? $numbered : $cell('No.')) . implode('', array_map($cell, $cells)) . '</w:tr>';
        $xml = '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:tbl>'
            . $row(['Student ID', 'First Name', 'Last Name'], false)
            . $row(['MBC2024-00701', 'Lyndy', 'Belarmino'])
            . $row(['MBC2021-0509', 'Joebert', 'Ignacio'])
            . '<w:tr>' . $numbered . '<w:tc><w:p><w:r><w:t>MBC2024</w:t></w:r><w:r><w:noBreakHyphen/><w:t>00592</w:t></w:r></w:p></w:tc>' . $cell('Nelson') . $cell('Villanueva') . '</w:tr>'
            . '</w:tbl></w:body></w:document>';

        $this->actingAsJwt($this->faculty)->post("/api/v1/examinations/{$exam->id}/students/import", ['file' => $this->officeFile('BSIT_3F3_Class_List.docx', ['word/document.xml' => $xml])])
            ->assertOk()->assertJsonPath('data.added', 3)->assertJsonPath('data.generated', 0);
        $this->assertEqualsCanonicalizing(['MBC2024-00701', 'MBC2021-0509', 'MBC2024-00592'], $exam->students()->pluck('student_number')->all());
        $this->assertSame('Belarmino, Lyndy', Student::where('student_number', 'MBC2024-00701')->value('name'));
    }

    public function test_student_ids_keep_their_original_format(): void
    {
        $exam = $this->createExam();
        $csv = UploadedFile::fake()->createWithContent('class.csv', "Student ID,Name\n MBC 2024/00701 ,Santos Ana\n00123_A.1,Reyes Ben\n#2024 (B)*,Cruz Lia\n");

        $this->actingAsJwt($this->faculty)->post("/api/v1/examinations/{$exam->id}/students/import", ['file' => $csv])
            ->assertOk()->assertJsonPath('data.added', 3)->assertJsonPath('data.generated', 0);
        $this->assertEqualsCanonicalizing(['MBC 2024/00701', '00123_A.1', '#2024 (B)*'], $exam->students()->pluck('student_number')->all());

        $ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
        $xlsx = $this->officeFile('class.xlsx', [
            'xl/workbook.xml' => "<workbook {$ns} xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets><sheet name=\"Sheet1\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>",
            'xl/_rels/workbook.xml.rels' => '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
            'xl/styles.xml' => "<styleSheet {$ns}><numFmts count=\"2\"><numFmt numFmtId=\"164\" formatCode=\"&quot;MBC2024-&quot;00000\"/><numFmt numFmtId=\"165\" formatCode=\"00000\"/></numFmts>"
                . '<cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>',
            'xl/worksheets/sheet1.xml' => "<worksheet {$ns}><sheetData>"
                . '<row r="1"><c r="A1" t="inlineStr"><is><t>Student ID</t></is></c><c r="B1" t="inlineStr"><is><t>Name</t></is></c></row>'
                . '<row r="2"><c r="A2" s="1"><v>701</v></c><c r="B2" t="inlineStr"><is><t>Belarmino, Lyndy</t></is></c></row>'
                . '<row r="3"><c r="A3" s="2"><v>123</v></c><c r="B3" t="inlineStr"><is><t>Caraan, Fate</t></is></c></row>'
                . '</sheetData></worksheet>',
        ]);
        $this->actingAsJwt($this->faculty)->post("/api/v1/examinations/{$exam->id}/students/import", ['file' => $xlsx])
            ->assertOk()->assertJsonPath('data.added', 2);
        $this->assertTrue($exam->students()->where('student_number', 'MBC2024-00701')->exists());
        $this->assertTrue($exam->students()->where('student_number', '00123')->exists());

        $this->actingAsJwt($this->faculty)->postJson("/api/v1/examinations/{$exam->id}/students", ['data' => ['attributes' => ['studentNumber' => 'MBC2024-00004', 'name' => 'Rivano, Alessandro']]])
            ->assertCreated();
        $this->assertTrue($exam->students()->where('student_number', 'MBC2024-00004')->exists());
    }

    public function test_xlsx_class_list_import(): void
    {
        $exam = $this->createExam();
        $ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
        $file = $this->officeFile('class.xlsx', [
            'xl/workbook.xml' => "<workbook {$ns} xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets><sheet name=\"Sheet1\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>",
            'xl/_rels/workbook.xml.rels' => '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
            'xl/sharedStrings.xml' => "<sst {$ns}><si><t>Student ID</t></si><si><t>Name</t></si><si><t>2024-10</t></si><si><r><t>Cruz </t></r><r><t>Ana</t></r></si><si><t>Lim Bea</t></si></sst>",
            'xl/worksheets/sheet1.xml' => "<worksheet {$ns}><sheetData>"
                . '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'
                . '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="s"><v>3</v></c></row>'
                . '<row r="3"><c r="A3"><v>20241011</v></c><c r="B3" t="s"><v>4</v></c></row>'
                . '</sheetData></worksheet>',
        ]);

        $this->actingAsJwt($this->faculty)->post("/api/v1/examinations/{$exam->id}/students/import", ['file' => $file])
            ->assertOk()->assertJsonPath('data.added', 2)->assertJsonPath('data.generated', 0);
        $this->assertEqualsCanonicalizing(['20241011', '2024-10'], $exam->students()->pluck('student_number')->all());
        $this->assertSame('Cruz Ana', Student::where('student_number', '2024-10')->value('name'));
    }

    public function test_class_list_import_rejects_unsupported_files(): void
    {
        $exam = $this->createExam();
        $this->actingAsJwt($this->faculty)->post("/api/v1/examinations/{$exam->id}/students/import", ['file' => UploadedFile::fake()->create('list.pdf', 10, 'application/pdf')])
            ->assertStatus(422);
    }

    private function parseKey(UploadedFile $file)
    {
        return $this->actingAsJwt($this->faculty)->post('/api/v1/examinations/parse-answer-key', ['file' => $file]);
    }

    private function answers($response): array
    {
        return collect($response->json('data.items'))->mapWithKeys(fn ($i) => [$i['questionNumber'] => "{$i['type']}:{$i['answer']}"])->all();
    }

    /** A minimal one-page text PDF. */
    private function textPdf(array $lines): string
    {
        $body = implode("\n", array_map(fn ($l) => '(' . addcslashes($l, '()\\') . ') Tj 0 -16 Td', $lines));
        $stream = "BT /F1 12 Tf 72 720 Td\n{$body}\nET";
        $objects = [
            '<< /Type /Catalog /Pages 2 0 R >>',
            '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
            '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
            '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
            '<< /Length ' . strlen($stream) . " >>\nstream\n{$stream}\nendstream",
        ];
        $pdf = "%PDF-1.4\n";
        $offsets = [];
        foreach ($objects as $i => $object) {
            $offsets[] = strlen($pdf);
            $pdf .= ($i + 1) . " 0 obj\n{$object}\nendobj\n";
        }
        $xref = strlen($pdf);
        $pdf .= 'xref' . "\n0 " . (count($objects) + 1) . "\n0000000000 65535 f \n";
        foreach ($offsets as $offset) {
            $pdf .= sprintf("%010d 00000 n \n", $offset);
        }

        return $pdf . 'trailer' . "\n<< /Size " . (count($objects) + 1) . " /Root 1 0 R >>\nstartxref\n{$xref}\n%%EOF";
    }

    public function test_pdf_answer_key_is_read_without_the_omr_service(): void
    {
        Http::fake();
        $pdf = UploadedFile::fake()->createWithContent('key.pdf', $this->textPdf([
            'PART I - MULTIPLE CHOICE | 2 points', '1. B', '2. D', 'PART II - TRUE OR FALSE | 2 points', '3. TRUE', '4. FALSE',
        ]));

        $response = $this->parseKey($pdf)->assertOk()->assertJsonCount(2, 'data.sections');
        $this->assertSame([1 => 'multiple_choice:B', 2 => 'multiple_choice:D', 3 => 'true_false:T', 4 => 'true_false:F'], $this->answers($response));
        Http::assertNothingSent();
    }

    public function test_docx_answer_key_with_numbered_list_and_table(): void
    {
        $w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
        $p = fn (string $text) => "<w:p><w:r><w:t>{$text}</w:t></w:r></w:p>";
        $item = fn (string $text) => "<w:p><w:pPr><w:numPr><w:ilvl w:val=\"0\"/><w:numId w:val=\"1\"/></w:numPr></w:pPr><w:r><w:t>{$text}</w:t></w:r></w:p>";
        $row = fn (string $n, string $a) => "<w:tr><w:tc>{$p($n)}</w:tc><w:tc>{$p($a)}</w:tc></w:tr>";
        $file = $this->officeFile('WST_Answer_Key.docx', [
            'word/document.xml' => "<?xml version=\"1.0\"?><w:document {$w}><w:body>"
                . $p('PART I - MULTIPLE CHOICE | 2 points') . $item('B') . $item('C')
                . $p('PART II - TRUE OR FALSE | 2 points') . '<w:tbl>' . $row('3', 'TRUE') . $row('4', 'FALSE') . '</w:tbl>'
                . '</w:body></w:document>',
            'word/numbering.xml' => "<?xml version=\"1.0\"?><w:numbering {$w}><w:abstractNum w:abstractNumId=\"0\"><w:lvl w:ilvl=\"0\"><w:start w:val=\"1\"/><w:numFmt w:val=\"decimal\"/></w:lvl></w:abstractNum><w:num w:numId=\"1\"><w:abstractNumId w:val=\"0\"/></w:num></w:numbering>",
        ]);

        $response = $this->parseKey($file)->assertOk()->assertJsonCount(2, 'data.sections');
        $this->assertSame([1 => 'multiple_choice:B', 2 => 'multiple_choice:C', 3 => 'true_false:T', 4 => 'true_false:F'], $this->answers($response));
    }

    public function test_xlsx_and_csv_answer_keys(): void
    {
        $ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
        $xlsx = $this->officeFile('key.xlsx', [
            'xl/workbook.xml' => "<workbook {$ns} xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets><sheet name=\"Key\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>",
            'xl/_rels/workbook.xml.rels' => '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
            'xl/sharedStrings.xml' => "<sst {$ns}><si><t>No.</t></si><si><t>Answer</t></si><si><t>A</t></si></sst>",
            'xl/worksheets/sheet1.xml' => "<worksheet {$ns}><sheetData>"
                . '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'
                . '<row r="2"><c r="A2"><v>1</v></c><c r="B2" t="s"><v>2</v></c></row>'
                . '<row r="3"><c r="A3"><v>2</v></c><c r="B3" t="b"><v>0</v></c></row>'
                . '</sheetData></worksheet>',
        ]);
        $this->assertSame([1 => 'multiple_choice:A', 2 => 'true_false:F'], $this->answers($this->parseKey($xlsx)->assertOk()));

        $csv = UploadedFile::fake()->createWithContent('key.csv', "\xEF\xBB\xBF\"No\",\"Answer\"\n1,B\n2,\"D\"\n");
        $this->assertSame([1 => 'multiple_choice:B', 2 => 'multiple_choice:D'], $this->answers($this->parseKey($csv)->assertOk()));

        $this->parseKey(UploadedFile::fake()->create('key.doc', 10, 'application/msword'))
            ->assertStatus(422)->assertJsonPath('errors.0.source', 'file');
    }

    public function test_faculty_dashboard_includes_exam_summary(): void
    {
        $this->fakeOmr();
        $exam = $this->createExam();
        $this->upload($exam, $this->enroll($exam));

        $this->actingAsJwt($this->faculty)->getJson('/api/v1/dashboard')
            ->assertOk()
            ->assertJsonPath('data.examSummary.examinations', 1)
            ->assertJsonPath('data.examSummary.needsReview', 1);
    }
}
