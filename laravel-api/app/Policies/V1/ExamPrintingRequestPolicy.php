<?php

namespace App\Policies\V1;

use App\Models\ExamPrintingRequest;
use App\Models\User;
use Illuminate\Auth\Access\Response;
use App\Permissions\V1\Abilities;

class ExamPrintingRequestPolicy
{
    /**
     * Determine whether the user can view any models.
     */
    public function viewAny(User $user): bool
    {
        return false;
    }

    /**
     * Faculty can view their own requests; Staff/Admin can view all requests.
     */
    public function view(User $user, ExamPrintingRequest $examPrintingRequest): bool
    {
        if ($user->role === 'faculty') {
            return (int) $user->id === (int) $examPrintingRequest->user_id;
        }

        return in_array($user->role, ['staff', 'admin'], true)
            && $user->tokenCan(Abilities::VIEW_ALL_REQUESTS);
    }

    /**
     * Determine whether the user can create models.
     */
    public function create(User $user): bool
    {
        return $user->role === 'faculty'
            && $user->tokenCan(Abilities::CREATE_OWN_REQUEST);
    }

    /**
     * Faculty owners may edit drafts and requests returned for revision.
     */
    public function update(User $user, ExamPrintingRequest $examPrintingRequest): bool
    {
        return $user->role === 'faculty'
        && $user->tokenCan(Abilities::UPDATE_OWN_REQUEST)
        && (int) $user->id === (int) $examPrintingRequest->user_id
        && $examPrintingRequest->isEditable();
    }

    /**
     * Faculty owners submit or resubmit their own editable requests.
     */
    public function submit(User $user, ExamPrintingRequest $examPrintingRequest): bool
    {
        return $this->update($user, $examPrintingRequest);
    }

    /**
     * Faculty owners may withdraw a submission that staff has not started
     * reviewing yet, returning it to draft for corrections.
     */
    public function withdraw(User $user, ExamPrintingRequest $examPrintingRequest): bool
    {
        return $user->role === 'faculty'
        && $user->tokenCan(Abilities::UPDATE_OWN_REQUEST)
        && (int) $user->id === (int) $examPrintingRequest->user_id
        && $examPrintingRequest->status === ExamPrintingRequest::STATUS_SUBMITTED;
    }

    /**
     * Staff/Admin document review.
     */
    public function review(User $user, ExamPrintingRequest $examPrintingRequest): bool
    {
        return $user->role === 'staff'
            && $user->tokenCan(Abilities::REVIEW_REQUESTS);
    }

    /**
     * Approve / reject — staff (Business Center) only; admin is read-only.
     */
    public function decide(User $user, ExamPrintingRequest $examPrintingRequest): bool
    {
        return $user->role === 'staff'
            && $user->tokenCan(Abilities::APPROVE_REQUESTS);
    }

    /**
     * Determine whether the user can delete the model.
     */
    public function delete(User $user, ExamPrintingRequest $examPrintingRequest): bool
    {
         $isOwner = $user->role === 'faculty'
            && $user->tokenCan(Abilities::DELETE_OWN_REQUEST)
            && (int) $user->id === (int) $examPrintingRequest->user_id
            && $examPrintingRequest->status === 'draft';

        $isAdmin = $user->role === 'admin'
            && $user->tokenCan(Abilities::MANAGE_PRINTING);

        return $isOwner || $isAdmin;
    }

    /**
     * Determine whether the user can restore the model.
     */
    public function restore(User $user, ExamPrintingRequest $examPrintingRequest): bool
    {
        return false;
    }

    /**
     * Determine whether the user can permanently delete the model.
     */
    public function forceDelete(User $user, ExamPrintingRequest $examPrintingRequest): bool
    {
        return false;
    }
}
