<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\PrintRate;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;

/**
 * @group Printing Rates
 *
 * Business Center pricing used for cost estimates. Everyone can read active
 * rates (needed by the request form); only Admin can manage them.
 */
class PrintRateController extends APIController
{
    public function index(Request $request): JsonResponse
    {
        $canManage = Gate::forUser($request->user('api'))->allows('manage-rates');
        $query = PrintRate::query()->orderBy('paper_size')->orderBy('paper_type')->orderBy('printing_mode')->orderBy('printing_sides');

        if (!$canManage || $request->boolean('active') || $request->query('active') === '1') {
            $query->applicable();
        } elseif ($request->query('active') === '0') {
            $query->where('is_active', false);
        }

        $page = $query->paginate(min(100, max(1, (int) $request->query('perPage', 15))))->withQueryString();

        return response()->json([
            'data' => $page->getCollection()->map(fn (PrintRate $rate) => $this->transform($rate))->values(),
            'meta' => $this->meta($page),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        if (!$this->isAble('manage-rates', PrintRate::class)) {
            return $this->notAuthorized('Only administrators can manage printing rates.');
        }

        $rate = PrintRate::create($this->validated($request) + ['created_by' => $request->user('api')->id]);
        AuditLogger::log('print_rate.created', $rate, "Created rate {$rate->name}", [], $rate->only(['name', 'rate_per_unit', 'pricing_unit']));

        return response()->json(['data' => $this->transform($rate->refresh())], 201);
    }

    public function update(Request $request, PrintRate $printRate): JsonResponse
    {
        if (!$this->isAble('manage-rates', PrintRate::class)) {
            return $this->notAuthorized('Only administrators can manage printing rates.');
        }

        $printRate->update($this->validated($request, partial: true));
        [$old, $new] = AuditLogger::changes($printRate);
        if ($new) {
            AuditLogger::log('print_rate.updated', $printRate, "Updated rate {$printRate->name}", $old, $new);
        }

        return response()->json(['data' => $this->transform($printRate->refresh())]);
    }

    public function destroy(PrintRate $printRate): JsonResponse
    {
        if (!$this->isAble('manage-rates', PrintRate::class)) {
            return $this->notAuthorized('Only administrators can manage printing rates.');
        }

        // Requests keep a pricing snapshot (cost_breakdown), so history is unaffected.
        AuditLogger::log('print_rate.deleted', $printRate, "Deleted rate {$printRate->name}", $printRate->only(['name', 'rate_per_unit']));
        $printRate->delete();

        return $this->ok('Printing rate deleted.');
    }

    private function validated(Request $request, bool $partial = false): array
    {
        $req = $partial ? 'sometimes' : 'required';
        $data = $request->validate([
            'data.attributes' => ['required', 'array'],
            'data.attributes.name' => [$req, 'string', 'max:255'],
            'data.attributes.paperSize' => [$req, 'string', 'max:100'],
            'data.attributes.paperType' => [$req, 'string', 'max:100'],
            'data.attributes.printingMode' => [$req, Rule::in(['Black and White', 'Colored'])],
            'data.attributes.printingSides' => [$req, Rule::in(['single_sided', 'double_sided'])],
            'data.attributes.pricingUnit' => [$req, Rule::in([PrintRate::UNIT_PER_PAGE, PrintRate::UNIT_PER_SHEET])],
            'data.attributes.ratePerUnit' => [$req, 'numeric', 'min:0', 'max:99999999'],
            'data.attributes.isActive' => ['sometimes', 'boolean'],
            'data.attributes.effectiveFrom' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'data.attributes.effectiveTo' => ['sometimes', 'nullable', 'date_format:Y-m-d', 'after_or_equal:data.attributes.effectiveFrom'],
        ])['data']['attributes'];

        $map = [
            'name' => 'name', 'paperSize' => 'paper_size', 'paperType' => 'paper_type', 'printingMode' => 'printing_mode',
            'printingSides' => 'printing_sides', 'pricingUnit' => 'pricing_unit', 'ratePerUnit' => 'rate_per_unit',
            'isActive' => 'is_active', 'effectiveFrom' => 'effective_from', 'effectiveTo' => 'effective_to',
        ];

        $attributes = [];
        foreach ($map as $key => $column) {
            if (array_key_exists($key, $data)) {
                $attributes[$column] = $data[$key];
            }
        }

        return $attributes;
    }

    private function transform(PrintRate $rate): array
    {
        return [
            'type' => 'print-rate',
            'id' => (string) $rate->id,
            'attributes' => [
                'name' => $rate->name,
                'paperSize' => $rate->paper_size,
                'paperType' => $rate->paper_type,
                'printingMode' => $rate->printing_mode,
                'printingSides' => $rate->printing_sides,
                'pricingUnit' => $rate->pricing_unit,
                'ratePerUnit' => $rate->rate_per_unit,
                'isActive' => $rate->is_active,
                'effectiveFrom' => $rate->effective_from?->format('Y-m-d'),
                'effectiveTo' => $rate->effective_to?->format('Y-m-d'),
                'createdAt' => $rate->created_at,
            ],
        ];
    }
}
