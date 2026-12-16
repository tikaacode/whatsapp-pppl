<?php
/**
 * WhatsApp (PPPL) - API Pertukaran Kunci Publik E2EE (tbl_kunci_publik)
 *
 * Endpoint:
 *   POST api/keys.php?action=register             -> simpan identity_key, signed_prekey, one_time_prekey
 *   GET  api/keys.php?action=bundle&user_id={id}  -> ambil bundel kunci publik milik kontak target
 *   GET  api/keys.php?action=vault                -> ambil Encrypted Key Vault milik pengguna aktif
 *   POST api/keys.php?action=save_vault           -> simpan Encrypted Key Vault milik pengguna aktif (jika belum ada)
 */

require_once __DIR__ . '/auth.php';
require_once __DIR__ . '/services/EncryptionService.php';

if (basename($_SERVER['PHP_SELF'] ?? '') === 'keys.php') {
    header('Content-Type: application/json; charset=utf-8');

    $userId = SessionService::requireAuth();
    $input = SessionService::getRequestInput();
    $action = (string)($input['action'] ?? 'bundle');

    try {
        $pdo = SessionService::getDb();

        switch ($action) {
            case 'register':
                SessionService::requirePostMethod('Gunakan metode POST untuk mendaftarkan kunci publik.');
                $identityKey = trim((string)($input['identity_key'] ?? ''));
                $signedPrekey = isset($input['signed_prekey']) ? trim((string)$input['signed_prekey']) : null;
                $oneTimePrekey = isset($input['one_time_prekey']) ? trim((string)$input['one_time_prekey']) : null;

                if ($identityKey === '' || strlen($identityKey) > 1024) {
                    SessionService::jsonResponse([
                        'success' => false,
                        'message' => 'identity_key tidak valid.',
                    ], 400);
                }

                $saved = EncryptionService::registerPublicKeys(
                    $pdo,
                    $userId,
                    $identityKey,
                    $signedPrekey,
                    $oneTimePrekey
                );

                SessionService::jsonResponse([
                    'success' => true,
                    'message' => 'Bundel kunci publik E2EE berhasil didaftarkan.',
                    'data'    => [
                        'user_id' => $userId,
                        'keys'    => array_keys($saved),
                    ],
                ]);
                break;

            case 'bundle':
                $targetUserId = isset($input['user_id']) ? (int)$input['user_id'] : $userId;
                if ($targetUserId <= 0) {
                    SessionService::jsonResponse([
                        'success' => false,
                        'message' => 'user_id tidak valid.',
                    ], 400);
                }

                $bundle = EncryptionService::getPublicKeyBundle($pdo, $targetUserId);
                SessionService::jsonResponse([
                    'success' => true,
                    'data'    => $bundle,
                ]);
                break;

            case 'vault':
                $vault = EncryptionService::getKeyVault($pdo, $userId);
                SessionService::jsonResponse([
                    'success' => true,
                    'data'    => [
                        'vault' => $vault,
                    ],
                ]);
                break;

            case 'save_vault':
                SessionService::requirePostMethod('Gunakan metode POST untuk menyimpan vault kunci E2EE.');
                $vaultInput = $input['vault'] ?? null;
                if (
                    !is_array($vaultInput)
                    || empty($vaultInput['publicKeyB64'])
                    || !is_string($vaultInput['publicKeyB64'])
                    || strlen($vaultInput['publicKeyB64']) > 1024
                    || empty($vaultInput['privateJwk'])
                    || !is_array($vaultInput['privateJwk'])
                ) {
                    SessionService::jsonResponse([
                        'success' => false,
                        'message' => 'Data vault kunci E2EE tidak valid.',
                    ], 400);
                }

                $storedVault = EncryptionService::saveKeyVault($pdo, $userId, $vaultInput);
                SessionService::jsonResponse([
                    'success' => true,
                    'message' => 'Vault kunci E2EE berhasil disinkronkan.',
                    'data'    => [
                        'vault' => $storedVault,
                    ],
                ]);
                break;

            default:
                SessionService::jsonResponse(['success' => false, 'message' => 'Aksi kunci publik tidak dikenali.'], 400);
        }
    } catch (PDOException $e) {
        error_log('[Keys API DB Error] ' . $e->getMessage());
        SessionService::jsonResponse(['success' => false, 'message' => 'Terjadi kendala pada basis data.'], 500);
    } catch (Throwable $e) {
        error_log('[Keys API Error] ' . $e->getMessage());
        SessionService::jsonResponse(['success' => false, 'message' => 'Terjadi kesalahan pada server.'], 500);
    }
    exit;
}
