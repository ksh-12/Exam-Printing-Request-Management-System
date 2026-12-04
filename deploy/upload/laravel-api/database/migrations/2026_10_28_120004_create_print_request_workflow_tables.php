<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::create('print_files', function (Blueprint $table) {
            $table->id();
            $table->foreignId('exam_printing_request_id')->constrained('exam_printing_requests')->cascadeOnDelete();
            // questionnaire | answer_key
            $table->string('file_type', 30);
            $table->string('original_name');
            $table->string('path');
            $table->string('disk', 30)->default('local');
            $table->string('mime_type', 100)->nullable();
            $table->unsignedBigInteger('size')->default(0);
            $table->unsignedInteger('version')->default(1);
            $table->foreignId('uploaded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['exam_printing_request_id', 'file_type']);
        });

        Schema::create('print_request_status_histories', function (Blueprint $table) {
            $table->id();
            $table->foreignId('exam_printing_request_id')->constrained('exam_printing_requests')->cascadeOnDelete();
            $table->string('from_status')->nullable();
            $table->string('to_status');
            $table->foreignId('changed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->text('remarks')->nullable();
            $table->timestamp('created_at')->useCurrent();

            $table->index(['exam_printing_request_id', 'created_at'], 'print_status_history_request_index');
        });

        Schema::create('print_document_reviews', function (Blueprint $table) {
            $table->id();
            $table->foreignId('exam_printing_request_id')->constrained('exam_printing_requests')->cascadeOnDelete();
            $table->foreignId('reviewer_id')->nullable()->constrained('users')->nullOnDelete();
            $table->boolean('questionnaire_complete')->default(false);
            $table->boolean('answer_key_complete')->default(false);
            $table->boolean('specifications_verified')->default(false);
            // recommend_approval | recommend_rejection | revision_required
            $table->string('recommendation', 40);
            $table->text('remarks')->nullable();
            $table->timestamp('reviewed_at')->nullable();
            $table->timestamps();

            $table->index('exam_printing_request_id');
        });

        Schema::create('request_approvals', function (Blueprint $table) {
            $table->id();
            $table->foreignId('exam_printing_request_id')->constrained('exam_printing_requests')->cascadeOnDelete();
            $table->foreignId('approver_id')->nullable()->constrained('users')->nullOnDelete();
            // approved | rejected
            $table->string('decision', 20);
            $table->text('remarks')->nullable();
            $table->timestamp('decided_at')->nullable();
            $table->timestamps();

            $table->index('exam_printing_request_id');
        });

        Schema::create('printing_jobs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('exam_printing_request_id')->unique()->constrained('exam_printing_requests')->cascadeOnDelete();
            $table->foreignId('assigned_to')->nullable()->constrained('users')->nullOnDelete();
            $table->unsignedInteger('queue_position')->nullable();
            // queued | printing | on_hold | completed | released
            $table->string('status', 30)->default('queued');
            $table->timestamp('started_at')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamp('released_at')->nullable();
            $table->string('released_to')->nullable();
            $table->foreignId('released_by')->nullable()->constrained('users')->nullOnDelete();
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index(['status', 'queue_position']);
        });

        Schema::create('printing_issues', function (Blueprint $table) {
            $table->id();
            $table->foreignId('printing_job_id')->constrained('printing_jobs')->cascadeOnDelete();
            $table->foreignId('reported_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('issue_type', 40);
            $table->text('description');
            // open | resolved
            $table->string('status', 20)->default('open');
            $table->text('resolution')->nullable();
            $table->foreignId('resolved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('resolved_at')->nullable();
            $table->timestamps();

            $table->index(['printing_job_id', 'status']);
            $table->index('status');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('printing_issues');
        Schema::dropIfExists('printing_jobs');
        Schema::dropIfExists('request_approvals');
        Schema::dropIfExists('print_document_reviews');
        Schema::dropIfExists('print_request_status_histories');
        Schema::dropIfExists('print_files');
    }
};
