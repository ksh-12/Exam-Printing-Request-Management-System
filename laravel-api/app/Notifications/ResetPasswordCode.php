<?php

namespace App\Notifications;

use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * Emails the password reset token as a code that is entered in the mobile/web app.
 */
class ResetPasswordCode extends Notification
{
    public function __construct(private readonly string $token)
    {
    }

    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $minutes = config('auth.passwords.users.expire', 60);

        return (new MailMessage)
            ->subject('Password reset code — Exam Printing Request System')
            ->line('You requested a password reset for your account.')
            ->line('Enter this reset code in the app:')
            ->line($this->token)
            ->line("The code expires in {$minutes} minutes. If you did not request a reset, ignore this email.");
    }
}
