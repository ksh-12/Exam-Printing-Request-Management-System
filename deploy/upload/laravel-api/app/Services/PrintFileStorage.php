<?php

namespace App\Services;

use App\Models\ExamPrintingRequest;
use App\Models\PrintFile;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Stores examination documents on the private "local" disk (storage/app/private).
 * Every upload creates a new version; older versions are kept for history.
 */
class PrintFileStorage
{
    private const DISK = 'local';

    /** Answer keys may be Word (.docx); everything else is stored as PDF. */
    private static function extension(UploadedFile $file): string
    {
        return strtolower($file->getClientOriginalExtension()) === 'docx' ? 'docx' : 'pdf';
    }

    public function store(ExamPrintingRequest $request, UploadedFile $file, string $fileType, User $user): PrintFile
    {
        $version = (int) $request->files()->where('file_type', $fileType)->max('version') + 1;
        $path = $file->storeAs(
            "print-requests/{$request->id}",
            "{$fileType}-v{$version}-" . Str::uuid() . '.' . self::extension($file),
            self::DISK
        );

        $record = $request->files()->create([
            'file_type' => $fileType,
            'original_name' => mb_substr($file->getClientOriginalName(), 0, 255),
            'path' => $path,
            'disk' => self::DISK,
            'mime_type' => $file->getMimeType(),
            'size' => $file->getSize(),
            'version' => $version,
            'uploaded_by' => $user->id,
        ]);

        // Keep the legacy path columns pointing at the latest version.
        $request->update([$fileType === PrintFile::TYPE_QUESTIONNAIRE ? 'questionnaire_path' : 'answer_key_path' => $path]);

        AuditLogger::log('print_request.file_uploaded', $request, "Uploaded {$fileType} v{$version} for {$request->request_number}", [], [
            'file_type' => $fileType,
            'version' => $version,
            'original_name' => $record->original_name,
        ], $user);

        return $record;
    }

    /**
     * Remove every version of one file type (questionnaire or answer key) and
     * clear the legacy path column so the request no longer references it.
     */
    public function deleteType(ExamPrintingRequest $request, string $fileType, ?User $user = null): int
    {
        $files = $request->files()->where('file_type', $fileType)->get();

        foreach ($files as $file) {
            Storage::disk($file->disk ?: self::DISK)->delete($file->path);
            $file->delete();
        }

        if ($files->isNotEmpty()) {
            $request->update([$fileType === PrintFile::TYPE_QUESTIONNAIRE ? 'questionnaire_path' : 'answer_key_path' => null]);
            AuditLogger::log('print_request.file_removed', $request, "Removed {$fileType} from {$request->request_number}", [
                'file_type' => $fileType,
                'versions' => $files->count(),
            ], [], $user);
        }

        return $files->count();
    }

    public function deleteAll(ExamPrintingRequest $request): void
    {
        Storage::disk(self::DISK)->deleteDirectory("print-requests/{$request->id}");
    }
}
