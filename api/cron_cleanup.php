<?php
/**
 * WhatsApp (PPPL) - Scheduled Cleanup Script (Hostinger Cron Job)
 * Membersihkan status kedaluwarsa (> 24 jam) beserta berkas media fisiknya di uploads/status/.
 */
// Contoh Cron Job Hostinger (tiap 15 menit):
//   */15 * * * * /usr/bin/php -q /home/u227429118/domains/whatsnew.dpdns.org/public_html/api/cron_cleanup.php

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    echo "Forbidden: CLI only.\n";
    exit(1);
}

require_once __DIR__ . '/controllers/StatusController.php';

SessionService::boot();

try {
    $pdo = SessionService::getDb();
    $result = StatusController::cleanupExpiredStatuses($pdo);
    echo sprintf(
        "[%s] WhatsApp Status Cleanup: deleted_rows=%d, deleted_files=%d\n",
        date('Y-m-d H:i:s'),
        $result['deleted_rows'],
        $result['deleted_files']
    );
    exit(0);
} catch (Throwable $e) {
    fwrite(STDERR, '[' . date('Y-m-d H:i:s') . '] Cleanup failed: ' . $e->getMessage() . "\n");
    exit(1);
}
