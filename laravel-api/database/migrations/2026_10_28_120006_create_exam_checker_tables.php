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
        Schema::create('examinations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->restrictOnDelete();
            $table->foreignId('exam_printing_request_id')->nullable()->constrained('exam_printing_requests')->nullOnDelete();
            $table->string('title');
            $table->string('subject');
            $table->string('exam_type', 50);
            $table->string('program', 100);
            $table->string('year_level', 50);
            $table->string('section', 50);
            $table->date('exam_date')->nullable();
            $table->unsignedSmallInteger('question_count');
            $table->json('choices');
            $table->decimal('default_points', 8, 2)->default(1);
            $table->timestamps();

            $table->index(['user_id', 'created_at']);
        });

        Schema::create('students', function (Blueprint $table) {
            $table->id();
            $table->string('student_number', 50)->unique();
            $table->string('name');
            $table->string('program', 100)->nullable();
            $table->string('year_level', 50)->nullable();
            $table->string('section', 50)->nullable();
            $table->timestamps();
        });

        Schema::create('examination_student', function (Blueprint $table) {
            $table->id();
            $table->foreignId('examination_id')->constrained('examinations')->cascadeOnDelete();
            $table->foreignId('student_id')->constrained('students')->restrictOnDelete();
            $table->timestamps();

            $table->unique(['examination_id', 'student_id']);
        });

        Schema::create('answer_keys', function (Blueprint $table) {
            $table->id();
            $table->foreignId('examination_id')->constrained('examinations')->cascadeOnDelete();
            $table->unsignedSmallInteger('question_number');
            $table->string('correct_answer', 1);
            $table->decimal('points', 8, 2)->default(1);
            $table->timestamps();

            $table->unique(['examination_id', 'question_number']);
        });

        Schema::create('student_exam_papers', function (Blueprint $table) {
            $table->id();
            $table->foreignId('examination_id')->constrained('examinations')->cascadeOnDelete();
            $table->foreignId('student_id')->constrained('students')->restrictOnDelete();
            $table->foreignId('uploaded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('original_name');
            $table->string('path');
            $table->string('disk', 30)->default('local');
            $table->string('mime_type', 100)->nullable();
            $table->unsignedBigInteger('size')->default(0);
            $table->string('processed_image_path')->nullable();
            // uploaded | processing | processed | needs_review | draft | finalized | failed
            $table->string('status', 30)->default('uploaded');
            $table->text('processing_message')->nullable();
            $table->decimal('quality_score', 5, 4)->nullable();
            $table->json('omr_details')->nullable();
            $table->timestamp('processed_at')->nullable();
            $table->timestamps();

            $table->unique(['examination_id', 'student_id']);
            $table->index(['examination_id', 'status']);
        });

        Schema::create('recognized_answers', function (Blueprint $table) {
            $table->id();
            $table->foreignId('student_exam_paper_id')->constrained('student_exam_papers')->cascadeOnDelete();
            $table->unsignedSmallInteger('question_number');
            $table->string('detected_answer', 1)->nullable();
            $table->string('selected_answer', 1)->nullable();
            // answered | blank | multiple | uncertain
            $table->string('status', 20);
            $table->decimal('confidence', 5, 4)->nullable();
            $table->json('fill_ratios')->nullable();
            $table->boolean('is_corrected')->default(false);
            $table->foreignId('corrected_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('corrected_at')->nullable();
            $table->timestamps();

            $table->unique(['student_exam_paper_id', 'question_number']);
        });

        Schema::create('exam_results', function (Blueprint $table) {
            $table->id();
            $table->foreignId('student_exam_paper_id')->unique()->constrained('student_exam_papers')->cascadeOnDelete();
            $table->foreignId('examination_id')->constrained('examinations')->cascadeOnDelete();
            $table->foreignId('student_id')->constrained('students')->restrictOnDelete();
            $table->unsignedSmallInteger('correct_count')->default(0);
            $table->unsignedSmallInteger('incorrect_count')->default(0);
            $table->unsignedSmallInteger('unanswered_count')->default(0);
            $table->decimal('score', 8, 2)->default(0);
            $table->decimal('total_points', 8, 2)->default(0);
            $table->decimal('percentage', 5, 2)->default(0);
            // pending | needs_review | draft | finalized
            $table->string('review_status', 20)->default('pending');
            $table->timestamp('checked_at')->nullable();
            $table->timestamp('finalized_at')->nullable();
            $table->foreignId('finalized_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['examination_id', 'review_status']);
        });

        Schema::create('exam_result_histories', function (Blueprint $table) {
            $table->id();
            $table->foreignId('exam_result_id')->constrained('exam_results')->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('action', 50);
            $table->decimal('old_score', 8, 2)->nullable();
            $table->decimal('new_score', 8, 2)->nullable();
            $table->json('details')->nullable();
            $table->text('reason')->nullable();
            $table->timestamp('created_at')->useCurrent();

            $table->index(['exam_result_id', 'created_at']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('exam_result_histories');
        Schema::dropIfExists('exam_results');
        Schema::dropIfExists('recognized_answers');
        Schema::dropIfExists('student_exam_papers');
        Schema::dropIfExists('answer_keys');
        Schema::dropIfExists('examination_student');
        Schema::dropIfExists('students');
        Schema::dropIfExists('examinations');
    }
};
