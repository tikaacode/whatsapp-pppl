<?php
/**
 * WhatsApp (PPPL) - SessionService (SDD Class Diagram: SKPL-F-001/002/003)
 * Mengelola inisialisasi sesi PHP, koneksi PDO tersinkronisasi timezone, dan helper autentikasi.
 */

class SessionService
{
    private static bool $dbTimezoneSynced = false;

    public static function boot(): void
    {
        if (session_status() === PHP_SESSION_NONE && PHP_SAPI !== 'cli') {
            session_set_cookie_params([
                'httponly' => true,
                'samesite' => 'Lax',
                'secure'   => (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'),
            ]);
            session_start();
        }

        $configFile = dirname(__DIR__, 2) . DIRECTORY_SEPARATOR . 'config' . DIRECTORY_SEPARATOR . 'database.local.php';
        if (file_exists($configFile)) {
            require_once $configFile;
        } else {
            require_once dirname(__DIR__, 2) . DIRECTORY_SEPARATOR . 'config' . DIRECTORY_SEPARATOR . 'database.example.php';
        }

        if (!defined('APP_TIMEZONE')) {
            define('APP_TIMEZONE', 'Asia/Makassar');
        }
        if (!defined('APP_DEMO_MODE')) {
            define('APP_DEMO_MODE', true);
        }
        date_default_timezone_set(APP_TIMEZONE);
    }

    public static function getDb(): PDO
    {
        $pdo = getDbConnection();
        if (!self::$dbTimezoneSynced) {
            try {
                $offset = (new DateTimeImmutable('now', new DateTimeZone(APP_TIMEZONE)))->format('P');
                $pdo->exec('SET time_zone = ' . $pdo->quote($offset));
            } catch (Throwable $e) {
                error_log('[SessionService] Gagal sinkronisasi timezone MySQL: ' . $e->getMessage());
            }
            self::$dbTimezoneSynced = true;
        }
        return $pdo;
    }

    public static function getCurrentUserId(): ?int
    {
        return isset($_SESSION['user_id']) ? (int)$_SESSION['user_id'] : null;
    }

    public static function createUserSession(array $user, bool $needsProfileSetup = false): void
    {
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_regenerate_id(true);
        }
        $_SESSION['user_id']             = (int)$user['id_pengguna'];
        $_SESSION['user_phone']          = $user['no_telepon'];
        $_SESSION['user_name']           = $user['nama_profil'];
        $_SESSION['user_avatar']         = $user['foto_profil'] ?? null;
        $_SESSION['needs_profile_setup'] = $needsProfileSetup;
    }

    public static function clearSession(): void
    {
        $_SESSION = [];
        if (ini_get('session.use_cookies') && PHP_SAPI !== 'cli') {
            $params = session_get_cookie_params();
            setcookie(
                session_name(),
                '',
                time() - 42000,
                $params['path'],
                $params['domain'],
                $params['secure'],
                $params['httponly']
            );
        }
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_destroy();
        }
    }

    public static function getCurrentUser(): ?array
    {
        $userId = self::getCurrentUserId();
        if (!$userId) {
            return null;
        }

        try {
            $pdo = self::getDb();
            $stmt = $pdo->prepare('
                SELECT id_pengguna, no_telepon, nama_profil, foto_profil, about, last_seen
                FROM tbl_pengguna
                WHERE id_pengguna = :id
                LIMIT 1
            ');
            $stmt->execute([':id' => $userId]);
            $user = $stmt->fetch(PDO::FETCH_ASSOC);
            if (!$user) {
                return null;
            }
            $user['id_pengguna'] = (int)$user['id_pengguna'];
            $user['needs_profile_setup'] = !empty($_SESSION['needs_profile_setup'])
                || str_starts_with((string)($user['nama_profil'] ?? ''), 'Pengguna Baru (');
            return $user;
        } catch (Throwable $e) {
            error_log('[SessionService] Gagal mengambil profil user aktif: ' . $e->getMessage());
            return null;
        }
    }

    public static function requireAuth(): int
    {
        $userId = self::getCurrentUserId();
        if (!$userId) {
            self::jsonResponse([
                'success' => false,
                'message' => 'Sesi login tidak valid atau telah kedaluwarsa. Silakan masuk kembali.',
            ], 401);
        }
        return $userId;
    }

    public static function requirePostMethod(string $message = 'Metode HTTP tidak diizinkan. Gunakan POST.'): void
    {
        if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
            self::jsonResponse([
                'success' => false,
                'message' => $message,
            ], 405);
        }
    }

    public static function touchLastSeen(PDO $pdo, int $userId): void
    {
        try {
            $stmt = $pdo->prepare('UPDATE tbl_pengguna SET last_seen = NOW() WHERE id_pengguna = :id');
            $stmt->execute([':id' => $userId]);
        } catch (Throwable $e) {
            error_log('[SessionService] Gagal memperbarui last_seen: ' . $e->getMessage());
        }
    }

    public static function getRequestInput(): array
    {
        $raw = file_get_contents('php://input');
        $json = ($raw !== false && $raw !== '') ? json_decode($raw, true) : [];
        if (!is_array($json)) {
            $json = [];
        }
        return array_merge($_GET, $_POST, $json);
    }

    public static function jsonResponse(array $payload, int $code = 200): void
    {
        if (!headers_sent()) {
            header('Content-Type: application/json; charset=utf-8');
        }
        http_response_code($code);
        echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
        exit;
    }
}
