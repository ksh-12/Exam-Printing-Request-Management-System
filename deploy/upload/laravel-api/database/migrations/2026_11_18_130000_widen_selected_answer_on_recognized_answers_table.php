<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The corrected/selected answer can be extracted write-in text, not only a
 * single bubble letter.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('recognized_answers', function (Blueprint $table) {
            $table->string('selected_answer', 500)->nullable()->change();
        });
    }

    public function down(): void
    {
        Schema::table('recognized_answers', function (Blueprint $table) {
            $table->string('selected_answer', 1)->nullable()->change();
        });
    }
};
