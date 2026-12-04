<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Class blocks assigned to a faculty account: [{program, yearLevel, section}].
 * They feed the Program / Year Level / Section dropdowns on the request and
 * checking-record forms.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->json('assigned_classes')->nullable()->after('assigned_subjects');
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('assigned_classes');
        });
    }
};
