<?php

namespace Tests\Feature;

use App\Models\PrintRate;
use App\Models\User;
use App\Services\PrintCostCalculator;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Validation\ValidationException;
use Tests\TestCase;

class PrintCostAndAdminTest extends TestCase
{
    use RefreshDatabase;

    private function rate(array $overrides = []): PrintRate
    {
        return PrintRate::create(array_merge([
            'name' => 'Rate',
            'paper_size' => 'A4',
            'paper_type' => 'Bond 70',
            'printing_mode' => 'Black and White',
            'printing_sides' => 'single_sided',
            'pricing_unit' => 'per_page',
            'rate_per_unit' => '1.00',
            'is_active' => true,
        ], $overrides));
    }

    public function test_per_page_pricing_charges_every_printed_page(): void
    {
        $this->rate(['printing_sides' => 'double_sided', 'rate_per_unit' => '0.80']);

        $result = app(PrintCostCalculator::class)->calculate('A4', 'Bond 70', 'Black and White', 'double_sided', 5, 30);

        $this->assertSame(5, $result['unitsPerCopy']);
        $this->assertSame('120.00', $result['total']);
    }

    public function test_per_sheet_pricing_counts_sheets_for_double_sided_jobs(): void
    {
        $this->rate(['printing_sides' => 'double_sided', 'pricing_unit' => 'per_sheet', 'rate_per_unit' => '1.50']);

        $result = app(PrintCostCalculator::class)->calculate('A4', 'Bond 70', 'Black and White', 'double_sided', 5, 10);

        $this->assertSame(3, $result['unitsPerCopy']);
        $this->assertSame('45.00', $result['total']);
    }

    public function test_inactive_or_expired_rates_are_not_used(): void
    {
        $this->rate(['is_active' => false]);
        $this->rate(['effective_to' => now()->subDay()->toDateString()]);

        $this->expectException(ValidationException::class);
        app(PrintCostCalculator::class)->calculate('A4', 'Bond 70', 'Black and White', 'single_sided', 1, 1);
    }

    public function test_cost_estimate_endpoint(): void
    {
        $this->rate(['rate_per_unit' => '2.25']);
        $faculty = User::factory()->faculty()->create();

        $this->actingAsJwt($faculty)->postJson('/api/v1/print-cost-estimate', [
            'paperSize' => 'A4', 'paperType' => 'Bond 70', 'printingMode' => 'Black and White',
            'printingSides' => 'single_sided', 'pages' => 2, 'copies' => 3,
        ])->assertOk()->assertJsonPath('data.total', '13.50');
    }

    public function test_only_admin_manages_print_rates(): void
    {
        $payload = ['data' => ['attributes' => [
            'name' => 'Legal Colored', 'paperSize' => 'Legal', 'paperType' => 'Bond 80', 'printingMode' => 'Colored',
            'printingSides' => 'single_sided', 'pricingUnit' => 'per_page', 'ratePerUnit' => 5,
        ]]];

        $this->actingAsJwt(User::factory()->staff()->create())->postJson('/api/v1/print-rates', $payload)->assertForbidden();
        $this->actingAsJwt(User::factory()->admin()->create())->postJson('/api/v1/print-rates', $payload)->assertCreated();
        $this->assertDatabaseHas('print_rates', ['name' => 'Legal Colored']);
    }

    public function test_admin_can_deactivate_accounts_but_not_self(): void
    {
        $admin = User::factory()->admin()->create();
        $faculty = User::factory()->faculty()->create();

        $this->actingAsJwt($admin)->patchJson("/api/v1/users/{$faculty->id}", ['data' => ['attributes' => ['isActive' => false]]])
            ->assertOk()->assertJsonPath('data.attributes.isActive', false);
        $this->actingAsJwt($admin)->patchJson("/api/v1/users/{$admin->id}", ['data' => ['attributes' => ['isActive' => false]]])
            ->assertStatus(409);

        $this->assertDatabaseHas('audit_logs', ['action' => 'user.deactivated', 'auditable_id' => $faculty->id]);
    }

    public function test_non_admins_cannot_manage_users_or_view_audit_logs(): void
    {
        $staff = User::factory()->staff()->create();

        $this->actingAsJwt($staff)->getJson('/api/v1/users')->assertForbidden();
        $this->actingAsJwt($staff)->getJson('/api/v1/audit-logs')->assertForbidden();
        $this->actingAsJwt($staff)->getJson('/api/v1/settings')->assertForbidden();
    }

    public function test_notifications_belong_to_their_owner(): void
    {
        $owner = User::factory()->faculty()->create();
        $other = User::factory()->faculty()->create();
        $owner->notifications()->create([
            'id' => (string) \Illuminate\Support\Str::uuid(),
            'type' => 'print_request.approved',
            'data' => ['title' => 'Approved'],
        ]);
        $id = $owner->notifications()->first()->id;

        $this->actingAsJwt($other)->patchJson("/api/v1/notifications/{$id}/read")->assertNotFound();
        $this->actingAsJwt($other)->getJson('/api/v1/notifications')->assertOk()->assertJsonCount(0, 'data');
        $this->actingAsJwt($owner)->patchJson("/api/v1/notifications/{$id}/read")->assertOk();
        $this->assertNotNull($owner->notifications()->first()->read_at);
    }
}
