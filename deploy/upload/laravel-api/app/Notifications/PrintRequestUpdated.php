<?php

namespace App\Notifications;

use App\Models\ExamPrintingRequest;
use Illuminate\Notifications\Notification;

/**
 * Database notification about a printing request event.
 */
class PrintRequestUpdated extends Notification
{
    public function __construct(
        private readonly ExamPrintingRequest $request,
        private readonly string $event,
        private readonly string $title,
        private readonly string $message,
    ) {
    }

    public function via(object $notifiable): array
    {
        return ['database'];
    }

    public function databaseType(object $notifiable): string
    {
        return 'print_request.' . $this->event;
    }

    public function toArray(object $notifiable): array
    {
        return [
            'title' => $this->title,
            'message' => $this->message,
            'requestId' => $this->request->id,
            'requestNumber' => $this->request->request_number,
            'status' => $this->request->status,
        ];
    }
}
