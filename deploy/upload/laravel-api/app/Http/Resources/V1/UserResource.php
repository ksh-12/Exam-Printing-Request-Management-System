<?php

namespace App\Http\Resources\V1;

use App\Http\Resources\V1\ExamPrintingRequestResource;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class UserResource extends JsonResource
{
    /**
     * Transform the resource into an array.
     *
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        // Check if the request is from the User Management endpoints.
        $isUserManagement = $request->routeIs('users.*');

        return [
            'type' => 'user',
            'id' => (string) $this->id,

            'attributes' => [
                'name' => $this->name,
                'role' => $this->role,

                // Email is displayed only in Admin User Management.
                $this->mergeWhen(
                    $isUserManagement,
                    [
                        'email' => $this->email,
                        'isActive' => $this->is_active !== false,
                        'employeeId' => $this->employee_id,
                        'department' => $this->department,
                        'phone' => $this->phone,
                        'assignedSubjects' => $this->assigned_subjects ?? [],
                        'assignedClasses' => $this->assigned_classes ?? [],
                        'lastLoginAt' => $this->last_login_at,
                    ]
                ),

                // Preserve the existing Faculty details behavior.
                $this->mergeWhen(
                    $request->routeIs('faculty.show') || $isUserManagement,
                    [
                        'createdAt' => $this->created_at,
                        'updatedAt' => $this->updated_at,
                    ]
                ),
            ],

            // Preserve the existing exam printing requests relationship.
            'includes' => $this->whenLoaded(
                'examPrintingRequests',
                fn () => ExamPrintingRequestResource::collection(
                    $this->examPrintingRequests
                )
            ),

            'links' => [
                'self' => $isUserManagement
                    ? route('users.show', [
                        'user' => $this->id,
                    ])
                    : route('faculty.show', [
                        'faculty' => $this->id,
                    ]),
            ],
        ];
    }
}

