<?php
/**
 * City and Wilds Info - shared bootstrap (PHP 8.3).
 * No database: all content lives in /data/*.json.
 */
declare(strict_types=1);

if (!defined('CW_APP')) {
    http_response_code(403);
    exit;
}

const CW_ROOT = __DIR__ . '/..';
const CW_DATA = CW_ROOT . '/data';
const CW_TEMPLATES = CW_ROOT . '/templates';
const CW_STORAGE = CW_ROOT . '/storage';
const CW_MAX_BODY = 262144;         // bytes accepted by the API
const CW_RATE_LIMIT = 30;           // documents per window per visitor
const CW_RATE_WINDOW = 600;         // seconds

require_once __DIR__ . '/Sanitiser.php';
require_once __DIR__ . '/ProfanityFilter.php';
require_once __DIR__ . '/FormProcessor.php';
require_once __DIR__ . '/DocxBuilder.php';
require_once __DIR__ . '/BaseCalculator.php';
require_once __DIR__ . '/XlsxWriter.php';
require_once __DIR__ . '/BaseExport.php';

function cw_is_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https')
        || ((int)($_SERVER['SERVER_PORT'] ?? 80) === 443);
}

function cw_session_start(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    // Keep sessions inside the app when the host allows it (Fasthosts shared hosting does).
    $dir = CW_STORAGE . '/sessions';
    if (is_dir($dir) && is_writable($dir)) {
        session_save_path($dir);
    }
    session_name('cwinfo');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => cw_is_https(),
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    session_start();
}

function cw_csrf_token(): string
{
    if (empty($_SESSION['csrf']) || !is_string($_SESSION['csrf'])) {
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf'];
}

function cw_security_headers(): void
{
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: DENY');
    header('Referrer-Policy: same-origin');
    header('Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()');
    header("Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; "
        . "font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; object-src 'none'; "
        . "base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
    if (cw_is_https()) {
        header('Strict-Transport-Security: max-age=31536000');
    }
}

/** @return array<mixed> */
function cw_load_json(string $file): array
{
    $path = CW_DATA . '/' . basename($file);
    $raw = @file_get_contents($path);
    if ($raw === false) {
        throw new RuntimeException('Missing data file: ' . basename($file));
    }
    return json_decode($raw, true, 64, JSON_THROW_ON_ERROR);
}

function cw_json(int $status, array $payload): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT);
    exit;
}

/** Simple file-based rate limiter (no database). */
function cw_rate_limited(): bool
{
    $dir = CW_STORAGE . '/ratelimit';
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
        return false; // fail open if the host gives no writable storage
    }
    $ip = (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown');
    $file = $dir . '/' . hash('sha256', $ip . '|cw') . '.json';
    $now = time();
    $fh = @fopen($file, 'c+');
    if ($fh === false) {
        return false;
    }
    flock($fh, LOCK_EX);
    $data = json_decode((string)stream_get_contents($fh), true);
    $hits = array_values(array_filter(is_array($data) ? $data : [], static fn($t) => is_int($t) && $t > $now - CW_RATE_WINDOW));
    $limited = count($hits) >= CW_RATE_LIMIT;
    if (!$limited) {
        $hits[] = $now;
    }
    ftruncate($fh, 0);
    rewind($fh);
    fwrite($fh, json_encode($hits));
    flock($fh, LOCK_UN);
    fclose($fh);
    // Opportunistic clean-up of stale limiter files.
    if (random_int(1, 50) === 1) {
        foreach (glob($dir . '/*.json') ?: [] as $f) {
            if (@filemtime($f) < $now - 86400) {
                @unlink($f);
            }
        }
    }
    return $limited;
}
