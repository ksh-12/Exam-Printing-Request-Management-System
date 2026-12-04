<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Student ID read from the answer sheet's QR code by the OMR service.
 * Guarded because the column was already added to some existing databases.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasColumn('student_exam_papers', 'detected_student_number')) {
            Schema::table('student_exam_papers', function (Blueprint $table) {
                $table->string('detected_student_number', 50)->nullable()->after('student_id');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('student_exam_papers', 'detected_student_number')) {
            Schema::table('student_exam_papers', function (Blueprint $table) {
                $table->dropColumn('detected_student_number');
            });
        }
    }
};
