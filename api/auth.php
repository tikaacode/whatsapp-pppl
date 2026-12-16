<?php
/**
 * WhatsApp (PPPL) - Entry Point Autentikasi (delegasi ke AuthController / SessionService / OTPService)
 * Penulis: Tika Mila Wahyuni (NIM: 10241070)
 */

require_once __DIR__ . '/controllers/AuthController.php';

SessionService::boot();

// Helper global kompatibel bagi modul lain
function waGetDb(): PDO { return SessionService::getDb(); }
function getCurrentUserId(): ?int { return SessionService::getCurrentUserId(); }
function clearAuthSession(): void { SessionService::clearSession(); }
function getCurrentUser(): ?array { return SessionService::getCurrentUser(); }
function requireAuth(): int { return SessionService::requireAuth(); }
function requirePostMethod(string $message = 'Metode HTTP tidak diizinkan. Gunakan POST.'): void { SessionService::requirePostMethod($message); }
function touchUserLastSeen(PDO $pdo, int $userId): void { SessionService::touchLastSeen($pdo, $userId); }
function normalizePhoneNumber(string $phone): string { return OTPService::normalizePhone($phone); }

if (basename($_SERVER['PHP_SELF'] ?? '') === 'auth.php') {
    header('Content-Type: application/json; charset=utf-8');
    $input = SessionService::getRequestInput();
    $action = (string)($input['action'] ?? 'me');

    try {
        switch ($action) {
            case 'send_otp':
                AuthController::sendOtp($input);
                break;
            case 'verify_otp':
                AuthController::verifyOtp($input);
                break;
            case 'me':
            case 'check_session':
                AuthController::me();
                break;
            case 'logout':
                AuthController::logout();
                break;
            case 'update_profile':
                AuthController::updateProfile($input);
                break;
            default:
                SessionService::jsonResponse(['success' => false, 'message' => 'Aksi autentikasi tidak dikenali.'], 400);
        }
    } catch (PDOException $e) {
        error_log('[Auth API DB Error] ' . $e->getMessage());
        SessionService::jsonResponse(['success' => false, 'message' => 'Terjadi kendala pada koneksi database. Silakan coba lagi.'], 500);
    } catch (Throwable $e) {
        error_log('[Auth API Error] ' . $e->getMessage());
        SessionService::jsonResponse(['success' => false, 'message' => 'Terjadi kesalahan pada server.'], 500);
    }
    exit;
}
