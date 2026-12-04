<?php

namespace App\Jobs;

use App\Models\StudentExamPaper;
use App\Services\PaperRecognizer;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

/**
 * Runs OMR recognition for one uploaded paper. Dispatched after the HTTP
 * response so uploads return immediately; the app polls the paper status.
 */
class ProcessStudentPaper implements ShouldQueue
{
    use Queueable;

    public int $tries = 1;
    public int $timeout = 120;

    public function __construct(public readonly int $paperId)
    {
    }

    public function handle(PaperRecognizer $recognizer): void
    {
        $paper = StudentExamPaper::find($this->paperId);
        if ($paper) {
            $recognizer->run($paper);
        }
    }
}
