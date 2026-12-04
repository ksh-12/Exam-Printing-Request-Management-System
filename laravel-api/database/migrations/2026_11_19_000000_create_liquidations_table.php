<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Payment collections and expenses tracked by the Business Center.
 * Collections are tied to exam printing requests (faculty payments);
 * expenses are operating costs (supplies, labor, utilities).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('liquidations', function (Blueprint $table) {
            $table->id();
            $table->string('type'); // collection | expense
            $table->foreignId('exam_printing_request_id')->nullable()->constrained('exam_printing_requests')->nullOnDelete();
            $table->foreignId('paid_by')->nullable()->constrained('users')->nullOnDelete();
            $table->decimal('amount', 10, 2);
            $table->string('payment_method')->nullable(); // cash | gcash | bank_transfer | other
            $table->string('category')->nullable(); // expense: supplies | labor | utilities | other
            $table->string('reference_no')->nullable();
            $table->text('description')->nullable();
            $table->string('status')->default('pending'); // pending | recorded | void
            $table->text('remarks')->nullable();
            $table->foreignId('recorded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->date('transaction_date');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('liquidations');
    }
};
