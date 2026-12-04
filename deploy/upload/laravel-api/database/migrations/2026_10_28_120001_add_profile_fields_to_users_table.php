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
        Schema::table('users', function (Blueprint $table) {
            $table->boolean('is_active')->default(true)->after('role');
            $table->string('employee_id')->nullable()->after('is_active');
            $table->string('department')->nullable()->after('employee_id');
            $table->string('phone', 30)->nullable()->after('department');
            $table->timestamp('last_login_at')->nullable()->after('phone');

            $table->index('role');
            $table->index('is_active');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropIndex(['role']);
            $table->dropIndex(['is_active']);
            $table->dropColumn([
                'is_active',
                'employee_id',
                'department',
                'phone',
                'last_login_at',
            ]);
        });
    }
};
