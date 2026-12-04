<?php

namespace App\Policies\V1;

use App\Models\User;
use App\Permissions\V1\Abilities;

class UserPolicy
{
    /**
     * Create a new policy instance.
     */
    public function __construct()
    {
        //
    }

    /**
     * Only admins can list users.
     */
    public function viewAny(User $user): bool
    {
        return $this->canManageUsers($user);
    }

    /**
     * Only admins can view user details.
     */
    public function view(User $user, User $model): bool
    {
        return $this->canManageUsers($user);
    }

    /**
     * Only admins can create users.
     */
    public function create(User $user): bool
    {
        return $this->canManageUsers($user);
    }

    /**
     * Only admins can update users.
     */
    public function update(User $user, User $model): bool
    {
        return $this->canManageUsers($user);
    }

    /**
     * Only admins can replace users.
     */
    public function replace(User $user, User $model): bool
    {
        return $this->canManageUsers($user);
    }

    /**
     * Only admins can delete users.
     */
    public function delete(User $user, User $model): bool
    {
        return $this->canManageUsers($user)
            && (int) $user->id !== (int) $model->id;
    }

    /**
     * Check role and JWT abilities.
     */
    private function canManageUsers(User $user): bool
    {
        return $user->role === 'admin'
            && $user->tokenCan(Abilities::MANAGE_USERS);
    }
}
