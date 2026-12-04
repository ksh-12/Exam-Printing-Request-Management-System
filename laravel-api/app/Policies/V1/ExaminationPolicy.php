<?php

namespace App\Policies\V1;

use App\Models\Examination;
use App\Models\User;
use App\Permissions\V1\Abilities;

/**
 * Examinations, students, papers and scores are private to the owning
 * faculty member. Staff and Admin have no access to examination scores.
 */
class ExaminationPolicy
{
    public function create(User $user): bool
    {
        return $user->role === 'faculty' && $user->tokenCan(Abilities::MANAGE_OWN_EXAMS);
    }

    public function manage(User $user, Examination $examination): bool
    {
        return $this->create($user) && (int) $examination->user_id === (int) $user->id;
    }
}
