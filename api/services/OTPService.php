<?php
/**
 * WhatsApp (PPPL) - OTPService (SDD Class Diagram: SKPL-F-001)
 * Menangani normalisasi nomor telepon, pembangkitan OTP 6 digit, verifikasi OTP,
 * serta pemblokiran cooldown sementara setelah 5 kali percobaan gagal (OTPBlocked_Event).
 */

class OTPService
{
    public const MAX_ATTEMPTS = 5;
    public const OTP_TTL_SECONDS = 300;      // 5 menit
    public const BLOCK_SECONDS = 300;        // 5 menit cooldown blokir

    public static function normalizePhone(string $phone): string
    {
        $clean = preg_replace('/[^\d+]/', '', trim($phone));
        if ($clean === '') {
            return '';
        }

        if (str_starts_with($clean, '+62')) {
            $rest = ltrim(substr($clean, 3), '0');
            return '0' . $rest;
        }
        if (str_starts_with($clean, '62') && strlen($clean) > 10) {
            $rest = ltrim(substr($clean, 2), '0');
            return '0' . $rest;
        }
        if (str_starts_with($clean, '+')) {
            $digits = preg_replace('/\D/', '', substr($clean, 1));
            return $digits !== '' ? '+' . $digits : '';
        }

        return preg_replace('/\D/', '', $clean);
    }

    public static function isValidPhone(string $normalized): bool
    {
        if ($normalized === '') {
            return false;
        }
        $digitLen = strlen(preg_replace('/\D/', '', $normalized));
        return $digitLen >= 8 && strlen($normalized) <= 20;
    }

    private static function getLockFilePath(): string
    {
        return rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'whatsnew_otp_blocks.json';
    }

    private static function readBlockStore(): array
    {
        $path = self::getLockFilePath();
        if (!is_file($path)) {
            return [];
        }
        $raw = @file_get_contents($path);
        $data = is_string($raw) ? json_decode($raw, true) : [];
        if (!is_array($data)) {
            return [];
        }
        $now = time();
        return array_filter($data, static fn($until) => is_int($until) && $until > $now);
    }

    private static function writeBlockStore(array $blocks): void
    {
        $path = self::getLockFilePath();
        @file_put_contents($path, json_encode($blocks), LOCK_EX);
    }

    /**
     * Mengembalikan sisa detik pemblokiran (> 0 jika sedang diblokir).
     */
    public static function getRemainingBlockSeconds(string $phone): int
    {
        $now = time();
        $sessionUntil = (int)($_SESSION['otp_blocks'][$phone] ?? 0);
        $store = self::readBlockStore();
        $storeUntil = (int)($store[$phone] ?? 0);
        $until = max($sessionUntil, $storeUntil);

        if ($until <= $now) {
            unset($_SESSION['otp_blocks'][$phone]);
            return 0;
        }
        return $until - $now;
    }

    public static function blockPhone(string $phone, int $seconds = self::BLOCK_SECONDS): int
    {
        $until = time() + $seconds;
        if (!isset($_SESSION['otp_blocks']) || !is_array($_SESSION['otp_blocks'])) {
            $_SESSION['otp_blocks'] = [];
        }
        $_SESSION['otp_blocks'][$phone] = $until;

        $store = self::readBlockStore();
        $store[$phone] = $until;
        self::writeBlockStore($store);

        unset($_SESSION['pending_otp']);
        return $seconds;
    }

    public static function clearBlock(string $phone): void
    {
        unset($_SESSION['otp_blocks'][$phone]);
        $store = self::readBlockStore();
        if (isset($store[$phone])) {
            unset($store[$phone]);
            self::writeBlockStore($store);
        }
    }

    public static function generateOtp(string $phone): string
    {
        $otpCode = strval(random_int(100000, 999999));
        $_SESSION['pending_otp'] = [
            'phone'      => $phone,
            'otp'        => $otpCode,
            'attempts'   => 0,
            'created_at' => time(),
            'expires_at' => time() + self::OTP_TTL_SECONDS,
        ];
        return $otpCode;
    }

    /**
     * Verifikasi OTP dan tangani hitung percobaan gagal / cooldown blokir.
     *
     * @return array{ok:bool, blocked:bool, retry_after:int, attempts_left:int, message:string}
     */
    public static function verifyOtp(string $phone, string $otpInput): array
    {
        $remainingBlock = self::getRemainingBlockSeconds($phone);
        if ($remainingBlock > 0) {
            return [
                'ok'            => false,
                'blocked'       => true,
                'retry_after'   => $remainingBlock,
                'attempts_left' => 0,
                'message'       => 'Nomor diblokir sementara karena terlalu banyak percobaan OTP gagal. Coba lagi nanti.',
            ];
        }

        $pending = $_SESSION['pending_otp'] ?? null;
        if (!is_array($pending) || ($pending['phone'] ?? '') !== $phone) {
            return [
                'ok'            => false,
                'blocked'       => false,
                'retry_after'   => 0,
                'attempts_left' => self::MAX_ATTEMPTS,
                'message'       => 'Sesi kode OTP tidak ditemukan atau sudah kedaluwarsa. Minta kode baru.',
            ];
        }

        if (time() > (int)($pending['expires_at'] ?? 0)) {
            unset($_SESSION['pending_otp']);
            return [
                'ok'            => false,
                'blocked'       => false,
                'retry_after'   => 0,
                'attempts_left' => self::MAX_ATTEMPTS,
                'message'       => 'Kode OTP sudah kedaluwarsa. Silakan kirim ulang kode OTP.',
            ];
        }

        if (hash_equals((string)($pending['otp'] ?? ''), $otpInput)) {
            unset($_SESSION['pending_otp']);
            self::clearBlock($phone);
            return [
                'ok'            => true,
                'blocked'       => false,
                'retry_after'   => 0,
                'attempts_left' => self::MAX_ATTEMPTS,
                'message'       => 'Kode OTP valid.',
            ];
        }

        $attempts = (int)($pending['attempts'] ?? 0) + 1;
        $_SESSION['pending_otp']['attempts'] = $attempts;

        if ($attempts >= self::MAX_ATTEMPTS) {
            $retryAfter = self::blockPhone($phone, self::BLOCK_SECONDS);
            return [
                'ok'            => false,
                'blocked'       => true,
                'retry_after'   => $retryAfter,
                'attempts_left' => 0,
                'message'       => 'Terlalu banyak percobaan OTP gagal (5x). Nomor diblokir sementara selama 5 menit.',
            ];
        }

        $left = self::MAX_ATTEMPTS - $attempts;
        return [
            'ok'            => false,
            'blocked'       => false,
            'retry_after'   => 0,
            'attempts_left' => $left,
            'message'       => sprintf('Kode OTP salah. Sisa %d percobaan sebelum diblokir sementara.', $left),
        ];
    }
}
