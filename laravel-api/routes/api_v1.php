<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use App\Http\Controllers\Api\V1\ExamPrintingRequestController;
use App\Http\Controllers\Api\V1\FacultyExamPrintingRequestsController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\FacultyController;
use App\Http\Controllers\Api\V1\UserController;
use App\Http\Controllers\Api\V1\AuditLogController;
use App\Http\Controllers\Api\V1\DashboardController;
use App\Http\Controllers\Api\V1\ExaminationController;
use App\Http\Controllers\Api\V1\ExamStudentController;
use App\Http\Controllers\Api\V1\StudentExamPaperController;
use App\Http\Controllers\Api\V1\NotificationController;
use App\Http\Controllers\Api\V1\LiquidationController;
use App\Http\Controllers\Api\V1\PrintingIssueController;
use App\Http\Controllers\Api\V1\PrintingJobController;
use App\Http\Controllers\Api\V1\PrintRateController;
use App\Http\Controllers\Api\V1\PrintRequestWorkflowController;
use App\Http\Controllers\Api\V1\ReportController;
use App\Http\Controllers\Api\V1\SystemSettingController;
use App\Models\SystemSetting;

// Public Routes (rate limited against brute force)
Route::prefix('auth')->middleware('throttle:auth')->group(function () {
    Route::post('/register', [AuthController::class, 'register']);
    Route::post('/login', [AuthController::class, 'login']);
    Route::post('/forgot-password', [AuthController::class, 'forgotPassword']);
    Route::post('/reset-password', [AuthController::class, 'resetPassword']);
});

// Public Health Check
Route::get('/health', function () {
    return response()->json([
        'success' => true,
        'message' => 'Exam Printing Request API is running',
        'data' => [
            'system' => 'Exam Printing Request Management System with Exam Checker',
            'version' => '1.0'
        ]
    ]);
});

// OMR tunnel self-registration: the machine running the OMR service posts
// its current Cloudflare tunnel URL here (quick tunnels get a new URL on
// every restart). Guarded by the shared OMR token, not a user session.
Route::post('/omr-tunnel', function (Request $request) {
    abort_unless(
        config('services.omr.token')
            && hash_equals((string) config('services.omr.token'), (string) $request->header('X-OMR-Token')),
        401
    );
    $data = $request->validate([
        'url' => ['required', 'url', 'max:200', 'regex:~^https://[a-z0-9-]+(\.[a-z0-9-]+)*\.(trycloudflare\.com|cfargotunnel\.com|ngrok-free\.dev|ngrok-free\.app|ngrok\.dev|ngrok\.app|ngrok\.io)$~i'],
    ]);
    $url = rtrim($data['url'], '/');
    SystemSetting::updateOrCreate(['key' => 'omr_service_url'], ['value' => $url]);

    return response()->json(['success' => true, 'url' => $url]);
})->middleware('throttle:10,1');

// Protected Routes - JWT Authentication (active accounts only)
Route::middleware(['auth:api', 'active', 'throttle:api'])->group(function () {

    Route::prefix('auth')->group(function () {
        Route::get('/me', [AuthController::class, 'me']);
        Route::post('/refresh', [AuthController::class, 'refresh']);
        Route::post('/logout', [AuthController::class, 'logout']);
        Route::patch('/profile', [AuthController::class, 'updateProfile']);
        Route::post('/avatar', [AuthController::class, 'uploadAvatar']);
        Route::delete('/avatar', [AuthController::class, 'removeAvatar']);
        Route::get('/avatar/{user}', [AuthController::class, 'avatar'])->whereNumber('user');
        Route::put('/password', [AuthController::class, 'changePassword']);
    });

    Route::get('/user', function (Request $request) {
        return $request->user();
    });

    Route::get('/dashboard', DashboardController::class);

   Route::apiResource(
        'exam-printing-requests',
        ExamPrintingRequestController::class
    )->only(['index', 'show', 'store', 'destroy']);

    Route::put(
        'exam-printing-requests/{exam_printing_request}',
        [ExamPrintingRequestController::class, 'replace']
    );

    Route::patch(
        'exam-printing-requests/{exam_printing_request}',
        [ExamPrintingRequestController::class, 'update']
    );

    // Printing request workflow
    Route::post('print-cost-estimate', [PrintRequestWorkflowController::class, 'estimate']);
    Route::prefix('exam-printing-requests/{examPrintingRequest}')->group(function () {
        Route::post('submit', [PrintRequestWorkflowController::class, 'submit']);
        Route::post('withdraw', [PrintRequestWorkflowController::class, 'withdraw']);
        Route::post('start-review', [PrintRequestWorkflowController::class, 'startReview']);
        Route::post('reviews', [PrintRequestWorkflowController::class, 'review']);
        Route::post('decision', [PrintRequestWorkflowController::class, 'decide']);
        Route::get('files/{file}/download', [PrintRequestWorkflowController::class, 'download']);
        Route::post('archive', [ExamPrintingRequestController::class, 'archive']);
        Route::post('unarchive', [ExamPrintingRequestController::class, 'unarchive']);
    });

    // Printing rates
    Route::apiResource('print-rates', PrintRateController::class)->only(['index', 'store', 'update', 'destroy']);

    // Printing queue and issues
    Route::get('printing-jobs', [PrintingJobController::class, 'index']);
    Route::get('printing-jobs/{printingJob}', [PrintingJobController::class, 'show']);
    Route::post('printing-jobs/{printingJob}/status', [PrintingJobController::class, 'updateStatus']);
    Route::post('printing-jobs/{printingJob}/release', [PrintingJobController::class, 'release']);
    Route::post('printing-jobs/{printingJob}/issues', [PrintingJobController::class, 'reportIssue']);
    Route::post('printing-jobs/{printingJob}/notify', [PrintingJobController::class, 'notifyFaculty']);
    Route::get('printing-issues', [PrintingIssueController::class, 'index']);
    Route::post('printing-issues/{printingIssue}/resolve', [PrintingIssueController::class, 'resolve']);

    // Liquidation (per-request payment & expense documents)
    Route::get('liquidations', [LiquidationController::class, 'index']);
    Route::get('liquidations/summary', [LiquidationController::class, 'summary']);
    Route::get('liquidations/entries', [LiquidationController::class, 'entries']);
    Route::post('liquidations', [LiquidationController::class, 'store']);
    Route::get('liquidations/{liquidation}', [LiquidationController::class, 'show'])->whereNumber('liquidation');
    Route::patch('liquidations/{liquidation}', [LiquidationController::class, 'update'])->whereNumber('liquidation');
    Route::delete('liquidations/{liquidation}', [LiquidationController::class, 'destroy'])->whereNumber('liquidation');
    Route::post('liquidations/{liquidation}/entries', [LiquidationController::class, 'addEntry'])->whereNumber('liquidation');
    Route::delete('liquidations/{liquidation}/entries/{entry}', [LiquidationController::class, 'removeEntry'])->whereNumber(['liquidation', 'entry']);
    Route::post('liquidations/{liquidation}/submit', [LiquidationController::class, 'submit'])->whereNumber('liquidation');
    Route::post('liquidations/{liquidation}/approve', [LiquidationController::class, 'approve'])->whereNumber('liquidation');
    Route::post('liquidations/{liquidation}/return', [LiquidationController::class, 'sendBack'])->whereNumber('liquidation');

    // Notifications (scoped to the authenticated user)
    Route::get('notifications', [NotificationController::class, 'index']);
    Route::get('notifications/unread-count', [NotificationController::class, 'unreadCount']);
    Route::post('notifications/read-all', [NotificationController::class, 'markAllRead']);
    Route::patch('notifications/{id}/read', [NotificationController::class, 'markRead']);

    // Exam Checker (owner faculty only)
    Route::post('examinations/parse-answer-key', [ExaminationController::class, 'parseAnswerKey']);
    Route::apiResource('examinations', ExaminationController::class)->except(['update']);
    Route::patch('examinations/{examination}', [ExaminationController::class, 'update']);
    Route::prefix('examinations/{examination}')->group(function () {
        Route::get('answer-key', [ExaminationController::class, 'answerKey']);
        Route::put('answer-key', [ExaminationController::class, 'saveAnswerKey']);
        Route::get('answer-sheet', [ExaminationController::class, 'answerSheet']);
        Route::get('results', [ExaminationController::class, 'results']);
        Route::get('results/export', [ExaminationController::class, 'exportResults']);
        Route::get('students', [ExamStudentController::class, 'index']);
        Route::post('students', [ExamStudentController::class, 'store']);
        Route::post('students/import', [ExamStudentController::class, 'import']);
        Route::delete('students/{student}', [ExamStudentController::class, 'destroy']);
        Route::get('papers', [StudentExamPaperController::class, 'index']);
        Route::post('papers', [StudentExamPaperController::class, 'store']);
    });
    Route::prefix('student-exam-papers/{paper}')->group(function () {
        Route::get('/', [StudentExamPaperController::class, 'show']);
        Route::patch('/', [StudentExamPaperController::class, 'update']);
        Route::delete('/', [StudentExamPaperController::class, 'destroy']);
        Route::get('image', [StudentExamPaperController::class, 'image']);
        Route::post('process', [StudentExamPaperController::class, 'reprocess']);
        Route::patch('answers', [StudentExamPaperController::class, 'correct']);
        Route::post('save-draft', [StudentExamPaperController::class, 'saveDraft']);
        Route::post('finalize', [StudentExamPaperController::class, 'finalize']);
    });

    // Reports, audit logs, settings
    Route::get('reports/printing', [ReportController::class, 'printing']);
    Route::get('reports/checking-results', [ReportController::class, 'checkingResults']);
    Route::get('reports/printing/export', [ReportController::class, 'exportPrinting']);
    Route::get('reports/demand-forecast', [ReportController::class, 'demandForecast']);
    Route::get('audit-logs', [AuditLogController::class, 'index']);
    Route::get('audit-logs/trail', [AuditLogController::class, 'trail']);
    Route::get('settings', [SystemSettingController::class, 'index']);
    Route::put('settings', [SystemSettingController::class, 'update']);

    Route::apiResource(
        'faculty',
        FacultyController::class
    )->only(['index', 'show']);

    Route::apiResource(
        'faculty.exam-printing-requests',
        FacultyExamPrintingRequestsController::class
    )
    ->only(['index', 'store', 'show', 'destroy'])
    ->scoped();

    Route::put(
        'faculty/{faculty}/exam-printing-requests/{exam_printing_request}',
        [FacultyExamPrintingRequestsController::class, 'replace']
    )->scopeBindings();

    Route::patch(
        'faculty/{faculty}/exam-printing-requests/{exam_printing_request}',
        [FacultyExamPrintingRequestsController::class, 'update']
    )->scopeBindings();

    Route::apiResource(
        'users',
        UserController::class
    )->only(['index', 'store', 'show', 'destroy']);

    Route::put(
        'users/{user}',
        [UserController::class, 'replace']
    )->name('users.replace');

    Route::patch(
        'users/{user}',
        [UserController::class, 'update']
    )->name('users.update');

});
