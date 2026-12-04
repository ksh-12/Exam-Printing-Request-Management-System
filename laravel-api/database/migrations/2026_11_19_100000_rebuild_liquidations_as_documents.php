<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Restructure liquidations into per-request liquidation documents
 * (draft → submitted → approved/returned) backed by entry lines:
 * collections (faculty payments) and expenses (printing costs).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::dropIfExists('liquidations');

        Schema::create('liquidations', function (Blueprint $table) {
            $table->id();
            $table->string('liquidation_number')->unique();
            $table->foreignId('exam_printing_request_id')->constrained('exam_printing_requests')->cascadeOnDelete();
            $table->string('status')->default('draft'); // draft | submitted | approved | returned
            $table->text('remarks')->nullable();
            $table->text('return_reason')->nullable();
            $table->foreignId('prepared_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('submitted_at')->nullable();
            $table->timestamp('approved_at')->nullable();
            $table->timestamps();
        });

        Schema::create('liquidation_entries', function (Blueprint $table) {
            $table->id();
            $table->foreignId('liquidation_id')->constrained('liquidations')->cascadeOnDelete();
            $table->string('type'); // collection | expense
            $table->decimal('amount', 10, 2);
            $table->string('payment_method')->nullable(); // cash | gcash | bank_transfer | other
            $table->string('category')->nullable(); // expense: supplies | labor | utilities | other
            $table->string('reference_no')->nullable();
            $table->text('description')->nullable();
            $table->date('entry_date');
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('liquidation_entries');
        Schema::dropIfExists('liquidations');
    }
};
