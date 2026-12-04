<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('exam_printing_requests', function (Blueprint $table) {
            $table->timestamp('archived_at')->nullable()->after('released_at');
        });
    }

    public function down(): void
    {
        Schema::table('exam_printing_requests', function (Blueprint $table) {
            $table->dropColumn('archived_at');
        });
    }
};
