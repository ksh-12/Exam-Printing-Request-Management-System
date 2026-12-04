<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Write-in items on machine-generated sheets can carry extracted text, so the
 * detected answer needs more than a single bubble letter.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('recognized_answers', function (Blueprint $table) {
            $table->string('detected_answer', 500)->nullable()->change();
        });
    }

    public function down(): void
    {
        Schema::table('recognized_answers', function (Blueprint $table) {
            $table->string('detected_answer', 1)->nullable()->change();
        });
    }
};
