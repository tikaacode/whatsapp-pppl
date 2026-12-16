<?php
/**
 * WhatsApp (PPPL) - Entry Point Pesan & Enkripsi (delegasi ke MessageController / EncryptionService)
 * Penulis: Muhammad Zaldy Syah Firaz (NIM: 10241054)
 */

require_once __DIR__ . '/auth.php';
require_once __DIR__ . '/controllers/MessageController.php';

// Helper global kompatibel bagi modul lain
function waEncryptMessage(string $plain): string { return EncryptionService::encrypt($plain); }
function waDecryptMessage($blob): string { return EncryptionService::decrypt($blob); }
function waJsonResponse(array $payload, int $code = 200): void { SessionService::jsonResponse($payload, $code); }
function waGetJsonInput(): array { return SessionService::getRequestInput(); }
function waFormatChatTime(?string $timestamp): string { return MessageController::formatChatTime($timestamp); }
function waFormatTimeAgo(?string $datetime): string { return MessageController::formatTimeAgo($datetime); }
function waFindConversation(PDO $pdo, int $userA, int $userB): ?int { return MessageController::findConversation($pdo, $userA, $userB); }
function waUserInConversation(PDO $pdo, int $conversationId, int $userId): bool { return MessageController::userInConversation($pdo, $conversationId, $userId); }

if (basename($_SERVER['PHP_SELF'] ?? '') === 'messages.php') {
    header('Content-Type: application/json; charset=utf-8');

    $userId = SessionService::requireAuth();
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $input = SessionService::getRequestInput();
    $action = (string)($input['action'] ?? ($method === 'POST' ? 'send' : 'list'));

    try {
        switch ($action) {
            case 'send':
                MessageController::sendMessage($userId, $input);
                break;
            case 'list':
                MessageController::listMessages($userId, $input);
                break;
            default:
                SessionService::jsonResponse(['success' => false, 'message' => 'Aksi tidak dikenali.'], 400);
        }
    } catch (PDOException $e) {
        error_log('[Messages API DB Error] ' . $e->getMessage());
        SessionService::jsonResponse(['success' => false, 'message' => 'Terjadi kendala pada database.'], 500);
    } catch (Throwable $e) {
        error_log('[Messages API Error] ' . $e->getMessage());
        SessionService::jsonResponse(['success' => false, 'message' => 'Terjadi kesalahan pada server.'], 500);
    }
    exit;
}
