<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Resources\V1\ExamCheckerPresenter;
use App\Models\Examination;
use App\Models\Student;
use App\Services\AuditLogger;
use App\Services\ClassListReader;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use RuntimeException;

/**
 * @group Exam Checker - Students
 *
 * Class list of an examination (student enrollment).
 */
class ExamStudentController extends APIController
{
    private const MAX_IMPORT_ROWS = 1000;

    /** Student IDs are stored exactly as written (only surrounding spaces are trimmed). */
    private const STUDENT_ID_PATTERN = '/^[^\p{C}]+$/u';

    private function authorizeOwner(Examination $examination): void
    {
        abort_unless($this->isAble('manage', $examination), 403, 'You can only access your own examinations.');
    }

    public function index(Request $request, Examination $examination): JsonResponse
    {
        $this->authorizeOwner($examination);

        $query = $examination->students()->orderBy('name');
        if ($request->filled('search')) {
            $term = '%' . $request->query('search') . '%';
            $query->where(fn (Builder $q) => $q->where('name', 'like', $term)->orWhere('student_number', 'like', $term));
        }

        $page = $query->paginate(min(200, max(1, (int) $request->query('per_page', 50))))->withQueryString();
        $papers = $examination->papers()->whereIn('student_id', $page->getCollection()->pluck('id'))->get()->keyBy('student_id');

        return response()->json([
            'data' => $page->getCollection()->map(fn (Student $s) => ExamCheckerPresenter::student($s, $papers->get($s->id)))->values(),
            'meta' => $this->meta($page),
        ]);
    }

    public function store(Request $request, Examination $examination): JsonResponse
    {
        $this->authorizeOwner($examination);

        $data = $request->validate([
            'data.attributes.studentNumber' => ['required', 'string', 'max:50', 'regex:' . self::STUDENT_ID_PATTERN],
            'data.attributes.name' => ['required', 'string', 'max:255'],
        ], ['data.attributes.studentNumber.regex' => 'Student ID cannot contain line breaks or hidden characters.'])['data']['attributes'];
        $data['studentNumber'] = trim($data['studentNumber']);

        $student = DB::transaction(function () use ($examination, $data) {
            $student = self::enroll($examination, $data['studentNumber'], $data['name']);
            if (!$student) {
                throw ValidationException::withMessages(['studentNumber' => 'This student is already in the class list.']);
            }

            return $student;
        });

        AuditLogger::log('examination.student_added', $examination, "Added {$student->student_number} to {$examination->title}");

        return response()->json(['data' => ExamCheckerPresenter::student($student)], 201);
    }

    /**
     * Import Students (class list file)
     *
     * Accepts CSV, Excel (.xlsx), or a table in Word (.docx). Columns are detected from a
     * header row (Student ID/Number, Name or First/Last/Middle Name); without a header the
     * first two columns are student_number, name. Rows without a student ID get a
     * temporary ID based on the program and section.
     */
    public function import(Request $request, Examination $examination): JsonResponse
    {
        $this->authorizeOwner($examination);
        $request->validate(['file' => ['required', 'file', 'max:5120']]);

        $file = $request->file('file');
        $extension = strtolower($file->getClientOriginalExtension() ?: (string) $file->guessExtension());
        if (!in_array($extension, ClassListReader::EXTENSIONS, true)) {
            throw ValidationException::withMessages(['file' => in_array($extension, ['xls', 'doc'], true)
                ? 'Old Office formats are not supported. Save the file as .xlsx or .docx and try again.'
                : 'Upload a CSV, Excel (.xlsx), or Word (.docx) class list.']);
        }

        try {
            $rows = ClassListReader::rows($file->getRealPath(), $extension);
        } catch (RuntimeException) {
            throw ValidationException::withMessages(['file' => 'The class list file could not be read.']);
        }

        [$start, $columns] = self::detectColumns($rows);
        $added = $skipped = $generated = 0;
        $errors = [];

        DB::transaction(function () use ($rows, $start, $columns, $examination, &$added, &$skipped, &$generated, &$errors) {
            $nextId = self::temporaryIdGenerator($examination);
            $count = 0;
            foreach (array_slice($rows, $start, null, true) as $index => $row) {
                $line = $index + 1;
                $number = $columns['number'] === null ? '' : trim((string) ($row[$columns['number']] ?? ''));
                $name = self::rowName($row, $columns);
                if ($number === '' && $name === '') {
                    continue;
                }
                if (++$count > self::MAX_IMPORT_ROWS) {
                    $errors[] = 'Only the first ' . self::MAX_IMPORT_ROWS . ' rows were imported.';
                    break;
                }
                if ($name === '') {
                    $skipped++;
                    $errors[] = "Row {$line}: missing student name.";
                    continue;
                }
                $temporary = $number === '';
                if ($temporary) {
                    $number = $nextId($name);
                } elseif (mb_strlen($number) > 50 || !preg_match(self::STUDENT_ID_PATTERN, $number)) {
                    $skipped++;
                    $errors[] = "Row {$line}: student ID is longer than 50 characters or has hidden characters.";
                    continue;
                }
                if (self::enroll($examination, $number, mb_substr($name, 0, 255))) {
                    $added++;
                    $generated += $temporary ? 1 : 0;
                } else {
                    $skipped++;
                }
            }
        });

        AuditLogger::log('examination.students_imported', $examination, "Imported {$added} students into {$examination->title}");

        $message = "Imported {$added} student(s); {$skipped} skipped.";
        if ($generated > 0) {
            $message .= " {$generated} had no student ID, so a temporary ID was assigned.";
        }

        return $this->ok($message, ['added' => $added, 'skipped' => $skipped, 'generated' => $generated, 'errors' => array_slice($errors, 0, 20)]);
    }

    /**
     * Find the header row and the columns holding the student ID and name parts.
     *
     * @return array{0: int, 1: array{number: ?int, name: ?int, first: ?int, last: ?int, middle: ?int}}
     */
    private static function detectColumns(array $rows): array
    {
        $patterns = [
            'number' => '/^((student|stud)\s*(id|no|num|number)\b.*|id( no| number)?|lrn|school id)$/',
            'name' => '/^((student|full|complete)\s*)?names?$|^name of student/',
            'last' => '/^(last|sur|family)\s*name$|^last$/',
            'first' => '/^(first|given)\s*name$|^first$/',
            'middle' => '/^middle(\s*(name|initial))?$|^m ?i$/',
        ];

        foreach (array_slice($rows, 0, 15, true) as $index => $row) {
            $columns = array_fill_keys(array_keys($patterns), null);
            foreach ($row as $col => $cell) {
                $label = trim(preg_replace('/[^a-z0-9]+/', ' ', strtolower((string) $cell)));
                foreach ($patterns as $key => $pattern) {
                    if ($columns[$key] === null && $label !== '' && preg_match($pattern, $label)) {
                        $columns[$key] = $col;
                        break;
                    }
                }
            }
            if ($columns['name'] !== null || $columns['last'] !== null || $columns['first'] !== null) {
                return [$index + 1, $columns];
            }
        }

        return [0, ['number' => 0, 'name' => 1, 'first' => null, 'last' => null, 'middle' => null]];
    }

    /** Full name as "Last, First Middle" when the list splits name parts into columns. */
    private static function rowName(array $row, array $columns): string
    {
        $cell = fn (?int $col) => $col === null ? '' : trim((string) ($row[$col] ?? ''));
        $name = $cell($columns['name']);
        if ($name === '') {
            $given = trim($cell($columns['first']) . ' ' . $cell($columns['middle']));
            $last = $cell($columns['last']);
            $name = $last !== '' && $given !== '' ? "{$last}, {$given}" : $last . $given;
        }

        return trim(preg_replace('/\s+/u', ' ', $name));
    }

    /**
     * Returns a callback giving a student ID for a row without one: an existing student of
     * the same name in this program/section keeps theirs, otherwise e.g. "BSITF1-001".
     */
    private static function temporaryIdGenerator(Examination $examination): \Closure
    {
        $prefix = substr(strtoupper(preg_replace('/[^A-Za-z0-9]/', '', $examination->program . $examination->section)), 0, 40) ?: 'STUDENT';
        $taken = Student::query()->where('student_number', 'like', "{$prefix}-%")->pluck('student_number')->flip();
        $sequence = 0;

        return function (string $name) use ($examination, $prefix, $taken, &$sequence): string {
            $existing = Student::query()
                ->where('program', $examination->program)
                ->where('section', $examination->section)
                ->whereRaw('LOWER(name) = ?', [mb_strtolower($name)])
                ->value('student_number');
            if ($existing) {
                return $existing;
            }
            do {
                $number = sprintf('%s-%03d', $prefix, ++$sequence);
            } while ($taken->has($number));

            return $number;
        };
    }

    public function destroy(Examination $examination, Student $student): JsonResponse
    {
        $this->authorizeOwner($examination);
        abort_unless($examination->students()->whereKey($student->id)->exists(), 404, 'Student is not in this class.');

        if ($examination->papers()->where('student_id', $student->id)->exists()) {
            abort(409, 'Students with an uploaded paper cannot be removed.');
        }

        $examination->students()->detach($student->id);
        AuditLogger::log('examination.student_removed', $examination, "Removed {$student->student_number} from {$examination->title}");

        return $this->ok('Student removed from the class list.');
    }

    /** Enroll a student (creating the record if needed). Returns null if already enrolled. */
    public static function enroll(Examination $examination, string $number, string $name): ?Student
    {
        // Student numbers are unique; an existing record keeps its name.
        $student = Student::firstOrCreate(
            ['student_number' => $number],
            ['name' => $name, 'program' => $examination->program, 'year_level' => $examination->year_level, 'section' => $examination->section]
        );

        if ($examination->students()->whereKey($student->id)->exists()) {
            return null;
        }

        $examination->students()->attach($student->id);

        return $student;
    }
}
