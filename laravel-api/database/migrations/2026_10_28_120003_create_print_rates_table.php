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
        Schema::create('print_rates', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('paper_size', 100);
            $table->string('paper_type', 100);
            $table->string('printing_mode', 100);
            $table->string('printing_sides', 30);
            // per_page: each printed page (impression); per_sheet: each physical sheet.
            $table->string('pricing_unit', 20)->default('per_page');
            $table->decimal('rate_per_unit', 10, 2);
            $table->boolean('is_active')->default(true);
            $table->date('effective_from')->nullable();
            $table->date('effective_to')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(
                ['paper_size', 'paper_type', 'printing_mode', 'printing_sides', 'is_active'],
                'print_rates_lookup_index'
            );
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('print_rates');
    }
};
