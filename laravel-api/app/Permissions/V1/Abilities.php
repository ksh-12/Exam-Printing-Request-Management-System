<?php

namespace App\Permissions\V1;

class Abilities
{
    public const CREATE_OWN_REQUEST = 'exam-request:create-own';
    public const UPDATE_OWN_REQUEST = 'exam-request:update-own';
    public const DELETE_OWN_REQUEST = 'exam-request:delete-own';

    public const VIEW_ALL_REQUESTS = 'exam-request:view-all';
    public const MANAGE_PRINTING = 'exam-request:manage-printing';
    public const MANAGE_USERS = 'user:manage';

    public const REVIEW_REQUESTS = 'exam-request:review';
    public const APPROVE_REQUESTS = 'exam-request:approve';
    public const MANAGE_RATES = 'print-rate:manage';
    public const VIEW_REPORTS = 'report:view';
    public const VIEW_AUDIT_LOGS = 'audit-log:view';
    public const MANAGE_SETTINGS = 'setting:manage';
    public const MANAGE_OWN_EXAMS = 'exam:manage-own';

    public static function getAbilities(string $role): array
    {
        return match ($role) {
            'faculty' => [
                self::CREATE_OWN_REQUEST,
                self::UPDATE_OWN_REQUEST,
                self::DELETE_OWN_REQUEST,
                self::MANAGE_OWN_EXAMS,
            ],

            // Staff may approve/reject the same as Admin (Business Center policy).
            'staff' => [
                self::VIEW_ALL_REQUESTS,
                self::MANAGE_PRINTING,
                self::REVIEW_REQUESTS,
                self::APPROVE_REQUESTS,
                self::VIEW_REPORTS,
            ],

            // Admin is read-only for the request workflow — staff handles
            // review, approval, and printing operations.
            'admin' => [
                self::VIEW_ALL_REQUESTS,
                self::MANAGE_USERS,
                self::MANAGE_RATES,
                self::VIEW_REPORTS,
                self::VIEW_AUDIT_LOGS,
                self::MANAGE_SETTINGS,
            ],

            default => [],
        };
    }
}
