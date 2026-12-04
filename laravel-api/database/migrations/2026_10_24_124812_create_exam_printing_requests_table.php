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
        Schema::create('exam_printing_requests', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')
            ->constrained()
            ->cascadeOnDelete();
            $table->string('exam_type');
            $table->string('exam_title');
            $table->string('subject');
            $table->string('program');
            $table->string('year_level');
            $table->string('section');
            $table->date('exam_date');
            $table->unsignedInteger('pages');
            $table->unsignedInteger('copies');
            $table->string('paper_size');
            $table->string('paper_type');
            $table->string('printing_mode');
            $table->string('layout');
            $table->string('questionnaire_path')->nullable();
            $table->string('answer_key_path')->nullable();
            $table->decimal('estimated_cost', 10, 2)->nullable();
            $table->string('status')->default('draft');
            $table->timestamps();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('exam_printing_requests');
    }
};
