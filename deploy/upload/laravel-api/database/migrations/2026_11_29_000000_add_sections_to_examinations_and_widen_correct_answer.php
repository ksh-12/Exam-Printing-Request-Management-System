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
        Schema::table('examinations', function (Blueprint $table) {
            // Per-part structure: [{title, type, items, points}] describing the
            // question ranges and section types (multiple_choice, true_false,
            // matching, identification, enumeration).
            $table->json('sections')->nullable()->after('choices');
        });

        Schema::table('answer_keys', function (Blueprint $table) {
            // Identification/Enumeration keys store answer text, not a letter.
            $table->string('correct_answer', 255)->change();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('examinations', function (Blueprint $table) {
            $table->dropColumn('sections');
        });

        Schema::table('answer_keys', function (Blueprint $table) {
            $table->string('correct_answer', 1)->change();
        });
    }
};
