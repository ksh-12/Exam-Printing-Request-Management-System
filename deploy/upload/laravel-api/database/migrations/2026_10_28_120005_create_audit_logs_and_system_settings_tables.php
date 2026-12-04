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
        Schema::create('audit_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('action', 100);
            $table->nullableMorphs('auditable');
            $table->json('old_values')->nullable();
            $table->json('new_values')->nullable();
            $table->string('description')->nullable();
            $table->string('ip_address', 45)->nullable();
            $table->string('user_agent', 500)->nullable();
            $table->timestamp('created_at')->useCurrent();

            $table->index(['action', 'created_at']);
            $table->index('created_at');
        });

        Schema::create('system_settings', function (Blueprint $table) {
            $table->id();
            $table->string('key', 100)->unique();
            $table->text('value')->nullable();
            $table->string('label');
            // string | number | boolean | text
            $table->string('type', 20)->default('string');
            $table->string('description')->nullable();
            $table->timestamps();
        });

        $now = now();
        DB::table('system_settings')->insert([
            ['key' => 'business_center_name', 'value' => 'Mindoro State University Business Center', 'label' => 'Business Center name', 'type' => 'string', 'description' => 'Shown on printed reports.', 'created_at' => $now, 'updated_at' => $now],
            ['key' => 'business_center_email', 'value' => '', 'label' => 'Business Center contact email', 'type' => 'string', 'description' => null, 'created_at' => $now, 'updated_at' => $now],
            ['key' => 'allow_faculty_registration', 'value' => '1', 'label' => 'Allow public Faculty registration', 'type' => 'boolean', 'description' => null, 'created_at' => $now, 'updated_at' => $now],
            ['key' => 'max_upload_mb', 'value' => '20', 'label' => 'Maximum upload size (MB)', 'type' => 'number', 'description' => 'Applies to questionnaires, answer keys, and scanned papers.', 'created_at' => $now, 'updated_at' => $now],
            ['key' => 'request_lead_time_days', 'value' => '3', 'label' => 'Minimum days between submission and exam date', 'type' => 'number', 'description' => 'Requests closer to the exam date are rejected on submission. Use 0 to disable.', 'created_at' => $now, 'updated_at' => $now],
            ['key' => 'omr_service_url', 'value' => 'http://127.0.0.1:8001', 'label' => 'OMR service URL', 'type' => 'string', 'description' => 'Python OpenCV answer sheet recognition service.', 'created_at' => $now, 'updated_at' => $now],
        ]);
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('system_settings');
        Schema::dropIfExists('audit_logs');
    }
};
