<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\AuditLog;
use App\Models\ExamPrintingRequest;
use App\Models\PrintRequestStatusHistory;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * @group Audit Logs
 */
class AuditLogController extends APIController
{
    public function index(Request $request): JsonResponse
    {
        if (!$this->isAble('view-audit-logs', AuditLog::class)) {
            return $this->notAuthorized('Only administrators can view audit logs.');
        }

        $query = AuditLog::query()->with('user:id,name,email')->latest('id');

        if ($request->filled('action')) {
            $query->where('action', 'like', $request->query('action') . '.%');
        }

        if ($request->filled('from')) {
            $query->whereDate('created_at', '>=', $request->query('from'));
        }
        if ($request->filled('to')) {
            $query->whereDate('created_at', '<=', $request->query('to'));
        }

        if ($request->filled('search')) {
            $term = '%' . $request->query('search') . '%';
            $query->where(fn (Builder $q) => $q->where('description', 'like', $term)
                ->orWhere('action', 'like', $term)
                ->orWhereHas('user', fn (Builder $u) => $u->where('name', 'like', $term)->orWhere('email', 'like', $term)));
        }

        $perPage = min(100, max(1, (int) $request->query('per_page', 10)));
        $page = $query->paginate($perPage)->withQueryString();

        return response()->json([
            'data' => $page->getCollection()->map(fn (AuditLog $log) => [
                'id' => (string) $log->id,
                'user' => $log->user?->name,
                'action' => $log->action,
                'auditableType' => $log->auditable_type,
                'auditableId' => $log->auditable_id ? (string) $log->auditable_id : null,
                'description' => $log->description,
                'oldValues' => $log->old_values,
                'newValues' => $log->new_values,
                'ipAddress' => $log->ip_address,
                'createdAt' => $log->created_at,
            ])->values(),
            'meta' => $this->meta($page),
        ]);
    }

    /**
     * Status-change trail for a single printing request, looked up by its
     * request number (e.g. EPR-2026-000261). Administrators only.
     */
    public function trail(Request $request): JsonResponse
    {
        if (!$this->isAble('view-audit-logs', AuditLog::class)) {
            return $this->notAuthorized('Only administrators can view audit logs.');
        }

        $code = trim((string) $request->query('code', ''));

        // No code → the full audit trail: every status change across all
        // printing requests, newest first, paginated.
        if ($code === '') {
            $perPage = min(100, max(1, (int) $request->query('per_page', 10)));
            $page = PrintRequestStatusHistory::query()
                ->with(['request:id,request_number,subject', 'changer:id,name,role'])
                ->latest('id')
                ->paginate($perPage)
                ->withQueryString();

            return response()->json([
                'data' => $page->getCollection()->map(fn ($h) => [
                    'id' => (string) $h->id,
                    'requestNumber' => $h->request?->request_number,
                    'subject' => $h->request?->subject,
                    'action' => self::trailAction((string) $h->to_status),
                    'fromStatus' => $h->from_status,
                    'toStatus' => $h->to_status,
                    'performedBy' => $h->changer?->name ?? 'System',
                    'performedByRole' => $h->changer?->role,
                    'remarks' => $h->remarks,
                    'createdAt' => $h->created_at,
                ])->values(),
                'meta' => $this->meta($page),
            ]);
        }

        $printRequest = ExamPrintingRequest::with(['statusHistories.changer', 'user'])
            ->where('request_number', $code)
            ->first();

        if (!$printRequest) {
            return response()->json(['message' => "No printing request found for {$code}."], 404);
        }

        return response()->json([
            'data' => [
                'requestNumber' => $printRequest->request_number,
                'subject' => $printRequest->subject,
                'examType' => $printRequest->exam_type,
                'facultyName' => $printRequest->user?->name,
                'status' => $printRequest->status,
                'history' => $printRequest->statusHistories->sortBy('id')->values()->map(fn ($h) => [
                    'id' => (string) $h->id,
                    'action' => self::trailAction((string) $h->to_status),
                    'fromStatus' => $h->from_status,
                    'toStatus' => $h->to_status,
                    'performedBy' => $h->changer?->name ?? 'System',
                    'performedByRole' => $h->changer?->role,
                    'remarks' => $h->remarks,
                    'createdAt' => $h->created_at,
                ]),
            ],
        ]);
    }

    private static function trailAction(string $toStatus): string
    {
        return match ($toStatus) {
            'draft' => 'Saved as Draft',
            'submitted' => 'Request Submitted',
            'under_review' => 'Under Review',
            'returned_for_revision' => 'Returned for Correction',
            'approved' => 'Request Approved',
            'rejected' => 'Request Rejected',
            'queued' => 'Queued for Printing',
            'printing' => 'Printing Started',
            'on_hold' => 'Printing On Hold',
            'completed' => 'Request Completed',
            'ready_for_pickup' => 'Ready for Pickup',
            'released' => 'Released / Claimed',
            'cancelled' => 'Request Cancelled',
            default => ucwords(str_replace('_', ' ', $toStatus)),
        };
    }
}
