<?php
/**
 * WhatsApp (PPPL) - Entry Point Status 24 Jam & Privasi Audiens (delegasi ke StatusController)
 * Pengembang: Raihandy Wijaya (NIM: 10241064)
 */

require_once __DIR__ . '/messages.php';
require_once __DIR__ . '/controllers/StatusController.php';

function waCanUserViewStatus(PDO $pdo, int $statusId, int $ownerId, string $privasi, int $viewerId): bool
{
    return StatusController::canUserViewStatus($pdo, $statusId, $ownerId, $privasi, $viewerId);
}

if (basename($_SERVER['PHP_SELF'] ?? '') === 'status.php') {
    header('Content-Type: application/json; charset=utf-8');

    $userId = SessionService::requireAuth();
    $input = SessionService::getRequestInput();
    $action = (string)($input['action'] ?? 'feed');

    try {
        switch ($action) {
            case 'create':
                StatusController::create($userId, $input);
                break;
            case 'feed':
                StatusController::feed($userId);
                break;
            case 'view':
                StatusController::view($userId, $input);
                break;
            case 'viewers':
                StatusController::viewers($userId, $input);
                break;
            case 'delete':
                StatusController::delete($userId, $input);
                break;
            case 'contacts':
                StatusController::contacts($userId);
                break;
            default:
                SessionService::jsonResponse(['success' => false, 'message' => 'Aksi status tidak dikenali.'], 400);
        }
    } catch (PDOException $e) {
        error_log('[Status API DB Error] ' . $e->getMessage());
        SessionService::jsonResponse(['success' => false, 'message' => 'Terjadi kendala pada basis data.'], 500);
    } catch (Throwable $e) {
        error_log('[Status API Error] ' . $e->getMessage());
        SessionService::jsonResponse(['success' => false, 'message' => 'Terjadi kesalahan pada server.'], 500);
    }
    exit;
}
