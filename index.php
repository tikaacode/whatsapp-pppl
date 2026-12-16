<?php
/**
 * WhatsApp (PPPL) - Entry Point (React + Tailwind CSS v4 + Y2K Glossy Neo-Retro UI)
 * Frontend bundle pre-compiled ke assets/app/app.js dan assets/app/app.css
 * agar berjalan langsung di Apache/XAMPP/Laragon tanpa memerlukan Node.js.
 */

$appCssPath = __DIR__ . '/assets/app/app.css';
$appJsPath  = __DIR__ . '/assets/app/app.js';

$appCssVersion = @filemtime($appCssPath) ?: time();
$appJsVersion  = @filemtime($appJsPath) ?: time();
?>
<!doctype html>
<html lang="id">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <meta name="theme-color" content="#FEFE00">
    <title>WhatsApp</title>
    <link rel="manifest" href="manifest.json">
    <link
        rel="icon"
        type="image/svg+xml"
        href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect x='3' y='3' width='58' height='58' rx='18' fill='%23FEFE00' stroke='%23111300' stroke-width='4'/%3E%3Cpath d='M16 20h32a8 8 0 0 1 8 8v12a8 8 0 0 1-8 8H26l-10 6V20z' fill='%239CE74E' stroke='%23111300' stroke-width='3.5' stroke-linejoin='round'/%3E%3C/svg%3E"
    >
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link
        href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:opsz,wght@6..96,600;6..96,700&family=Nunito:wght@500;600;700;800;900&display=swap"
        rel="stylesheet"
    >
    <link rel="stylesheet" href="assets/app/app.css?v=<?= htmlspecialchars((string)$appCssVersion, ENT_QUOTES, 'UTF-8') ?>">
</head>
<body class="studio-shell h-[100dvh] max-h-[100dvh] w-full overflow-hidden bg-white text-[#111300]">
    <div id="root" class="h-full w-full"></div>
    <noscript>
        <div style="padding: 2rem; text-align: center; font-family: sans-serif;">
            Aplikasi WhatsApp memerlukan JavaScript aktif di browser Anda.
        </div>
    </noscript>
    <script type="module" src="assets/app/app.js?v=<?= htmlspecialchars((string)$appJsVersion, ENT_QUOTES, 'UTF-8') ?>"></script>
</body>
</html>
