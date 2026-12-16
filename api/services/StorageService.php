<?php
/**
 * WhatsApp (PPPL) - StorageService (SDD Class Diagram: SKPL-F-003)
 * Mengelola validasi, penyimpanan, dan penghapusan aman berkas gambar (avatar & media status).
 */

class StorageService
{
    public const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

    private const ALLOWED_MIMES = [
        'image/jpeg' => 'jpg',
        'image/png'  => 'png',
        'image/webp' => 'webp',
        'image/gif'  => 'gif',
    ];

    /**
     * Validasi dan simpan file gambar ke subfolder di bawah uploads/.
     *
     * @return string Relative web path (contoh: uploads/status/status_1_....jpg)
     * @throws RuntimeException dengan code HTTP (400/500)
     */
    public static function storeUploadedImage(array $file, string $subFolder, string $prefix, int $userId): string
    {
        $uploadErr = (int)($file['error'] ?? UPLOAD_ERR_NO_FILE);
        if ($uploadErr !== UPLOAD_ERR_OK) {
            throw new RuntimeException('Gagal mengunggah file gambar.', 400);
        }

        $size = (int)($file['size'] ?? 0);
        if ($size <= 0 || $size > self::MAX_IMAGE_BYTES) {
            throw new RuntimeException('Ukuran file gambar maksimal 5 MB.', 400);
        }

        $tmpName = (string)($file['tmp_name'] ?? '');
        if ($tmpName === '' || !is_file($tmpName)) {
            throw new RuntimeException('Berkas unggahan tidak ditemukan.', 400);
        }

        $finfo = new finfo(FILEINFO_MIME_TYPE);
        $mime = (string)($finfo->file($tmpName) ?: '');
        if (!isset(self::ALLOWED_MIMES[$mime]) || @getimagesize($tmpName) === false) {
            throw new RuntimeException('Format file tidak didukung. Unggah gambar JPG, PNG, WEBP, atau GIF.', 400);
        }

        $cleanSub = trim($subFolder, '/\\');
        $uploadDir = dirname(__DIR__, 2) . DIRECTORY_SEPARATOR . 'uploads' . DIRECTORY_SEPARATOR . $cleanSub;
        if (!is_dir($uploadDir) && !@mkdir($uploadDir, 0755, true)) {
            throw new RuntimeException('Direktori penyimpanan berkas tidak dapat dibuat.', 500);
        }

        $ext = self::ALLOWED_MIMES[$mime];
        $fileName = sprintf('%s_%d_%d_%s.%s', $prefix, $userId, time(), bin2hex(random_bytes(4)), $ext);
        $destAbs = $uploadDir . DIRECTORY_SEPARATOR . $fileName;

        if (!@move_uploaded_file($tmpName, $destAbs)) {
            throw new RuntimeException('Gagal menyimpan file gambar di server.', 500);
        }

        return 'uploads/' . $cleanSub . '/' . $fileName;
    }

    public static function deleteFileInSubfolder(?string $relativePath, string $subFolder): void
    {
        if (!$relativePath) {
            return;
        }
        $cleanSub = trim($subFolder, '/\\');
        $baseDir = realpath(dirname(__DIR__, 2) . DIRECTORY_SEPARATOR . 'uploads' . DIRECTORY_SEPARATOR . $cleanSub);
        if ($baseDir === false) {
            return;
        }
        $targetPath = realpath(dirname(__DIR__, 2) . DIRECTORY_SEPARATOR . ltrim($relativePath, '/\\'));
        if ($targetPath !== false && str_starts_with($targetPath, $baseDir . DIRECTORY_SEPARATOR) && is_file($targetPath)) {
            @unlink($targetPath);
        }
    }
}
