<?php
declare(strict_types=1);

if (!defined('CW_APP')) {
    http_response_code(403);
    exit;
}

/**
 * Normalises user text and rejects anything that looks like markup, script,
 * SQL, template or spreadsheet-formula injection. Output is additionally
 * XML-escaped when written into the Word document.
 */
final class Sanitiser
{
    /** @var array<string,string> pattern => human readable reason */
    private const INJECTION_PATTERNS = [
        '/<\s*\/?\s*[a-z!?][^>]*>/i' => 'HTML or script tags are not allowed.',
        '/(java|vb)script\s*:/i' => 'Script links are not allowed.',
        '/data\s*:\s*[a-z]+\/[a-z0-9.+-]+\s*[;,]/i' => 'Embedded data links are not allowed.',
        '/\bon[a-z]{3,}\s*=/i' => 'Script event handlers are not allowed.',
        '/<\?|\?>|<%|%>|\{\{|\}\}|\$\{|\{%|%\}|\[\[|\]\]/' => 'Template or code markers are not allowed.',
        '/\bunion\s+(all\s+)?select\b/i' => 'Database commands are not allowed.',
        '/\b(drop|truncate)\s+(table|database)\b/i' => 'Database commands are not allowed.',
        '/\binsert\s+into\s+[\w`"\[\]]+\s*(\(|values\b)/i' => 'Database commands are not allowed.',
        '/\bdelete\s+from\s+[\w`"\[\]]+\s*(where\b|;|$)/im' => 'Database commands are not allowed.',
        '/\bupdate\s+[\w`"\[\]]+\s+set\s+[\w`"\[\]]+\s*=/i' => 'Database commands are not allowed.',
        '/;\s*(drop|delete|update|insert|alter|exec)\b/i' => 'Database commands are not allowed.',
        '/\b(xp_cmdshell|information_schema|sleep\s*\(\s*\d|benchmark\s*\()/i' => 'Database commands are not allowed.',
        "/['\"]\s*(or|and)\s+['\"]?\w+['\"]?\s*=\s*['\"]?\w+/i" => 'That looks like a database injection attempt.',
        '/&#x?[0-9a-f]+;?|%3c|%3e|%00|\\\\x[0-9a-f]{2}|\\\\u[0-9a-f]{4}/i' => 'Encoded characters are not allowed.',
        '/`[^`]*`|\$\([^)]*\)/' => 'Shell command syntax is not allowed.',
        '/^\s*[=+\-@]\s*[a-z]+[a-z0-9.]*\s*\(/im' => 'Spreadsheet formulas are not allowed.',
    ];

    public static function normalise(mixed $value, bool $multiline): string
    {
        if (is_int($value) || is_float($value)) {
            $value = (string)$value;
        }
        if (!is_string($value)) {
            return '';
        }
        if (!mb_check_encoding($value, 'UTF-8')) {
            $value = mb_convert_encoding($value, 'UTF-8', 'UTF-8');
        }
        if (class_exists('Normalizer')) {
            // NFKC folds look-alike/full-width characters, defeating filter evasion.
            $n = Normalizer::normalize($value, Normalizer::FORM_KC);
            if (is_string($n)) {
                $value = $n;
            }
        }
        $value = str_replace(["\r\n", "\r"], "\n", $value);
        // Zero-width, bidi-override and BOM characters.
        $value = (string)preg_replace('/[\x{200B}-\x{200F}\x{202A}-\x{202E}\x{2060}-\x{2064}\x{FEFF}]/u', '', $value);
        // Control characters (keep tab/newline for now).
        $value = (string)preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $value);
        if ($multiline) {
            $value = (string)preg_replace('/[ \t]+/u', ' ', $value);
            $value = (string)preg_replace('/ *\n */u', "\n", $value);
            $value = (string)preg_replace('/\n{3,}/u', "\n\n", $value);
        } else {
            $value = (string)preg_replace('/\s+/u', ' ', $value);
        }
        return trim($value);
    }

    /** Returns a reason string if the text looks like an injection attempt, otherwise null. */
    public static function injectionReason(string $value): ?string
    {
        foreach (self::INJECTION_PATTERNS as $pattern => $reason) {
            if (preg_match($pattern, $value) === 1) {
                return $reason;
            }
        }
        return null;
    }

    /** Safe ASCII file-name fragment. */
    public static function fileSlug(string $value, int $max = 40): string
    {
        $value = iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $value) ?: '';
        $value = (string)preg_replace('/[^A-Za-z0-9]+/', '-', $value);
        $value = trim($value, '-');
        return substr($value, 0, $max) ?: 'form';
    }
}
