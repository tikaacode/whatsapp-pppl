<?php
/**
 * WhatsApp (PPPL) - Entry Point Kontak & Percakapan (delegasi ke MessageController)
 * Penulis: Muhammad Zaldy Syah Firaz (NIM: 10241054)
 */

require_once __DIR__ . '/messages.php';

if (basename($_SERVER['PHP_SELF'] ?? '') === 'contacts.php') {
    header('Content-Type: application/json; charset=utf-8');

    $userId = SessionService::requireAuth();
    $input = SessionService::getRequestInput();
    $action = (string)($input['action'] ?? 'list');

    try {
        switch ($action) {
            case 'list':
                MessageController::listContacts($userId);
                break;
            case 'add':
                MessageController::addContact($userId, $input);
                break;
            case 'start_conversation':
                MessageController::startConversation($userId, $input);
                break;
            default:
                SessionService::jsonResponse(['success' => false, 'message' => 'Aksi tidak dikenali.'], 400);
        }
    } catch (PDOException $e) {
        error_log('[Contacts API DB Error] ' . $e->getMessage());
        SessionService::jsonResponse(['success' => false, 'message' => 'Terjadi kendala pada database.'], 500);
    } catch (Throwable $e) {
        error_log('[Contacts API Error] ' . $e->getMessage());
        SessionService::jsonResponse(['success' => false, 'message' => 'Terjadi kesalahan pada server.'], 500);
    }
    exit;
}
