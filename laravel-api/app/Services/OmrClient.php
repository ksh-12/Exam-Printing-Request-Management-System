<?php

namespace App\Services;

use App\Models\Examination;
use App\Models\SystemSetting;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * HTTP client for the Python OpenCV OMR service.
 */
class OmrClient
{
    private function http(): PendingRequest
    {
        // A remotely-registered URL (the tunnel push endpoint writes it into
        // system settings) beats the .env value — the .env URL goes stale the
        // moment a quick tunnel restarts. The seeded localhost default is
        // never allowed to shadow an explicit env URL, though.
        $setting = trim((string) SystemSetting::get('omr_service_url', ''));
        $isRemote = $setting !== '' && !preg_match('~^https?://(localhost|127\.0\.0\.1|0\.0\.0\.0|::1)([:/]|$)~i', $setting);
        $url = ($isRemote ? $setting : null)
            ?: config('services.omr.url')
            ?: ($setting ?: 'http://127.0.0.1:8001');

        return Http::baseUrl(rtrim((string) $url, '/'))
            ->timeout(config('services.omr.timeout', 60))
            ->withHeaders(array_filter([
                'X-OMR-Token' => config('services.omr.token'),
                // ngrok's free-tier interstitial page — skip it for API calls.
                'ngrok-skip-browser-warning' => 'true',
            ]));
    }

    /**
     * Recognize the answers on an uploaded sheet.
     *
     * @param list<array{contents: string, name: string, mime: string}> $files one entry per uploaded file (multi-page papers)
     * @return array{success: bool, message?: string, qualityScore?: float, rotation?: int, warnings?: string[], answers?: array, processedImage?: string, pagePreviews?: string[], sheetPages?: int[]}
     */
    public function process(array $files, Examination $exam, ?array $corners = null): array
    {
        $request = $this->http();
        if (count($files) === 1) {
            $request->attach('file', $files[0]['contents'], $files[0]['name'], ['Content-Type' => $files[0]['mime']]);
        } else {
            foreach ($files as $file) {
                $request->attach('files', $file['contents'], $file['name'], ['Content-Type' => $file['mime']]);
            }
        }

        try {
            $response = $request->post('/process', [
                'questions' => $exam->question_count,
                'choices' => implode(',', $exam->choices),
                'sections' => $exam->sections ? json_encode($exam->sections) : null,
                'corners' => $corners ? json_encode($corners) : null,
            ]);
        } catch (ConnectionException) {
            throw new RuntimeException('The OMR service is not reachable. Start it and re-run recognition.');
        }

        if ($response->status() === 422 && $response->json('success') === false) {
            return $response->json();
        }

        if (!$response->successful()) {
            throw new RuntimeException("The OMR service returned an error (HTTP {$response->status()}).");
        }

        return $response->json();
    }

    /** Printable standardized answer sheet (PDF bytes). */
    public function template(Examination $exam): string
    {
        try {
            $response = $this->http()->get('/template', [
                'questions' => $exam->question_count,
                'choices' => implode(',', $exam->choices),
                'title' => mb_substr($exam->title, 0, 120),
                'subtitle' => mb_substr(self::subtitle($exam), 0, 160),
                'sections' => $exam->sections ? json_encode($exam->sections) : null,
            ]);
        } catch (ConnectionException) {
            throw new RuntimeException('The OMR service is not reachable, so the answer sheet cannot be generated.');
        }

        if (!$response->successful()) {
            throw new RuntimeException("Answer sheet generation failed (HTTP {$response->status()}).");
        }

        return $response->body();
    }

    /**
     * One answer sheet per student with the name, ID and a QR code, so
     * scanned papers are matched to students automatically.
     *
     * @param array<int, array{number: string, name: string}> $students
     */
    public function personalizedTemplate(Examination $exam, array $students): string
    {
        try {
            $response = $this->http()->post('/template/personalized', [
                'questions' => $exam->question_count,
                'choices' => implode(',', $exam->choices),
                'title' => mb_substr($exam->title, 0, 120),
                'subtitle' => mb_substr(self::subtitle($exam), 0, 160),
                'labels' => $exam->answer_format === Examination::FORMAT_TRUE_FALSE ? ['A' => 'T', 'B' => 'F'] : null,
                'sections' => $exam->sections ?: null,
                'students' => $students,
            ]);
        } catch (ConnectionException) {
            throw new RuntimeException('The OMR service is not reachable, so the answer sheets cannot be generated.');
        }

        if (!$response->successful()) {
            throw new RuntimeException("Answer sheet generation failed (HTTP {$response->status()}).");
        }

        return $response->body();
    }

    /** Plain text of a digital PDF (class records / answer keys). */
    public function extractText(string $contents, string $filename): string
    {
        try {
            $response = $this->http()->attach('file', $contents, $filename, ['Content-Type' => 'application/pdf'])->post('/extract-text');
        } catch (ConnectionException) {
            throw new RuntimeException('The OMR service is not reachable, so the PDF cannot be read. Upload an Excel, CSV or Word file instead.');
        }

        if (!$response->successful() || $response->json('success') !== true) {
            throw new RuntimeException((string) ($response->json('message') ?: 'The PDF could not be read.'));
        }

        return (string) $response->json('text');
    }

    private static function subtitle(Examination $exam): string
    {
        return "{$exam->subject} · {$exam->program} {$exam->year_level} {$exam->section}";
    }
}
