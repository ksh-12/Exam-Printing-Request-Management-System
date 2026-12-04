<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::table('exam_printing_requests', function (Blueprint $table) {
            $table->string('request_number', 30)->nullable()->unique()->after('id');
            $table->text('additional_instructions')->nullable()->after('remarks');
            $table->json('cost_breakdown')->nullable()->after('estimated_cost');
            $table->timestamp('submitted_at')->nullable()->after('status');
            $table->timestamp('released_at')->nullable()->after('completed_at');

            $table->index('status');
            $table->index(['user_id', 'status']);
            $table->index('exam_date');
        });

        // Backfill readable request numbers for existing requests.
        DB::table('exam_printing_requests')
            ->whereNull('request_number')
            ->orderBy('id')
            ->chunkById(500, function ($rows) {
                foreach ($rows as $row) {
                    DB::table('exam_printing_requests')
                        ->where('id', $row->id)
                        ->update([
                            'request_number' => sprintf('EPR-%s-%06d', substr((string) $row->created_at, 0, 4) ?: date('Y'), $row->id),
                        ]);
                }
            });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('exam_printing_requests', function (Blueprint $table) {
            $table->dropUnique(['request_number']);
            $table->dropIndex(['status']);
            $table->dropIndex(['user_id', 'status']);
            $table->dropIndex(['exam_date']);
            $table->dropColumn([
                'request_number',
                'additional_instructions',
                'cost_breakdown',
                'submitted_at',
                'released_at',
            ]);
        });
    }
};
