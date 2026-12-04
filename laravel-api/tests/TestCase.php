<?php

namespace Tests;

use App\Models\User;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    /**
     * Authenticate subsequent requests with a real JWT for the given user,
     * so ability claims are checked exactly as in production.
     */
    protected function actingAsJwt(User $user): static
    {
        $token = auth('api')->login($user);
        $this->app['auth']->forgetGuards();

        return $this->withHeader('Authorization', "Bearer {$token}")->withHeader('Accept', 'application/json');
    }
}
