<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

#[Fillable(['student_number', 'name', 'program', 'year_level', 'section'])]
class Student extends Model
{
    public function examinations(): BelongsToMany
    {
        return $this->belongsToMany(Examination::class)->withTimestamps();
    }

    public function papers(): HasMany
    {
        return $this->hasMany(StudentExamPaper::class);
    }
}
