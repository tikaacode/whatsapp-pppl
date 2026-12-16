<?php
/**
 * WhatsApp (PPPL) - EncryptionService (SDD Class Diagram: SKPL-F-002)
 * Mengelola enkripsi/dekripsi penyimpanan pesan (AES-256-GCM ENC2 + kompatibilitas ENC1)
 * serta pengelolaan bundel kunci publik E2EE pada tabel tbl_kunci_publik.
 */

class EncryptionService
{
    public static function getServerKey(): string
    {
        $secret = getenv('WA_MSG_SECRET') ?: 'whatsapp-pppl-dev-secret-change-me';
        return hash('sha256', $secret, true);
    }

    public static function encrypt(string $plain): string
    {
        $iv = random_bytes(12);
        $tag = '';
        $cipher = openssl_encrypt(
            $plain,
            'aes-256-gcm',
            self::getServerKey(),
            OPENSSL_RAW_DATA,
            $iv,
            $tag,
            '',
            16
        );
        if ($cipher === false || strlen($tag) !== 16) {
            throw new RuntimeException('Gagal mengenkripsi pesan.');
        }
        return 'ENC2:' . $iv . $tag . $cipher;
    }

    public static function decrypt($blob): string
    {
        if ($blob === null) {
            return '';
        }
        if (is_resource($blob)) {
            $blob = stream_get_contents($blob);
        }
        $blob = (string)$blob;

        if (strncmp($blob, 'ENC2:', 5) === 0 && strlen($blob) >= 33) {
            $iv = substr($blob, 5, 12);
            $tag = substr($blob, 17, 16);
            $cipher = substr($blob, 33);
            $plain = openssl_decrypt(
                $cipher,
                'aes-256-gcm',
                self::getServerKey(),
                OPENSSL_RAW_DATA,
                $iv,
                $tag
            );
            return $plain === false ? '[Pesan tidak dapat didekripsi]' : $plain;
        }

        if (strncmp($blob, 'ENC1:', 5) === 0 && strlen($blob) > 21) {
            $iv = substr($blob, 5, 16);
            $cipher = substr($blob, 21);
            $plain = openssl_decrypt($cipher, 'aes-256-cbc', self::getServerKey(), OPENSSL_RAW_DATA, $iv);
            return $plain === false ? '[Pesan tidak dapat didekripsi]' : $plain;
        }

        return mb_check_encoding($blob, 'UTF-8') ? $blob : '[Pesan tidak dapat dibaca]';
    }

    /**
     * Daftarkan / perbarui bundel kunci publik E2EE milik pengguna di tbl_kunci_publik.
     */
    public static function registerPublicKeys(
        PDO $pdo,
        int $userId,
        string $identityKey,
        ?string $signedPrekey = null,
        ?string $oneTimePrekey = null
    ): array {
        $pairs = [
            'identity_key'    => trim($identityKey),
            'signed_prekey'   => trim((string)$signedPrekey),
            'one_time_prekey' => trim((string)$oneTimePrekey),
        ];

        $pdo->beginTransaction();
        try {
            $delStmt = $pdo->prepare('
                DELETE FROM tbl_kunci_publik
                WHERE id_pengguna = :uid AND jenis_kunci = :jenis
            ');
            $insStmt = $pdo->prepare('
                INSERT INTO tbl_kunci_publik (id_pengguna, jenis_kunci, kunci_publik, created_at)
                VALUES (:uid, :jenis, :key_blob, NOW())
            ');

            $saved = [];
            foreach ($pairs as $type => $val) {
                if ($val === '') {
                    continue;
                }
                $delStmt->execute([':uid' => $userId, ':jenis' => $type]);
                $insStmt->bindValue(':uid', $userId, PDO::PARAM_INT);
                $insStmt->bindValue(':jenis', $type, PDO::PARAM_STR);
                $insStmt->bindValue(':key_blob', $val, PDO::PARAM_LOB);
                $insStmt->execute();
                $saved[$type] = $val;
            }
            $pdo->commit();
            return $saved;
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Ambil bundel kunci publik terbaru milik seorang pengguna dari tbl_kunci_publik.
     */
    public static function getPublicKeyBundle(PDO $pdo, int $targetUserId): array
    {
        $stmt = $pdo->prepare('
            SELECT jenis_kunci, kunci_publik, created_at
            FROM tbl_kunci_publik
            WHERE id_pengguna = :uid
            ORDER BY created_at DESC, id_kunci DESC
        ');
        $stmt->execute([':uid' => $targetUserId]);

        $bundle = [
            'user_id'         => $targetUserId,
            'identity_key'    => null,
            'signed_prekey'   => null,
            'one_time_prekey' => null,
        ];

        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $type = (string)$row['jenis_kunci'];
            if (array_key_exists($type, $bundle) && $bundle[$type] === null) {
                $blob = $row['kunci_publik'];
                if (is_resource($blob)) {
                    $blob = stream_get_contents($blob);
                }
                $bundle[$type] = (string)$blob;
            }
        }

        return $bundle;
    }

    /**
     * Pastikan tabel tbl_kunci_vault tersedia (idempoten, aman untuk DB produksi yang sudah berjalan).
     */
    public static function ensureVaultTable(PDO $pdo): void
    {
        $pdo->exec('
            CREATE TABLE IF NOT EXISTS tbl_kunci_vault (
                id_pengguna  BIGINT    NOT NULL,
                vault_blob   BLOB      NOT NULL,
                updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (id_pengguna),
                CONSTRAINT fk_kunci_vault_pengguna
                    FOREIGN KEY (id_pengguna) REFERENCES tbl_pengguna (id_pengguna)
                    ON DELETE CASCADE ON UPDATE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        ');
    }

    /**
     * Ambil Encrypted Key Vault milik pengguna aktif agar pasangan kunci E2EE konsisten lintas perangkat.
     */
    public static function getKeyVault(PDO $pdo, int $userId): ?array
    {
        self::ensureVaultTable($pdo);

        $stmt = $pdo->prepare('
            SELECT vault_blob
            FROM tbl_kunci_vault
            WHERE id_pengguna = :uid
            LIMIT 1
        ');
        $stmt->execute([':uid' => $userId]);
        $blob = $stmt->fetchColumn();
        if ($blob === false || $blob === null) {
            return null;
        }

        $json = self::decrypt($blob);
        $decoded = json_decode($json, true);
        if (!is_array($decoded) || empty($decoded['publicKeyB64']) || empty($decoded['privateJwk'])) {
            return null;
        }

        return $decoded;
    }

    /**
     * Simpan Encrypted Key Vault milik pengguna (hanya jika belum ada agar tidak menimpa kunci lama lintas perangkat),
     * lalu kembalikan vault otoritatif yang tersimpan di database.
     */
    public static function saveKeyVault(PDO $pdo, int $userId, array $vaultData): array
    {
        self::ensureVaultTable($pdo);

        $payload = [
            'publicKeyB64'    => (string)($vaultData['publicKeyB64'] ?? ''),
            'privateJwk'      => $vaultData['privateJwk'] ?? null,
            'signedPrekeyB64' => (string)($vaultData['signedPrekeyB64'] ?? ($vaultData['publicKeyB64'] ?? '')),
            'oneTimePrekeyB64'=> (string)($vaultData['oneTimePrekeyB64'] ?? ($vaultData['publicKeyB64'] ?? '')),
        ];

        $json = json_encode($payload, JSON_UNESCAPED_SLASHES);
        if ($json === false) {
            throw new RuntimeException('Gagal mengodekan vault kunci E2EE.');
        }

        $encrypted = self::encrypt($json);
        $stmt = $pdo->prepare('
            INSERT IGNORE INTO tbl_kunci_vault (id_pengguna, vault_blob, updated_at)
            VALUES (:uid, :blob, NOW())
        ');
        $stmt->bindValue(':uid', $userId, PDO::PARAM_INT);
        $stmt->bindValue(':blob', $encrypted, PDO::PARAM_LOB);
        $stmt->execute();

        return self::getKeyVault($pdo, $userId) ?? $payload;
    }
}
