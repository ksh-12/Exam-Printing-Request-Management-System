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
        Schema::table('exam_printing_requests', function (Blueprint $table) {
            $table->string('printing_sides')
                ->default('single_sided');

            $table->text('remarks')->nullable();

            $table->foreignId('approved_by')
                ->nullable()
                ->constrained('users')
                ->nullOnDelete();

            $table->timestamp('approved_at')->nullable();
            $table->timestamp('completed_at')->nullable();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('exam_printing_requests', function (Blueprint $table) {
        $table->dropForeign(['approved_by']);

        $table->dropColumn([
            'printing_sides',
            'remarks',
            'approved_by',
            'approved_at',
            'completed_at',
        ]);
    });
    }
};
