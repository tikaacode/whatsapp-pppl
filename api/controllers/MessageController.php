<?php
/**
 * WhatsApp (PPPL) - MessageController (SDD Class Diagram: SKPL-F-002)
 * Menangani daftar kontak/percakapan, pembuatan percakapan, pengiriman pesan terenkripsi,
 * pembacaan riwayat pesan + status centang, serta pemicu Web Push Notification ke penerima.
 */

require_once dirname(__DIR__) . '/services/SessionService.php';
require_once dirname(__DIR__) . '/services/OTPService.php';
require_once dirname(__DIR__) . '/services/EncryptionService.php';
require_once dirname(__DIR__) . '/services/NotificationService.php';

class MessageController
{
    public static function formatChatTime(?string $timestamp): string
    {
        if (!$timestamp) {
            return '';
        }
        $t = strtotime($timestamp);
        if ($t === false) {
            return '';
        }
        if (date('Y-m-d', $t) === date('Y-m-d')) {
            return date('H:i', $t);
        }
        if (date('Y-m-d', $t) === date('Y-m-d', strtotime('-1 day'))) {
            return 'Kemarin';
        }
        return date('d/m/Y', $t);
    }

    public static function formatTimeAgo(?string $datetime): string
    {
        if (!$datetime) {
            return 'Baru saja';
        }
        $time = strtotime($datetime);
        if ($time === false) {
            return 'Baru saja';
        }
        $diff = max(0, time() - $time);

        if ($diff < 60) {
            return 'Baru saja';
        }
        if ($diff < 3600) {
            return floor($diff / 60) . ' menit lalu';
        }
        if ($diff < 86400) {
            return floor($diff / 3600) . ' jam lalu';
        }
        if ($diff < 172800) {
            return 'Kemarin pukul ' . date('H:i', $time);
        }
        return date('d/m/Y H:i', $time);
    }

    public static function findConversation(PDO $pdo, int $userA, int $userB): ?int
    {
        $stmt = $pdo->prepare('
            SELECT id_percakapan FROM tbl_percakapan
            WHERE (id_pengguna_1 = :a1 AND id_pengguna_2 = :b1)
               OR (id_pengguna_1 = :b2 AND id_pengguna_2 = :a2)
            LIMIT 1
        ');
        $stmt->execute([':a1' => $userA, ':b1' => $userB, ':b2' => $userB, ':a2' => $userA]);
        $id = $stmt->fetchColumn();
        return $id ? (int)$id : null;
    }

    public static function userInConversation(PDO $pdo, int $conversationId, int $userId): bool
    {
        $stmt = $pdo->prepare('
            SELECT 1 FROM tbl_percakapan
            WHERE id_percakapan = :c AND (id_pengguna_1 = :u1 OR id_pengguna_2 = :u2)
            LIMIT 1
        ');
        $stmt->execute([':c' => $conversationId, ':u1' => $userId, ':u2' => $userId]);
        return (bool)$stmt->fetchColumn();
    }

    public static function findConversationPeer(PDO $pdo, int $conversationId, int $userId): ?int
    {
        $stmt = $pdo->prepare('
            SELECT CASE WHEN id_pengguna_1 = :u1 THEN id_pengguna_2 ELSE id_pengguna_1 END AS peer_id
            FROM tbl_percakapan
            WHERE id_percakapan = :c AND (id_pengguna_1 = :u2 OR id_pengguna_2 = :u3)
            LIMIT 1
        ');
        $stmt->execute([':u1' => $userId, ':c' => $conversationId, ':u2' => $userId, ':u3' => $userId]);
        $peer = $stmt->fetchColumn();
        return $peer ? (int)$peer : null;
    }

    public static function formatMessage(array $row, int $currentUserId): array
    {
        $ts = strtotime((string)$row['created_at']);
        return [
            'id'              => (int)$row['id_pesan'],
            'conversation_id' => (int)$row['id_percakapan'],
            'sender_id'       => (int)$row['id_pengirim'],
            'is_mine'         => ((int)$row['id_pengirim'] === $currentUserId),
            'text'            => EncryptionService::decrypt($row['isi_terenkripsi']),
            'status'          => $row['status_pesan'],
            'created_at'      => $row['created_at'],
            'time'            => $ts ? date('H:i', $ts) : '',
        ];
    }

    public static function listContacts(int $userId): void
    {
        $pdo = SessionService::getDb();

        $markDelivered = $pdo->prepare("
            UPDATE tbl_pesan m
            JOIN tbl_percakapan c ON c.id_percakapan = m.id_percakapan
            SET m.status_pesan = 'diterima',
                m.diterima_at = COALESCE(m.diterima_at, NOW())
            WHERE (c.id_pengguna_1 = :uid_d1 OR c.id_pengguna_2 = :uid_d2)
              AND m.id_pengirim <> :uid_d3
              AND m.status_pesan = 'terkirim'
        ");
        $markDelivered->execute([
            ':uid_d1' => $userId,
            ':uid_d2' => $userId,
            ':uid_d3' => $userId,
        ]);

        $stmt = $pdo->prepare("
            SELECT
                k.id_kontak,
                k.nama_kontak,
                COALESCE(NULLIF(k.nama_kontak, ''), p.no_telepon)  AS display_name,
                p.id_pengguna                                      AS contact_user_id,
                p.no_telepon,
                p.nama_profil,
                p.foto_profil,
                p.about,
                p.last_seen,
                c.id_percakapan,
                m.id_pesan                                         AS last_message_id,
                m.id_pengirim                                      AS last_sender_id,
                m.isi_terenkripsi                                  AS last_message_blob,
                m.created_at                                       AS last_message_time,
                m.status_pesan                                     AS last_message_status,
                (
                    SELECT COUNT(*)
                    FROM tbl_pesan u
                    WHERE u.id_percakapan = c.id_percakapan
                      AND u.id_pengirim <> :uid_unread
                      AND u.status_pesan <> 'dibaca'
                ) AS unread_count
            FROM (
                SELECT id_pengguna_kontak AS peer_id
                FROM tbl_kontak
                WHERE id_pemilik = :uid_k1
                UNION
                SELECT CASE
                    WHEN id_pengguna_1 = :uid_p1 THEN id_pengguna_2
                    ELSE id_pengguna_1
                END AS peer_id
                FROM tbl_percakapan
                WHERE id_pengguna_1 = :uid_p2 OR id_pengguna_2 = :uid_p3
            ) peers
            JOIN tbl_pengguna p ON p.id_pengguna = peers.peer_id
            LEFT JOIN tbl_kontak k
                ON k.id_pemilik = :uid_k2 AND k.id_pengguna_kontak = p.id_pengguna
            LEFT JOIN tbl_percakapan c
                ON (c.id_pengguna_1 = :uid_a AND c.id_pengguna_2 = p.id_pengguna)
                OR (c.id_pengguna_1 = p.id_pengguna AND c.id_pengguna_2 = :uid_b)
            LEFT JOIN tbl_pesan m
                ON m.id_pesan = (
                    SELECT MAX(x.id_pesan)
                    FROM tbl_pesan x
                    WHERE x.id_percakapan = c.id_percakapan
                )
            WHERE p.id_pengguna <> :uid_self
            ORDER BY (m.created_at IS NULL) ASC, m.created_at DESC, display_name ASC
        ");
        $stmt->execute([
            ':uid_unread' => $userId,
            ':uid_k1'     => $userId,
            ':uid_p1'     => $userId,
            ':uid_p2'     => $userId,
            ':uid_p3'     => $userId,
            ':uid_k2'     => $userId,
            ':uid_a'      => $userId,
            ':uid_b'      => $userId,
            ':uid_self'   => $userId,
        ]);

        $contacts = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $lastMessage = null;
            if ($row['last_message_id'] !== null) {
                $lastMessage = [
                    'id'         => (int)$row['last_message_id'],
                    'text'       => EncryptionService::decrypt($row['last_message_blob']),
                    'time'       => self::formatChatTime($row['last_message_time']),
                    'created_at' => $row['last_message_time'],
                    'status'     => $row['last_message_status'],
                    'is_mine'    => ((int)$row['last_sender_id'] === $userId),
                ];
            }

            $isSavedContact = ($row['id_kontak'] !== null);
            $contacts[] = [
                'id_kontak'        => $isSavedContact ? (int)$row['id_kontak'] : null,
                'is_saved_contact' => $isSavedContact,
                'contact_id'       => (int)$row['contact_user_id'],
                'name'             => $isSavedContact
                    ? ((string)$row['nama_kontak'] !== '' ? $row['nama_kontak'] : $row['no_telepon'])
                    : $row['no_telepon'],
                'profile_name'     => $row['nama_profil'],
                'phone'            => $row['no_telepon'],
                'avatar'           => $row['foto_profil'],
                'about'            => $row['about'],
                'last_seen'        => $row['last_seen'],
                'conversation_id'  => $row['id_percakapan'] !== null ? (int)$row['id_percakapan'] : null,
                'last_message'     => $lastMessage,
                'unread_count'     => (int)$row['unread_count'],
            ];
        }

        SessionService::touchLastSeen($pdo, $userId);
        SessionService::jsonResponse(['success' => true, 'data' => $contacts]);
    }

    /**
     * POST api/contacts.php?action=add
     * Menambahkan atau memperbarui nama kontak di buku kontak pemilik (1 arah, sesuai WhatsApp resmi).
     */
    public static function addContact(int $userId, array $input): void
    {
        SessionService::requirePostMethod('Gunakan metode POST untuk menambahkan kontak.');
        $pdo = SessionService::getDb();

        $rawPhone = (string)($input['phone'] ?? $input['no_telepon'] ?? '');
        $phone = OTPService::normalizePhone($rawPhone);
        $contactName = trim((string)($input['nama_kontak'] ?? $input['name'] ?? ''));

        if (!OTPService::isValidPhone($phone)) {
            SessionService::jsonResponse([
                'success' => false,
                'message' => 'Nomor telepon tidak valid. Masukkan nomor telepon yang benar (8-20 digit).',
            ], 400);
        }

        if ($contactName === '' || mb_strlen($contactName) > 100) {
            SessionService::jsonResponse([
                'success' => false,
                'message' => 'Nama kontak wajib diisi (maksimal 100 karakter).',
            ], 400);
        }

        $stmtTarget = $pdo->prepare('
            SELECT id_pengguna, no_telepon, nama_profil, foto_profil, about, last_seen
            FROM tbl_pengguna
            WHERE no_telepon = :phone
            LIMIT 1
        ');
        $stmtTarget->execute([':phone' => $phone]);
        $target = $stmtTarget->fetch(PDO::FETCH_ASSOC);

        if (!$target) {
            SessionService::jsonResponse([
                'success' => false,
                'message' => 'Nomor ' . $phone . ' belum terdaftar di WhatsApp.',
            ], 404);
        }

        $targetId = (int)$target['id_pengguna'];
        if ($targetId === $userId) {
            SessionService::jsonResponse([
                'success' => false,
                'message' => 'Anda tidak dapat menambahkan nomor Anda sendiri sebagai kontak.',
            ], 400);
        }

        $stmtSave = $pdo->prepare('
            INSERT INTO tbl_kontak (id_pemilik, id_pengguna_kontak, nama_kontak, created_at)
            VALUES (:owner, :target, :nama, NOW())
            ON DUPLICATE KEY UPDATE nama_kontak = VALUES(nama_kontak)
        ');
        $stmtSave->execute([
            ':owner'  => $userId,
            ':target' => $targetId,
            ':nama'   => $contactName,
        ]);

        $conversationId = self::findConversation($pdo, $userId, $targetId);
        SessionService::touchLastSeen($pdo, $userId);

        SessionService::jsonResponse([
            'success' => true,
            'message' => 'Kontak "' . $contactName . '" berhasil disimpan.',
            'data'    => [
                'contact_id'       => $targetId,
                'is_saved_contact' => true,
                'name'             => $contactName,
                'profile_name'     => $target['nama_profil'],
                'phone'            => $target['no_telepon'],
                'avatar'           => $target['foto_profil'],
                'about'            => $target['about'],
                'last_seen'        => $target['last_seen'],
                'conversation_id'  => $conversationId,
            ],
        ], 201);
    }

    public static function startConversation(int $userId, array $input): void
    {
        SessionService::requirePostMethod('Gunakan metode POST.');
        $pdo = SessionService::getDb();
        $contactId = (int)($input['contact_id'] ?? 0);

        if ($contactId <= 0) {
            SessionService::jsonResponse(['success' => false, 'message' => 'contact_id wajib diisi.'], 400);
        }
        if ($contactId === $userId) {
            SessionService::jsonResponse(['success' => false, 'message' => 'Tidak dapat memulai percakapan dengan diri sendiri.'], 400);
        }

        $stmt = $pdo->prepare('SELECT 1 FROM tbl_pengguna WHERE id_pengguna = :id LIMIT 1');
        $stmt->execute([':id' => $contactId]);
        if (!$stmt->fetchColumn()) {
            SessionService::jsonResponse(['success' => false, 'message' => 'Pengguna kontak tidak ditemukan.'], 404);
        }

        $conversationId = self::findConversation($pdo, $userId, $contactId);
        $created = false;

        if ($conversationId === null) {
            $u1 = min($userId, $contactId);
            $u2 = max($userId, $contactId);
            try {
                $ins = $pdo->prepare('INSERT INTO tbl_percakapan (id_pengguna_1, id_pengguna_2) VALUES (:u1, :u2)');
                $ins->execute([':u1' => $u1, ':u2' => $u2]);
                $conversationId = (int)$pdo->lastInsertId();
                $created = true;
            } catch (PDOException $e) {
                if ($e->getCode() !== '23000') {
                    throw $e;
                }
                $conversationId = self::findConversation($pdo, $userId, $contactId);
            }
        }

        SessionService::jsonResponse([
            'success' => true,
            'data'    => [
                'conversation_id' => $conversationId,
                'id_percakapan'   => $conversationId,
                'contact_id'      => $contactId,
                'created'         => $created,
            ],
        ], $created ? 201 : 200);
    }

    public static function sendMessage(int $userId, array $input): void
    {
        SessionService::requirePostMethod('Gunakan metode POST untuk mengirim pesan.');
        $pdo = SessionService::getDb();

        $conversationId = (int)($input['conversation_id'] ?? 0);
        $text = trim((string)($input['message_text'] ?? $input['message'] ?? ''));

        if ($conversationId <= 0) {
            SessionService::jsonResponse(['success' => false, 'message' => 'conversation_id wajib diisi.'], 400);
        }
        if ($text === '') {
            SessionService::jsonResponse(['success' => false, 'message' => 'Pesan tidak boleh kosong.'], 400);
        }
        if (mb_strlen($text) > 8000) {
            SessionService::jsonResponse(['success' => false, 'message' => 'Pesan terlalu panjang (maksimal 8000 karakter).'], 400);
        }
        if (!self::userInConversation($pdo, $conversationId, $userId)) {
            SessionService::jsonResponse(['success' => false, 'message' => 'Anda bukan peserta percakapan ini.'], 403);
        }

        $stmt = $pdo->prepare("
            INSERT INTO tbl_pesan (id_pengirim, id_percakapan, isi_terenkripsi, status_pesan)
            VALUES (:sender, :conv, :isi, 'terkirim')
        ");
        $stmt->bindValue(':sender', $userId, PDO::PARAM_INT);
        $stmt->bindValue(':conv', $conversationId, PDO::PARAM_INT);
        $stmt->bindValue(':isi', EncryptionService::encrypt($text), PDO::PARAM_LOB);
        $stmt->execute();
        $newId = (int)$pdo->lastInsertId();

        SessionService::touchLastSeen($pdo, $userId);

        $stmtGet = $pdo->prepare('
            SELECT id_pesan, id_pengirim, id_percakapan, isi_terenkripsi, status_pesan, created_at
            FROM tbl_pesan
            WHERE id_pesan = :id
        ');
        $stmtGet->execute([':id' => $newId]);
        $row = $stmtGet->fetch(PDO::FETCH_ASSOC);

        // Kirim Web Push Notification ke penerima (tampilkan nama kontak jika tersimpan, atau nomor telepon jika asing)
        $recipientId = self::findConversationPeer($pdo, $conversationId, $userId);
        if ($recipientId) {
            $stmtLabel = $pdo->prepare('
                SELECT nama_kontak FROM tbl_kontak
                WHERE id_pemilik = :rec AND id_pengguna_kontak = :snd
                LIMIT 1
            ');
            $stmtLabel->execute([':rec' => $recipientId, ':snd' => $userId]);
            $savedName = $stmtLabel->fetchColumn();
            $senderTitle = ($savedName !== false && trim((string)$savedName) !== '')
                ? (string)$savedName
                : (string)($_SESSION['user_phone'] ?? 'WhatsApp');

            $isClientE2ee = str_starts_with($text, 'E2EE1.') || str_starts_with($text, 'E2EE1:');
            $pushBody = $isClientE2ee
                ? 'Pesan terenkripsi end-to-end baru'
                : mb_substr($text, 0, 120);

            $pushPayload = [
                'title'          => $senderTitle,
                'body'           => $pushBody,
                'senderId'       => $userId,
                'recipientId'    => $recipientId,
                'conversationId' => $conversationId,
                'messageId'      => $newId,
                'tag'            => 'whatsnew-conv-' . $conversationId,
                'url'            => './?chat=' . $userId,
            ];
            if ($isClientE2ee && strlen($text) <= 2400) {
                $pushPayload['ciphertext'] = $text;
            }

            NotificationService::sendPushToUser($pdo, $recipientId, $pushPayload);
        }

        SessionService::jsonResponse([
            'success' => true,
            'message' => 'Pesan terkirim.',
            'data'    => self::formatMessage($row, $userId),
        ], 201);
    }

    public static function listMessages(int $userId, array $input): void
    {
        $pdo = SessionService::getDb();
        $conversationId = (int)($input['conversation_id'] ?? 0);
        $sinceId = max(0, (int)($input['since_id'] ?? 0));

        if ($conversationId <= 0) {
            SessionService::jsonResponse(['success' => false, 'message' => 'conversation_id wajib diisi.'], 400);
        }
        if (!self::userInConversation($pdo, $conversationId, $userId)) {
            SessionService::jsonResponse(['success' => false, 'message' => 'Anda bukan peserta percakapan ini.'], 403);
        }

        $upd = $pdo->prepare("
            UPDATE tbl_pesan
            SET status_pesan = 'dibaca',
                diterima_at = COALESCE(diterima_at, NOW()),
                dibaca_at = NOW()
            WHERE id_percakapan = :conv AND id_pengirim <> :uid AND status_pesan <> 'dibaca'
        ");
        $upd->execute([':conv' => $conversationId, ':uid' => $userId]);

        $stmt = $pdo->prepare('
            SELECT id_pesan, id_pengirim, id_percakapan, isi_terenkripsi, status_pesan, created_at
            FROM tbl_pesan
            WHERE id_percakapan = :conv AND id_pesan > :since
            ORDER BY created_at ASC, id_pesan ASC
        ');
        $stmt->execute([':conv' => $conversationId, ':since' => $sinceId]);

        $messages = [];
        $lastId = $sinceId;
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $messages[] = self::formatMessage($row, $userId);
            $lastId = max($lastId, (int)$row['id_pesan']);
        }

        $receiptStmt = $pdo->prepare("
            SELECT id_pesan, status_pesan
            FROM tbl_pesan
            WHERE id_percakapan = :conv
              AND id_pengirim = :uid
              AND status_pesan IN ('diterima', 'dibaca')
        ");
        $receiptStmt->execute([':conv' => $conversationId, ':uid' => $userId]);
        $deliveredIds = [];
        $readIds = [];
        foreach ($receiptStmt->fetchAll(PDO::FETCH_ASSOC) as $r) {
            if ($r['status_pesan'] === 'dibaca') {
                $readIds[] = (int)$r['id_pesan'];
            } else {
                $deliveredIds[] = (int)$r['id_pesan'];
            }
        }

        SessionService::touchLastSeen($pdo, $userId);

        SessionService::jsonResponse([
            'success'       => true,
            'data'          => $messages,
            'last_id'       => $lastId,
            'delivered_ids' => $deliveredIds,
            'read_ids'      => $readIds,
        ]);
    }
}
