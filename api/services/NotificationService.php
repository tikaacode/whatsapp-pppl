<?php
/**
 * WhatsApp (PPPL) - NotificationService (SDD Class Diagram: SKPL-F-002)
 * Mengelola Web Push Notifications berbasis VAPID (RFC 8292) & enkripsi aes128gcm (RFC 8291)
 * 100% pure PHP (OpenSSL + cURL) tanpa layanan berbayar, sehingga notifikasi tetap tampil
 * meskipun seluruh tab browser ditutup total.
 */

class NotificationService
{
    private static bool $tableEnsured = false;

    public static function ensureTable(PDO $pdo): void
    {
        if (self::$tableEnsured) {
            return;
        }
        $pdo->exec("
            CREATE TABLE IF NOT EXISTS tbl_push_subscription (
                id_subscription BIGINT       NOT NULL AUTO_INCREMENT,
                id_pengguna     BIGINT       NOT NULL,
                endpoint        VARCHAR(512) NOT NULL,
                p256dh          VARCHAR(255) NOT NULL,
                auth_key        VARCHAR(255) NOT NULL,
                user_agent      VARCHAR(255) NULL,
                created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (id_subscription),
                UNIQUE KEY uq_push_endpoint (endpoint(255)),
                KEY idx_push_pengguna (id_pengguna),
                CONSTRAINT fk_push_pengguna
                    FOREIGN KEY (id_pengguna) REFERENCES tbl_pengguna (id_pengguna)
                    ON DELETE CASCADE ON UPDATE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        ");
        self::$tableEnsured = true;
    }

    public static function base64UrlEncode(string $bin): string
    {
        return rtrim(strtr(base64_encode($bin), '+/', '-_'), '=');
    }

    public static function base64UrlDecode(string $str): string
    {
        $pad = strlen($str) % 4;
        if ($pad > 0) {
            $str .= str_repeat('=', 4 - $pad);
        }
        $decoded = base64_decode(strtr($str, '-_', '+/'), true);
        return $decoded === false ? '' : $decoded;
    }

    public static function openSslKeyOptions(): array
    {
        $opts = [
            'private_key_type' => OPENSSL_KEYTYPE_EC,
            'curve_name'       => 'prime256v1',
        ];

        $envConf = getenv('OPENSSL_CONF');
        if ($envConf && is_file($envConf)) {
            $opts['config'] = $envConf;
            return $opts;
        }

        if (PHP_OS_FAMILY === 'Windows') {
            $phpDir = dirname(PHP_BINARY);
            $candidates = [
                $phpDir . DIRECTORY_SEPARATOR . 'extras' . DIRECTORY_SEPARATOR . 'ssl' . DIRECTORY_SEPARATOR . 'openssl.cnf',
                dirname(PHP_EXTENSION_DIR) . DIRECTORY_SEPARATOR . 'extras' . DIRECTORY_SEPARATOR . 'ssl' . DIRECTORY_SEPARATOR . 'openssl.cnf',
                $phpDir . DIRECTORY_SEPARATOR . 'openssl.cnf',
            ];
            foreach ($candidates as $path) {
                if (is_file($path)) {
                    $opts['config'] = $path;
                    break;
                }
            }
        }

        return $opts;
    }

    /**
     * Ambil atau bangkitkan sekali pasangan kunci VAPID P-256 ke config/vapid.local.php
     * (terproteksi oleh config/.htaccess "Require all denied" dan di-ignore Git).
     *
     * @return array{public_key:string, private_key_pem:string, subject:string}
     */
    public static function getOrCreateVapidKeys(): array
    {
        $vapidFile = dirname(__DIR__, 2) . DIRECTORY_SEPARATOR . 'config' . DIRECTORY_SEPARATOR . 'vapid.local.php';
        if (is_file($vapidFile)) {
            $loaded = require $vapidFile;
            if (
                is_array($loaded)
                && !empty($loaded['public_key'])
                && !empty($loaded['private_key_pem'])
            ) {
                return [
                    'public_key'      => (string)$loaded['public_key'],
                    'private_key_pem' => (string)$loaded['private_key_pem'],
                    'subject'         => (string)($loaded['subject'] ?? 'mailto:admin@whatsnew.dpdns.org'),
                ];
            }
        }

        $sslOpts = self::openSslKeyOptions();
        $key = openssl_pkey_new($sslOpts);
        if ($key === false) {
            throw new RuntimeException('Gagal membangkitkan pasangan kunci VAPID P-256.');
        }

        $privatePem = '';
        if (!openssl_pkey_export($key, $privatePem, null, $sslOpts)) {
            throw new RuntimeException('Gagal mengekspor kunci privat VAPID.');
        }

        $details = openssl_pkey_get_details($key);
        $rawPub = self::extractRawUncompressedPublicKey($details);
        $publicKeyB64 = self::base64UrlEncode($rawPub);
        $subject = 'mailto:admin@whatsnew.dpdns.org';

        $phpExport = "<?php\nreturn " . var_export([
            'public_key'      => $publicKeyB64,
            'private_key_pem' => $privatePem,
            'subject'         => $subject,
        ], true) . ";\n";

        @file_put_contents($vapidFile, $phpExport, LOCK_EX);

        return [
            'public_key'      => $publicKeyB64,
            'private_key_pem' => $privatePem,
            'subject'         => $subject,
        ];
    }

    public static function saveSubscription(
        PDO $pdo,
        int $userId,
        string $endpoint,
        string $p256dh,
        string $authKey,
        string $userAgent = ''
    ): void {
        self::ensureTable($pdo);

        $endpoint = trim($endpoint);
        $p256dh = trim($p256dh);
        $authKey = trim($authKey);

        if ($endpoint === '' || !preg_match('#^https://#i', $endpoint) || strlen($endpoint) > 512) {
            throw new RuntimeException('Endpoint Web Push tidak valid (wajib HTTPS).', 400);
        }
        if (strlen(self::base64UrlDecode($p256dh)) !== 65) {
            throw new RuntimeException('Kunci p256dh Web Push tidak valid.', 400);
        }
        if (strlen(self::base64UrlDecode($authKey)) < 16) {
            throw new RuntimeException('Kunci auth Web Push tidak valid.', 400);
        }

        $stmt = $pdo->prepare('
            INSERT INTO tbl_push_subscription (id_pengguna, endpoint, p256dh, auth_key, user_agent, created_at)
            VALUES (:uid, :endpoint, :p256dh, :auth, :ua, NOW())
            ON DUPLICATE KEY UPDATE
                id_pengguna = VALUES(id_pengguna),
                p256dh = VALUES(p256dh),
                auth_key = VALUES(auth_key),
                user_agent = VALUES(user_agent)
        ');
        $stmt->execute([
            ':uid'      => $userId,
            ':endpoint' => $endpoint,
            ':p256dh'   => $p256dh,
            ':auth'     => $authKey,
            ':ua'       => mb_substr($userAgent, 0, 250),
        ]);
    }

    public static function removeSubscription(PDO $pdo, int $userId, ?string $endpoint = null): void
    {
        self::ensureTable($pdo);
        if ($endpoint && trim($endpoint) !== '') {
            $stmt = $pdo->prepare('DELETE FROM tbl_push_subscription WHERE id_pengguna = :uid AND endpoint = :endpoint');
            $stmt->execute([':uid' => $userId, ':endpoint' => trim($endpoint)]);
            return;
        }
        $stmt = $pdo->prepare('DELETE FROM tbl_push_subscription WHERE id_pengguna = :uid');
        $stmt->execute([':uid' => $userId]);
    }

    /**
     * Kirim Web Push ke seluruh perangkat terdaftar milik $targetUserId.
     * Non-blocking: kegagalan push tidak pernah menggagalkan pengiriman pesan.
     *
     * @return array{sent:int, failed:int, pruned:int}
     */
    public static function sendPushToUser(PDO $pdo, int $targetUserId, array $payload): array
    {
        $stats = ['sent' => 0, 'failed' => 0, 'pruned' => 0];
        if (!extension_loaded('curl') || !extension_loaded('openssl') || !function_exists('openssl_pkey_derive')) {
            return $stats;
        }

        try {
            self::ensureTable($pdo);
            $stmt = $pdo->prepare('
                SELECT id_subscription, endpoint, p256dh, auth_key
                FROM tbl_push_subscription
                WHERE id_pengguna = :uid
            ');
            $stmt->execute([':uid' => $targetUserId]);
            $subs = $stmt->fetchAll(PDO::FETCH_ASSOC);
            if (empty($subs)) {
                return $stats;
            }

            $vapid = self::getOrCreateVapidKeys();
            $jsonPayload = json_encode($payload, JSON_UNESCAPED_UNICODE);
            if ($jsonPayload === false) {
                return $stats;
            }

            foreach ($subs as $sub) {
                $status = self::dispatchSinglePush(
                    (string)$sub['endpoint'],
                    (string)$sub['p256dh'],
                    (string)$sub['auth_key'],
                    $jsonPayload,
                    $vapid
                );

                if ($status >= 200 && $status < 300) {
                    $stats['sent']++;
                } elseif ($status === 404 || $status === 410) {
                    $del = $pdo->prepare('DELETE FROM tbl_push_subscription WHERE id_subscription = :id');
                    $del->execute([':id' => (int)$sub['id_subscription']]);
                    $stats['pruned']++;
                } else {
                    $stats['failed']++;
                }
            }
        } catch (Throwable $e) {
            error_log('[NotificationService] Push gagal: ' . $e->getMessage());
        }

        return $stats;
    }

    /**
     * Enkripsi payload sesuai RFC 8291 (aes128gcm) untuk satu subscriber.
     */
    public static function encryptPayloadRfc8291(string $plaintext, string $uaPubB64, string $authB64): string
    {
        $uaPub65 = self::base64UrlDecode($uaPubB64);
        $authSecret = self::base64UrlDecode($authB64);
        if (strlen($uaPub65) !== 65 || $uaPub65[0] !== "\x04") {
            throw new RuntimeException('Format p256dh subscriber tidak valid.');
        }

        $asKey = openssl_pkey_new(self::openSslKeyOptions());
        if ($asKey === false) {
            throw new RuntimeException('Gagal membangkitkan kunci sementara Web Push.');
        }
        $asDetails = openssl_pkey_get_details($asKey);
        $asPub65 = self::extractRawUncompressedPublicKey($asDetails);

        $uaPubPem = self::rawP256PublicKeyToPem($uaPub65);
        $sharedSecret = openssl_pkey_derive($uaPubPem, $asKey, 32);
        if ($sharedSecret === false) {
            throw new RuntimeException('Gagal menghitung ECDH shared secret Web Push.');
        }
        $sharedSecret = str_pad($sharedSecret, 32, "\x00", STR_PAD_LEFT);

        $salt = random_bytes(16);

        // RFC 8291 Section 3.3: IKM = HKDF-Expand(HKDF-Extract(auth_secret, ecdh_secret), "WebPush: info\0" || ua_pub || as_pub, 32)
        $prkKey = hash_hmac('sha256', $sharedSecret, $authSecret, true);
        $keyInfo = "WebPush: info\x00" . $uaPub65 . $asPub65;
        $ikm = hash_hmac('sha256', $keyInfo . "\x01", $prkKey, true);

        // RFC 8188: PRK = HKDF-Extract(salt, IKM)
        $prk = hash_hmac('sha256', $ikm, $salt, true);
        $cek = substr(hash_hmac('sha256', "Content-Encoding: aes128gcm\x00\x01", $prk, true), 0, 16);
        $nonce = substr(hash_hmac('sha256', "Content-Encoding: nonce\x00\x01", $prk, true), 0, 12);

        // Final record delimiter 0x02
        $tag = '';
        $ciphertext = openssl_encrypt($plaintext . "\x02", 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, $tag, '', 16);
        if ($ciphertext === false || strlen($tag) !== 16) {
            throw new RuntimeException('Gagal mengenkripsi payload aes128gcm.');
        }

        // RFC 8188 header: salt (16) || rs (4) || idlen (1) || keyid (65)
        $header = $salt . pack('N', 4096) . chr(strlen($asPub65)) . $asPub65;
        return $header . $ciphertext . $tag;
    }

    /**
     * Buat JWT VAPID ES256 sesuai RFC 8292.
     */
    public static function createVapidJwt(string $endpoint, string $subject, string $privateKeyPem): string
    {
        $parts = parse_url($endpoint);
        $scheme = $parts['scheme'] ?? 'https';
        $host = $parts['host'] ?? '';
        $port = isset($parts['port']) ? ':' . $parts['port'] : '';
        $aud = $scheme . '://' . $host . $port;

        $header = self::base64UrlEncode(json_encode(['typ' => 'JWT', 'alg' => 'ES256']));
        $claims = self::base64UrlEncode(json_encode([
            'aud' => $aud,
            'exp' => time() + 43200,
            'sub' => $subject,
        ]));
        $signingInput = $header . '.' . $claims;

        $derSig = '';
        if (!openssl_sign($signingInput, $derSig, $privateKeyPem, OPENSSL_ALGO_SHA256)) {
            throw new RuntimeException('Gagal menandatangani JWT VAPID.');
        }

        $rawSig = self::derSignatureToRaw64($derSig);
        return $signingInput . '.' . self::base64UrlEncode($rawSig);
    }

    private static function dispatchSinglePush(
        string $endpoint,
        string $p256dh,
        string $authKey,
        string $jsonPayload,
        array $vapid
    ): int {
        $body = self::encryptPayloadRfc8291($jsonPayload, $p256dh, $authKey);
        $jwt = self::createVapidJwt($endpoint, $vapid['subject'], $vapid['private_key_pem']);

        $ch = curl_init($endpoint);
        if ($ch === false) {
            return 0;
        }
        curl_setopt_array($ch, [
            CURLOPT_POST           => true,
            CURLOPT_POSTFIELDS     => $body,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 2,
            CURLOPT_TIMEOUT        => 4,
            CURLOPT_HTTPHEADER     => [
                'Authorization: vapid t=' . $jwt . ', k=' . $vapid['public_key'],
                'Content-Encoding: aes128gcm',
                'Content-Type: application/octet-stream',
                'Content-Length: ' . strlen($body),
                'TTL: 86400',
                'Urgency: high',
            ],
        ]);
        curl_exec($ch);
        $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        return $httpCode;
    }

    private static function extractRawUncompressedPublicKey(array $details): string
    {
        $x = str_pad((string)($details['ec']['x'] ?? ''), 32, "\x00", STR_PAD_LEFT);
        $y = str_pad((string)($details['ec']['y'] ?? ''), 32, "\x00", STR_PAD_LEFT);
        return "\x04" . $x . $y;
    }

    public static function rawP256PublicKeyToPem(string $rawPub65): string
    {
        // ASN.1 SPKI prefix for id-ecPublicKey + prime256v1 (26 bytes)
        $spkiPrefix = hex2bin('3059301306072a8648ce3d020106082a8648ce3d030107034200');
        $der = $spkiPrefix . $rawPub65;
        return "-----BEGIN PUBLIC KEY-----\n"
            . chunk_split(base64_encode($der), 64, "\n")
            . "-----END PUBLIC KEY-----\n";
    }

    private static function derSignatureToRaw64(string $der): string
    {
        $pos = 0;
        if (ord($der[$pos++]) !== 0x30) {
            throw new RuntimeException('Format DER ECDSA tidak valid.');
        }
        $seqLen = ord($der[$pos++]);
        if ($seqLen & 0x80) {
            $pos += ($seqLen & 0x7f);
        }

        if (ord($der[$pos++]) !== 0x02) {
            throw new RuntimeException('Komponen R DER ECDSA tidak valid.');
        }
        $rLen = ord($der[$pos++]);
        $r = substr($der, $pos, $rLen);
        $pos += $rLen;

        if (ord($der[$pos++]) !== 0x02) {
            throw new RuntimeException('Komponen S DER ECDSA tidak valid.');
        }
        $sLen = ord($der[$pos++]);
        $s = substr($der, $pos, $sLen);

        $r = ltrim($r, "\x00");
        $s = ltrim($s, "\x00");
        return str_pad($r, 32, "\x00", STR_PAD_LEFT) . str_pad($s, 32, "\x00", STR_PAD_LEFT);
    }
}
