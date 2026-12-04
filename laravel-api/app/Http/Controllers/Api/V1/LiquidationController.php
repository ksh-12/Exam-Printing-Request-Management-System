<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\ExamPrintingRequest as PrintRequest;
use App\Models\Liquidation;
use App\Models\LiquidationEntry;
use App\Models\PrintingJob;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * @group Liquidation
 *
 * Per-request liquidation documents: collection entries (faculty payments)
 * minus expense entries (printing costs) = balance to reconcile.
 * Workflow: draft → submitted → approved | returned.
 * Staff and admin manage records; faculty can view liquidations for their requests.
 */
class LiquidationController extends APIController
{
    private function canManage(): bool
    {
        return $this->isAble('manage-printing', PrintingJob::class);
    }

    /** Read access: staff manages, admin is view-only (view-printing gate). */
    private function canView(): bool
    {
        return $this->canManage() || $this->isAble('view-printing', PrintingJob::class);
    }

    /** Approval workflow: only admin approves or returns submitted liquidations. */
    private function canApprove(): bool
    {
        return auth('api')->user()?->role === 'admin';
    }

    private function scopeToUser($query, Request $request)
    {
        $user = $request->user('api');
        if ($user->role === 'faculty') {
            $query->whereHas('request', fn ($r) => $r->where('user_id', $user->id));
        }
        return $query;
    }

    private function authorizeView(Request $request, ?Liquidation $l = null): ?JsonResponse
    {
        $user = $request->user('api');
        if ($user->role === 'faculty') {
            if ($l && $l->request?->user_id !== $user->id) {
                return $this->notAuthorized('You are not authorized to view this record.');
            }
            return null;
        }
        return $this->canView() ? null : $this->notAuthorized('You are not authorized to view liquidation records.');
    }

    private function withTotals($query)
    {
        return $query
            ->withSum(['entries as collected' => fn ($q) => $q->where('type', LiquidationEntry::TYPE_COLLECTION)], 'amount')
            ->withSum(['entries as expenses' => fn ($q) => $q->where('type', LiquidationEntry::TYPE_EXPENSE)], 'amount');
    }

    public function index(Request $request): JsonResponse
    {
        if ($resp = $this->authorizeView($request)) {
            return $resp;
        }

        $query = Liquidation::query()->with('request.user', 'preparedBy', 'approvedBy')->latest();
        $this->scopeToUser($query, $request);
        $this->withTotals($query);

        if ($request->filled('status')) {
            $query->where('status', $request->query('status'));
        }
        if ($request->filled('period')) {
            $query->whereDate('created_at', '>=', match ($request->query('period')) {
                'today' => now()->toDateString(),
                'week' => now()->subWeek()->toDateString(),
                'month' => now()->subMonth()->toDateString(),
                default => '1970-01-01',
            });
        }
        if ($request->filled('search')) {
            $term = '%' . $request->query('search') . '%';
            $query->where(function ($q) use ($term) {
                $q->where('liquidation_number', 'like', $term)
                    ->orWhereHas('request', fn ($r) => $r->where('request_number', 'like', $term)->orWhere('subject', 'like', $term)
                        ->orWhereHas('user', fn ($u) => $u->where('name', 'like', $term)));
            });
        }

        $page = $query->paginate(min(100, max(1, (int) $request->query('per_page', 15))))->withQueryString();

        return response()->json([
            'data' => $page->getCollection()->map(fn (Liquidation $l) => [
                'type' => 'liquidation',
                'id' => (string) $l->id,
                'attributes' => self::transformAttributes($l),
            ])->values(),
            'meta' => $this->meta($page),
        ]);
    }

    public function summary(Request $request): JsonResponse
    {
        if ($resp = $this->authorizeView($request)) {
            return $resp;
        }

        $base = $this->scopeToUser(Liquidation::query(), $request);
        $entrySum = fn (string $type) => (float) LiquidationEntry::where('type', $type)
            ->whereIn('liquidation_id', (clone $base)->select('id'))
            ->sum('amount');

        $collected = $entrySum(LiquidationEntry::TYPE_COLLECTION);
        $expenses = $entrySum(LiquidationEntry::TYPE_EXPENSE);
        $byStatus = (clone $base)->selectRaw('status, COUNT(*) as total')->groupBy('status')->pluck('total', 'status');

        return $this->ok('Liquidation summary retrieved', [
            'totalCollected' => $collected,
            'totalExpenses' => $expenses,
            'balance' => $collected - $expenses,
            'counts' => [
                'draft' => (int) ($byStatus[Liquidation::STATUS_DRAFT] ?? 0),
                'submitted' => (int) ($byStatus[Liquidation::STATUS_SUBMITTED] ?? 0),
                'approved' => (int) ($byStatus[Liquidation::STATUS_APPROVED] ?? 0),
                'returned' => (int) ($byStatus[Liquidation::STATUS_RETURNED] ?? 0),
            ],
        ]);
    }

    /** Flat entry lines for the Collections / Expenses tabs. */
    public function entries(Request $request): JsonResponse
    {
        if ($resp = $this->authorizeView($request)) {
            return $resp;
        }

        $query = LiquidationEntry::query()->with('liquidation.request.user')->latest('entry_date');
        if ($request->user('api')->role === 'faculty') {
            $query->whereHas('liquidation.request', fn ($r) => $r->where('user_id', $request->user('api')->id));
        }
        if ($request->filled('type')) {
            $query->where('type', $request->query('type'));
        }
        if ($request->filled('search')) {
            $term = '%' . $request->query('search') . '%';
            $query->where(function ($q) use ($term) {
                $q->where('description', 'like', $term)
                    ->orWhere('reference_no', 'like', $term)
                    ->orWhereHas('liquidation.request', fn ($r) => $r->where('request_number', 'like', $term)->orWhere('subject', 'like', $term));
            });
        }

        $page = $query->paginate(min(100, max(1, (int) $request->query('per_page', 15))))->withQueryString();

        return response()->json([
            'data' => $page->getCollection()->map(fn (LiquidationEntry $e) => [
                'type' => 'liquidation-entry',
                'id' => (string) $e->id,
                'attributes' => [
                    'id' => (string) $e->id,
                    'liquidationId' => (string) $e->liquidation_id,
                    'liquidationNumber' => $e->liquidation?->liquidation_number,
                    'requestNumber' => $e->liquidation?->request?->request_number,
                    'subject' => $e->liquidation?->request?->subject,
                    'paidBy' => $e->liquidation?->request?->user?->name,
                    'type' => $e->type,
                    'amount' => $e->amount,
                    'paymentMethod' => $e->payment_method,
                    'category' => $e->category,
                    'referenceNo' => $e->reference_no,
                    'description' => $e->description,
                    'entryDate' => $e->entry_date?->toDateString(),
                    'createdAt' => $e->created_at,
                ],
            ])->values(),
            'meta' => $this->meta($page),
        ]);
    }

    public function show(Request $request, Liquidation $liquidation): JsonResponse
    {
        $liquidation->load('request.user', 'preparedBy', 'approvedBy');
        if ($resp = $this->authorizeView($request, $liquidation)) {
            return $resp;
        }

        $liquidation->loadSum(['entries as collected' => fn ($q) => $q->where('type', LiquidationEntry::TYPE_COLLECTION)], 'amount');
        $liquidation->loadSum(['entries as expenses' => fn ($q) => $q->where('type', LiquidationEntry::TYPE_EXPENSE)], 'amount');
        $liquidation->load('entries.creator');

        return response()->json([
            'data' => ['type' => 'liquidation', 'id' => (string) $liquidation->id, 'attributes' => self::transformAttributes($liquidation, true)],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        if (!$this->canManage()) {
            return $this->notAuthorized('Only Business Center staff can create liquidations.');
        }

        $data = $request->validate([
            'requestId' => ['required', 'integer', 'exists:exam_printing_requests,id'],
            'remarks' => ['nullable', 'string', 'max:2000'],
        ]);

        if (Liquidation::where('exam_printing_request_id', $data['requestId'])->exists()) {
            return response()->json(['message' => 'A liquidation record already exists for this request.'], 422);
        }

        $epRequest = PrintRequest::findOrFail($data['requestId']);
        $liquidation = Liquidation::create([
            'exam_printing_request_id' => $epRequest->id,
            'status' => Liquidation::STATUS_DRAFT,
            'remarks' => $data['remarks'] ?? null,
            'prepared_by' => $request->user('api')->id,
        ]);

        AuditLogger::log('liquidation.created', $liquidation, "Created {$liquidation->liquidation_number} for {$epRequest->request_number}", [], ['request_id' => $epRequest->id]);

        $liquidation->load('request.user', 'preparedBy', 'approvedBy');

        return response()->json([
            'data' => ['type' => 'liquidation', 'id' => (string) $liquidation->id, 'attributes' => self::transformAttributes($liquidation)],
        ], 201);
    }

    public function addEntry(Request $request, Liquidation $liquidation): JsonResponse
    {
        if (!$this->canManage()) {
            return $this->notAuthorized('Only Business Center staff can add liquidation entries.');
        }
        if (!in_array($liquidation->status, [Liquidation::STATUS_DRAFT, Liquidation::STATUS_RETURNED], true)) {
            return response()->json(['message' => 'Entries can only be edited while the record is a draft or returned.'], 422);
        }

        $data = $request->validate([
            'type' => ['required', Rule::in([LiquidationEntry::TYPE_COLLECTION, LiquidationEntry::TYPE_EXPENSE])],
            'amount' => ['required', 'numeric', 'min:0.01'],
            'paymentMethod' => ['nullable', Rule::in(LiquidationEntry::METHODS), 'required_if:type,collection'],
            'category' => ['nullable', Rule::in(LiquidationEntry::EXPENSE_CATEGORIES), 'required_if:type,expense'],
            'referenceNo' => ['nullable', 'string', 'max:100'],
            'description' => ['nullable', 'string', 'max:2000', 'required_if:type,expense'],
            'entryDate' => ['nullable', 'date'],
        ]);

        $entry = $liquidation->entries()->create([
            'type' => $data['type'],
            'amount' => $data['amount'],
            'payment_method' => $data['paymentMethod'] ?? null,
            'category' => $data['category'] ?? null,
            'reference_no' => $data['referenceNo'] ?? null,
            'description' => $data['description'] ?? null,
            'entry_date' => $data['entryDate'] ?? now()->toDateString(),
            'created_by' => $request->user('api')->id,
        ]);

        AuditLogger::log('liquidation.entry_added', $liquidation, "Added {$entry->type} of ₱{$entry->amount} to {$liquidation->liquidation_number}");

        return $this->show($request, $liquidation->fresh());
    }

    public function removeEntry(Request $request, Liquidation $liquidation, LiquidationEntry $entry): JsonResponse
    {
        if (!$this->canManage()) {
            return $this->notAuthorized('Only Business Center staff can remove liquidation entries.');
        }
        if ($entry->liquidation_id !== $liquidation->id) {
            return response()->json(['message' => 'Entry does not belong to this liquidation.'], 404);
        }
        if (!in_array($liquidation->status, [Liquidation::STATUS_DRAFT, Liquidation::STATUS_RETURNED], true)) {
            return response()->json(['message' => 'Entries can only be removed while the record is a draft or returned.'], 422);
        }

        $entry->delete();
        AuditLogger::log('liquidation.entry_removed', $liquidation, "Removed an entry from {$liquidation->liquidation_number}");

        return $this->show($request, $liquidation->fresh());
    }

    public function submit(Request $request, Liquidation $liquidation): JsonResponse
    {
        if (!$this->canManage()) {
            return $this->notAuthorized('Only Business Center staff can submit liquidations.');
        }
        if (!in_array($liquidation->status, [Liquidation::STATUS_DRAFT, Liquidation::STATUS_RETURNED], true)) {
            return response()->json(['message' => 'Only draft or returned records can be submitted.'], 422);
        }
        if (!$liquidation->entries()->exists()) {
            return response()->json(['message' => 'Add at least one collection or expense entry before submitting.'], 422);
        }

        $liquidation->update([
            'status' => Liquidation::STATUS_SUBMITTED,
            'submitted_at' => now(),
            'return_reason' => null,
        ]);
        AuditLogger::log('liquidation.submitted', $liquidation, "Submitted {$liquidation->liquidation_number} for approval");

        return $this->show($request, $liquidation->fresh());
    }

    public function approve(Request $request, Liquidation $liquidation): JsonResponse
    {
        if (!$this->canApprove()) {
            return $this->notAuthorized('Only administrators can approve liquidations.');
        }
        if ($liquidation->status !== Liquidation::STATUS_SUBMITTED) {
            return response()->json(['message' => 'Only submitted records can be approved.'], 422);
        }

        $liquidation->update([
            'status' => Liquidation::STATUS_APPROVED,
            'approved_by' => $request->user('api')->id,
            'approved_at' => now(),
        ]);
        AuditLogger::log('liquidation.approved', $liquidation, "Approved {$liquidation->liquidation_number}");

        return $this->show($request, $liquidation->fresh());
    }

    public function sendBack(Request $request, Liquidation $liquidation): JsonResponse
    {
        if (!$this->canApprove()) {
            return $this->notAuthorized('Only administrators can return liquidations.');
        }
        if ($liquidation->status !== Liquidation::STATUS_SUBMITTED) {
            return response()->json(['message' => 'Only submitted records can be returned.'], 422);
        }

        $data = $request->validate(['reason' => ['required', 'string', 'max:2000']]);
        $liquidation->update(['status' => Liquidation::STATUS_RETURNED, 'return_reason' => $data['reason']]);
        AuditLogger::log('liquidation.returned', $liquidation, "Returned {$liquidation->liquidation_number}: {$data['reason']}");

        return $this->show($request, $liquidation->fresh());
    }

    public function update(Request $request, Liquidation $liquidation): JsonResponse
    {
        if (!$this->canManage()) {
            return $this->notAuthorized('Only Business Center staff can update liquidations.');
        }
        if (!in_array($liquidation->status, [Liquidation::STATUS_DRAFT, Liquidation::STATUS_RETURNED], true)) {
            return response()->json(['message' => 'Only draft or returned records can be edited.'], 422);
        }

        $data = $request->validate(['remarks' => ['nullable', 'string', 'max:2000']]);
        $liquidation->update(['remarks' => $data['remarks'] ?? null]);

        return $this->show($request, $liquidation->fresh());
    }

    public function destroy(Request $request, Liquidation $liquidation): JsonResponse
    {
        if (!$this->canManage()) {
            return $this->notAuthorized('Only Business Center staff can delete liquidations.');
        }
        if ($liquidation->status !== Liquidation::STATUS_DRAFT) {
            return response()->json(['message' => 'Only draft records can be deleted.'], 422);
        }

        AuditLogger::log('liquidation.deleted', $liquidation, "Deleted draft {$liquidation->liquidation_number}");
        $liquidation->delete();

        return $this->ok('Liquidation record deleted.');
    }

    public static function transformAttributes(Liquidation $l, bool $withEntries = false): array
    {
        $collected = (float) ($l->collected ?? $l->entries()->where('type', LiquidationEntry::TYPE_COLLECTION)->sum('amount'));
        $expenses = (float) ($l->expenses ?? $l->entries()->where('type', LiquidationEntry::TYPE_EXPENSE)->sum('amount'));

        $attributes = [
            'id' => (string) $l->id,
            'liquidationNumber' => $l->liquidation_number,
            'requestId' => (string) $l->exam_printing_request_id,
            'requestNumber' => $l->request?->request_number,
            'subject' => $l->request?->subject,
            'paidBy' => $l->request?->user?->name,
            'collected' => $collected,
            'expenses' => $expenses,
            'balance' => $collected - $expenses,
            'status' => $l->status,
            'remarks' => $l->remarks,
            'returnReason' => $l->return_reason,
            'preparedBy' => $l->preparedBy?->name,
            'approvedBy' => $l->approvedBy?->name,
            'submittedAt' => $l->submitted_at,
            'approvedAt' => $l->approved_at,
            'createdAt' => $l->created_at,
        ];

        if ($withEntries) {
            $attributes['entries'] = $l->entries->map(fn (LiquidationEntry $e) => [
                'id' => (string) $e->id,
                'type' => $e->type,
                'amount' => $e->amount,
                'paymentMethod' => $e->payment_method,
                'category' => $e->category,
                'referenceNo' => $e->reference_no,
                'description' => $e->description,
                'entryDate' => $e->entry_date?->toDateString(),
                'createdBy' => $e->creator?->name,
            ])->values();
        }

        return $attributes;
    }
}
