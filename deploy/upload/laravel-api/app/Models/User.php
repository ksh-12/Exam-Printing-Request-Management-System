<?php

namespace App\Models;

// use Illuminate\Contracts\Auth\MustVerifyEmail;
use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use PHPOpenSourceSaver\JWTAuth\Contracts\JWTSubject;
use Illuminate\Database\Eloquent\Relations\HasMany;
use App\Http\Filters\V1\QueryFilter;
use Illuminate\Database\Eloquent\Builder;
use App\Permissions\V1\Abilities;

#[Fillable(['name', 'email', 'password', 'role', 'is_active', 'employee_id', 'department', 'phone', 'last_login_at', 'assigned_subjects', 'assigned_classes'])]
#[Hidden(['password', 'remember_token', 'avatar_path'])]

class User extends Authenticatable implements JWTSubject
{
    /** @use HasFactory<UserFactory> */
    use HasFactory, Notifiable;

    /** Exposed instead of the storage path: changes whenever the photo changes (cache buster). */
    protected $appends = ['avatar_version'];

    public function getAvatarVersionAttribute(): ?string
    {
        return $this->avatar_path ? substr(md5($this->avatar_path), 0, 12) : null;
    }

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'is_active' => 'boolean',
            'last_login_at' => 'datetime',
            'assigned_subjects' => 'array',
            'assigned_classes' => 'array',
        ];
    }

    /**
     * Send the password reset code by email (API clients have no reset page).
     */
    public function sendPasswordResetNotification($token): void
    {
        $this->notify(new \App\Notifications\ResetPasswordCode($token));
    }

    public function examinations(): HasMany
    {
        return $this->hasMany(Examination::class, 'user_id');
    }

    public function getJWTIdentifier()
    {
        return $this->getKey();
    }

    public function getJWTCustomClaims()
    {
        return [
            'abilities' => Abilities::getAbilities($this->role),
        ];
    }

    /**
     * A user can have many exam printing requests.
     */
    public function examPrintingRequests(): HasMany
    {
        return $this->hasMany(ExamPrintingRequest::class, 'user_id');
    }

    /**
     * Apply filters and sorting to User queries.
     */
    public function scopeFilter(
        Builder $builder,
        QueryFilter $filters
    ): Builder {
        return $filters->apply($builder);
    }

    
    /**
     * Check whether the current JWT allows an action.
     */
    public function tokenCan(string $ability): bool
    {
        $tokenUser = auth('api')->user();

        if (!$tokenUser || (int) $tokenUser->id !== (int) $this->id) {
            return false;
        }

        try {
            $abilities = auth('api')->payload()->get('abilities', []);

            if (!is_array($abilities)) {
                return false;
            }

            return in_array($ability, $abilities, true);
        } catch (\Throwable $e) {
            return false;
        }
    }

}
