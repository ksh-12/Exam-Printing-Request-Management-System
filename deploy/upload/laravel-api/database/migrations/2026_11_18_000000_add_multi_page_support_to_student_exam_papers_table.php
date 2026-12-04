<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Multi-page papers: `source_files` lists every uploaded file of the paper
 * ([{path, name, mime}]), `page_images` holds the rendered preview of each
 * scanned page so reviewers can see written answers, not just the sheet.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasColumn('student_exam_papers', 'source_files')) {
            Schema::table('student_exam_papers', function (Blueprint $table) {
                $table->json('source_files')->nullable()->after('path');
            });
        }
        if (!Schema::hasColumn('student_exam_papers', 'page_images')) {
            Schema::table('student_exam_papers', function (Blueprint $table) {
                $table->json('page_images')->nullable()->after('processed_image_path');
            });
        }
    }

    public function down(): void
    {
        Schema::table('student_exam_papers', function (Blueprint $table) {
            $table->dropColumn(array_filter([
                Schema::hasColumn('student_exam_papers', 'source_files') ? 'source_files' : null,
                Schema::hasColumn('student_exam_papers', 'page_images') ? 'page_images' : null,
            ]));
        });
    }
};
