<?php
/**
 * WhatsApp (PPPL) - AuthController (SDD Class Diagram: SKPL-F-001)
 * Menangani alur login OTP, pemblokiran cooldown 5x gagal, sesi, dan pembaruan profil (nama, bio, avatar).
 */

require_once dirname(__DIR__) . '/services/SessionService.php';
require_once dirname(__DIR__) . '/services/OTPService.php';
require_once dirname(__DIR__) . '/services/StorageService.php';

class AuthController
{
    public static function sendOtp(array $input): void
    {
        SessionService::requirePostMethod('Gunakan metode POST untuk mengirim kode OTP.');
        $pdo = SessionService::getDb();
        $rawPhone = (string)($input['phone'] ?? $input['phone_number'] ?? $input['no_telepon'] ?? '');
        $phone = OTPService::normalizePhone($rawPhone);

        if (!OTPService::isValidPhone($phone)) {
            SessionService::jsonResponse([
                'success' => false,
                'message' => 'Nomor telepon tidak valid. Masukkan nomor telepon dengan benar (8-20 digit).',
            ], 400);
        }

        $retryAfter = OTPService::getRemainingBlockSeconds($phone);
        if ($retryAfter > 0) {
            SessionService::jsonResponse([
                'success'     => false,
                'blocked'     => true,
                'retry_after' => $retryAfter,
                'message'     => sprintf(
                    'Nomor ini diblokir sementara karena terlalu banyak percobaan gagal. Coba lagi dalam %d detik.',
                    $retryAfter
                ),
            ], 429);
        }

        $otpCode = OTPService::generateOtp($phone);

        $stmt = $pdo->prepare('SELECT id_pengguna, nama_profil, foto_profil FROM tbl_pengguna WHERE no_telepon = :phone LIMIT 1');
        $stmt->execute([':phone' => $phone]);
        $user = $stmt->fetch(PDO::FETCH_ASSOC);

        $respData = [
            'phone'         => $phone,
            'is_registered' => (bool)$user,
            'nama_profil'   => $user['nama_profil'] ?? null,
        ];
        if (APP_DEMO_MODE) {
            $respData['otp_debug'] = $otpCode;
        }

        SessionService::jsonResponse([
            'success' => true,
            'message' => 'Kode verifikasi 6 digit telah dikirimkan ke nomor ' . $phone,
            'data'    => $respData,
        ]);
    }

    public static function verifyOtp(array $input): void
    {
        SessionService::requirePostMethod('Gunakan metode POST untuk memverifikasi kode OTP.');
        $pdo = SessionService::getDb();
        $rawPhone = (string)($input['phone'] ?? $input['phone_number'] ?? $input['no_telepon'] ?? '');
        $phone = OTPService::normalizePhone($rawPhone);
        $otpInput = trim((string)($input['otp'] ?? $input['otp_code'] ?? ''));
        $namaProfil = trim((string)($input['nama_profil'] ?? ''));

        if (!OTPService::isValidPhone($phone)) {
            SessionService::jsonResponse([
                'success' => false,
                'message' => 'Nomor telepon tidak valid.',
            ], 400);
        }

        if ($otpInput === '' || !preg_match('/^\d{6}$/', $otpInput)) {
            SessionService::jsonResponse([
                'success' => false,
                'message' => 'Kode OTP 6 digit wajib diisi.',
            ], 400);
        }

        $verify = OTPService::verifyOtp($phone, $otpInput);
        if (!$verify['ok']) {
            SessionService::jsonResponse([
                'success'       => false,
                'blocked'       => $verify['blocked'],
                'retry_after'   => $verify['retry_after'],
                'attempts_left' => $verify['attempts_left'],
                'message'       => $verify['message'],
            ], $verify['blocked'] ? 429 : 400);
        }

        $stmt = $pdo->prepare('SELECT * FROM tbl_pengguna WHERE no_telepon = :phone LIMIT 1');
        $stmt->execute([':phone' => $phone]);
        $user = $stmt->fetch(PDO::FETCH_ASSOC);
        $isNewUser = !$user;

        if (!$user) {
            $namaBaru = $namaProfil !== '' ? mb_substr($namaProfil, 0, 100) : 'Pengguna Baru (' . substr($phone, -4) . ')';
            $pdo->beginTransaction();
            try {
                $insertStmt = $pdo->prepare('
                    INSERT INTO tbl_pengguna (no_telepon, nama_profil, foto_profil, about, last_seen, created_at)
                    VALUES (:phone, :nama, NULL, :about, NOW(), NOW())
                ');
                $insertStmt->execute([
                    ':phone' => $phone,
                    ':nama'  => $namaBaru,
                    ':about' => 'Hey there! I am using WhatsApp.',
                ]);

                $newId = (int)$pdo->lastInsertId();

                // 1. Tambahkan seluruh pengguna lama ke buku kontak pengguna baru
                $seedOutgoing = $pdo->prepare('
                    INSERT IGNORE INTO tbl_kontak (id_pemilik, id_pengguna_kontak, nama_kontak, created_at)
                    SELECT :owner_id, id_pengguna, nama_profil, NOW()
                    FROM tbl_pengguna
                    WHERE id_pengguna <> :self_id
                ');
                $seedOutgoing->execute([':owner_id' => $newId, ':self_id' => $newId]);

                // 2. Tambahkan pengguna baru ke buku kontak pengguna lama agar chat dua arah langsung muncul
                $seedIncoming = $pdo->prepare('
                    INSERT IGNORE INTO tbl_kontak (id_pemilik, id_pengguna_kontak, nama_kontak, created_at)
                    SELECT id_pengguna, :new_contact_id, :new_contact_name, NOW()
                    FROM tbl_pengguna
                    WHERE id_pengguna <> :self_id
                ');
                $seedIncoming->execute([
                    ':new_contact_id'   => $newId,
                    ':new_contact_name' => $namaBaru,
                    ':self_id'          => $newId,
                ]);

                $pdo->commit();
            } catch (Throwable $txErr) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                throw $txErr;
            }

            $stmt = $pdo->prepare('SELECT * FROM tbl_pengguna WHERE id_pengguna = :id LIMIT 1');
            $stmt->execute([':id' => $newId]);
            $user = $stmt->fetch(PDO::FETCH_ASSOC);
        } else {
            SessionService::touchLastSeen($pdo, (int)$user['id_pengguna']);
        }

        $needsProfileSetup = ($isNewUser && $namaProfil === '')
            || str_starts_with((string)($user['nama_profil'] ?? ''), 'Pengguna Baru (');

        SessionService::createUserSession($user, $needsProfileSetup);

        SessionService::jsonResponse([
            'success' => true,
            'message' => 'Verifikasi nomor telepon berhasil. Sesi masuk telah aktif.',
            'data'    => [
                'id_pengguna'         => (int)$user['id_pengguna'],
                'no_telepon'          => $user['no_telepon'],
                'nama_profil'         => $user['nama_profil'],
                'foto_profil'         => $user['foto_profil'],
                'about'               => $user['about'],
                'is_new_user'         => $isNewUser,
                'needs_profile_setup' => $needsProfileSetup,
            ],
        ]);
    }

    public static function me(): void
    {
        $userId = SessionService::getCurrentUserId();
        if (!$userId) {
            SessionService::jsonResponse([
                'success'       => true,
                'authenticated' => false,
                'message'       => 'Tidak ada sesi aktif.',
            ]);
        }

        $user = SessionService::getCurrentUser();
        if (!$user) {
            SessionService::clearSession();
            SessionService::jsonResponse([
                'success'       => true,
                'authenticated' => false,
                'message'       => 'Sesi tidak valid atau akun tidak ditemukan.',
            ]);
        }

        SessionService::jsonResponse([
            'success'       => true,
            'authenticated' => true,
            'data'          => $user,
        ]);
    }

    public static function logout(): void
    {
        SessionService::requirePostMethod('Gunakan metode POST untuk keluar.');
        SessionService::clearSession();
        SessionService::jsonResponse([
            'success' => true,
            'message' => 'Anda telah berhasil keluar (logout).',
        ]);
    }

    public static function updateProfile(array $input): void
    {
        SessionService::requirePostMethod('Gunakan metode POST untuk memperbarui profil.');
        $userId = SessionService::requireAuth();
        $pdo = SessionService::getDb();
        $namaProfil = trim((string)($input['nama_profil'] ?? ''));

        if ($namaProfil === '' || mb_strlen($namaProfil) > 100) {
            SessionService::jsonResponse([
                'success' => false,
                'message' => 'Nama profil wajib diisi (maksimal 100 karakter).',
            ], 400);
        }

        $hasAboutParam = array_key_exists('about', $input);
        $aboutVal = $hasAboutParam ? trim((string)$input['about']) : null;
        if ($aboutVal !== null && mb_strlen($aboutVal) > 255) {
            SessionService::jsonResponse([
                'success' => false,
                'message' => 'Bio/About maksimal 255 karakter.',
            ], 400);
        }
        if ($aboutVal === '') {
            $aboutVal = 'Hey there! I am using WhatsApp.';
        }

        $stmtOld = $pdo->prepare('SELECT foto_profil FROM tbl_pengguna WHERE id_pengguna = :id LIMIT 1');
        $stmtOld->execute([':id' => $userId]);
        $oldPhoto = (string)($stmtOld->fetchColumn() ?: '');

        $removeAvatar = !empty($input['remove_avatar']) && $input['remove_avatar'] !== '0' && $input['remove_avatar'] !== 'false';
        $newPhotoPath = null;
        $photoChanged = false;

        if (!empty($_FILES['avatar_file']) && ($_FILES['avatar_file']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
            try {
                $newPhotoPath = StorageService::storeUploadedImage($_FILES['avatar_file'], 'avatars', 'avatar', $userId);
                $photoChanged = true;
            } catch (RuntimeException $e) {
                $code = ($e->getCode() >= 400 && $e->getCode() < 600) ? (int)$e->getCode() : 400;
                SessionService::jsonResponse(['success' => false, 'message' => $e->getMessage()], $code);
            }
        } elseif ($removeAvatar) {
            $newPhotoPath = null;
            $photoChanged = true;
        }

        $setClauses = ['nama_profil = :nama', 'last_seen = NOW()'];
        $params = [':nama' => $namaProfil, ':id' => $userId];

        if ($hasAboutParam) {
            $setClauses[] = 'about = :about';
            $params[':about'] = $aboutVal;
        }
        if ($photoChanged) {
            $setClauses[] = 'foto_profil = :foto';
        }

        $sql = 'UPDATE tbl_pengguna SET ' . implode(', ', $setClauses) . ' WHERE id_pengguna = :id';
        $updStmt = $pdo->prepare($sql);
        foreach ($params as $k => $v) {
            $updStmt->bindValue($k, $v, $k === ':id' ? PDO::PARAM_INT : PDO::PARAM_STR);
        }
        if ($photoChanged) {
            $updStmt->bindValue(':foto', $newPhotoPath, $newPhotoPath !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        }
        $updStmt->execute();

        if ($photoChanged) {
            if ($oldPhoto !== '' && $oldPhoto !== $newPhotoPath) {
                StorageService::deleteFileInSubfolder($oldPhoto, 'avatars');
            }
            $_SESSION['user_avatar'] = $newPhotoPath;
        }

        $syncContacts = $pdo->prepare('
            UPDATE tbl_kontak
            SET nama_kontak = :nama
            WHERE id_pengguna_kontak = :id
        ');
        $syncContacts->execute([
            ':nama' => $namaProfil,
            ':id'   => $userId,
        ]);

        $_SESSION['user_name'] = $namaProfil;
        unset($_SESSION['needs_profile_setup']);

        SessionService::jsonResponse([
            'success' => true,
            'message' => 'Profil berhasil diperbarui.',
            'data'    => SessionService::getCurrentUser(),
        ]);
    }
}
