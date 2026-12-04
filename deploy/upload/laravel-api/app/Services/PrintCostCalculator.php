<?php

namespace App\Services;

use App\Models\PrintRate;
use Illuminate\Validation\ValidationException;

/**
 * Calculates printing cost from the Business Center's active print rates.
 *
 * per_page  : the rate applies to every printed page (impression), so a
 *             double-sided job is priced by impressions, not by sheets.
 * per_sheet : the rate applies to every physical sheet; double-sided jobs
 *             use ceil(pages / 2) sheets per copy.
 *
 * The matching rate is chosen by paper size, paper type, printing mode and
 * printing sides, so single- and double-sided prices are configured
 * independently instead of assuming double-sided is half the price.
 */
class PrintCostCalculator
{
    public function findRate(string $paperSize, string $paperType, string $printingMode, string $printingSides): ?PrintRate
    {
        return PrintRate::query()
            ->applicable()
            ->where('paper_size', $paperSize)
            ->where('paper_type', $paperType)
            ->where('printing_mode', $printingMode)
            ->where('printing_sides', $printingSides)
            ->orderByDesc('effective_from')
            ->orderByDesc('id')
            ->first();
    }

    /**
     * @return array<string, mixed> pricing snapshot stored with the request
     *
     * @throws ValidationException when no applicable rate is configured
     */
    public function calculate(string $paperSize, string $paperType, string $printingMode, string $printingSides, int $pages, int $copies): array
    {
        $rate = $this->findRate($paperSize, $paperType, $printingMode, $printingSides);

        if (!$rate) {
            throw ValidationException::withMessages([
                'paperType' => "No active printing rate is configured for {$paperSize}, {$paperType}, {$printingMode}, "
                    . str_replace('_', '-', $printingSides) . '. Please contact the Business Center.',
            ]);
        }

        $pages = max(1, $pages);
        $copies = max(1, $copies);

        $unitsPerCopy = $rate->pricing_unit === PrintRate::UNIT_PER_SHEET && $printingSides === 'double_sided'
            ? (int) ceil($pages / 2)
            : $pages;

        $totalUnits = $unitsPerCopy * $copies;

        // Integer centavo arithmetic avoids floating point rounding errors.
        $rateCents = (int) round(((float) $rate->rate_per_unit) * 100);
        $totalCents = $rateCents * $totalUnits;

        return [
            'rateId' => $rate->id,
            'rateName' => $rate->name,
            'pricingUnit' => $rate->pricing_unit,
            'ratePerUnit' => number_format($rateCents / 100, 2, '.', ''),
            'paperSize' => $paperSize,
            'paperType' => $paperType,
            'printingMode' => $printingMode,
            'printingSides' => $printingSides,
            'pages' => $pages,
            'copies' => $copies,
            'unitsPerCopy' => $unitsPerCopy,
            'totalUnits' => $totalUnits,
            'total' => number_format($totalCents / 100, 2, '.', ''),
            'calculatedAt' => now()->toIso8601String(),
        ];
    }
}
