<?php
/**
 * WhatsApp (PPPL) - API Web Push Notifications (NotificationService - VAPID RFC 8291/8292)
 *
 * Endpoint:
 *   GET  api/notifications.php?action=vapid_public_key -> ambil public key VAPID untuk PushManager.subscribe()
 *   POST api/notifications.php?action=subscribe        -> simpan subscription Web Push perangkat aktif
 *   POST api/notifications.php?action=unsubscribe      -> hapus subscription Web Push
 *   POST api/notifications.php?action=test             -> kirim notifikasi uji coba ke perangkat aktif
 */

require_once __DIR__ . '/auth.php';
require_once __DIR__ . '/services/NotificationService.php';

if (basename($_SERVER['PHP_SELF'] ?? '') === 'notifications.php') {
    header('Content-Type: application/json; charset=utf-8');

    $userId = SessionService::requireAuth();
    $input = SessionService::getRequestInput();
    $action = (string)($input['action'] ?? 'vapid_public_key');

    try {
        $pdo = SessionService::getDb();

        switch ($action) {
            case 'vapid_public_key':
                $vapid = NotificationService::getOrCreateVapidKeys();
                SessionService::jsonResponse([
                    'success'    => true,
                    'public_key' => $vapid['public_key'],
                ]);
                break;

            case 'subscribe':
                SessionService::requirePostMethod('Gunakan metode POST untuk berlangganan notifikasi.');
                $sub = is_array($input['subscription'] ?? null) ? $input['subscription'] : $input;
                $endpoint = (string)($sub['endpoint'] ?? '');
                $keys = is_array($sub['keys'] ?? null) ? $sub['keys'] : [];
                $p256dh = (string)($keys['p256dh'] ?? $input['p256dh'] ?? '');
                $authKey = (string)($keys['auth'] ?? $input['auth_key'] ?? '');
                $ua = (string)($_SERVER['HTTP_USER_AGENT'] ?? '');

                NotificationService::saveSubscription($pdo, $userId, $endpoint, $p256dh, $authKey, $ua);
                SessionService::jsonResponse([
                    'success' => true,
                    'message' => 'Notifikasi push latar belakang berhasil diaktifkan.',
                ]);
                break;

            case 'unsubscribe':
                SessionService::requirePostMethod('Gunakan metode POST untuk menonaktifkan notifikasi.');
                $endpoint = isset($input['endpoint']) ? (string)$input['endpoint'] : null;
                NotificationService::removeSubscription($pdo, $userId, $endpoint);
                SessionService::jsonResponse([
                    'success' => true,
                    'message' => 'Notifikasi push berhasil dinonaktifkan.',
                ]);
                break;

            case 'test':
                SessionService::requirePostMethod('Gunakan metode POST untuk mengirim tes notifikasi.');
                $stats = NotificationService::sendPushToUser($pdo, $userId, [
                    'title' => 'WhatsApp · Tes Notifikasi',
                    'body'  => 'Notifikasi push latar belakang aktif! Pesan masuk tetap tampil meski tab ditutup.',
                    'tag'   => 'whatsnew-test',
                    'url'   => './',
                ]);
                SessionService::jsonResponse([
                    'success' => true,
                    'message' => $stats['sent'] > 0
                        ? 'Notifikasi uji coba berhasil dikirim ke perangkat Anda.'
                        : 'Belum ada perangkat aktif atau layanan push menolak permintaan.',
                    'data'    => $stats,
                ]);
                break;

            default:
                SessionService::jsonResponse(['success' => false, 'message' => 'Aksi notifikasi tidak dikenali.'], 400);
        }
    } catch (RuntimeException $e) {
        $code = ($e->getCode() >= 400 && $e->getCode() < 600) ? (int)$e->getCode() : 400;
        SessionService::jsonResponse(['success' => false, 'message' => $e->getMessage()], $code);
    } catch (PDOException $e) {
        error_log('[Notifications API DB Error] ' . $e->getMessage());
        SessionService::jsonResponse(['success' => false, 'message' => 'Terjadi kendala pada basis data.'], 500);
    } catch (Throwable $e) {
        error_log('[Notifications API Error] ' . $e->getMessage());
        SessionService::jsonResponse(['success' => false, 'message' => 'Terjadi kesalahan pada server.'], 500);
    }
    exit;
}
