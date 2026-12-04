<?php

namespace Database\Seeders;

use App\Models\User;
use App\Models\ExamPrintingRequest;
use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    use WithoutModelEvents;

    /**
     * Seed the application's database.
     */
    public function run(): void
    {
        // Create 10 sample users
        $users = User::factory(10)->create();

        // Create 100 sample exam printing requests
        // using the existing users
        ExamPrintingRequest::factory(100)
            ->recycle($users)
            ->create();
    }
}
