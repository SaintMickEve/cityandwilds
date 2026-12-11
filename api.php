<?php
/**
 * City and Wilds Info - document generation endpoint.
 * POST api.php?form=character|resources|turn  (JSON body, X-CSRF-Token header)
 *   Returns a .docx download, or JSON {ok:false, errors:{field:message}}.
 * POST api.php?export=base  (JSON {bases:[{name, size, placements:[{id,at,choice,wear}]}], customs:[non-standard buildings]})
 *   Returns the "Export my base" .xlsx. Nothing is stored on the server.
 */
declare(strict_types=1);
define('CW_APP', true);
require __DIR__ . '/lib/bootstrap.php';

cw_security_headers();
header('Cache-Control: no-store');

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    cw_json(405, ['ok' => false, 'message' => 'Method not allowed.']);
}

// Same-origin check (defence in depth alongside the CSRF token).
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$host = $_SERVER['HTTP_HOST'] ?? '';
if ($origin !== '' && parse_url($origin, PHP_URL_HOST) !== parse_url('//' . $host, PHP_URL_HOST)) {
    cw_json(403, ['ok' => false, 'message' => 'Cross-site requests are not allowed.']);
}

$ctype = strtolower((string)($_SERVER['CONTENT_TYPE'] ?? ''));
if (!str_starts_with($ctype, 'application/json')) {
    cw_json(415, ['ok' => false, 'message' => 'Unsupported content type.']);
}
if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > CW_MAX_BODY) {
    cw_json(413, ['ok' => false, 'message' => 'Your submission is too large.']);
}

cw_session_start();
$token = (string)($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
if (empty($_SESSION['csrf']) || !is_string($_SESSION['csrf']) || !hash_equals($_SESSION['csrf'], $token)) {
    cw_json(403, ['ok' => false, 'message' => 'Your session has expired. Please refresh the page and try again.']);
}
session_write_close();

$formId = (string)($_GET['form'] ?? '');
$export = (string)($_GET['export'] ?? '');
if ($export !== '' && $export !== 'base') {
    cw_json(404, ['ok' => false, 'message' => 'Unknown export.']);
}
if ($export === '' && !in_array($formId, ['character', 'resources', 'turn', 'nonstandard'], true)) {
    cw_json(404, ['ok' => false, 'message' => 'Unknown form.']);
}

$raw = (string)file_get_contents('php://input', false, null, 0, CW_MAX_BODY + 1);
if (strlen($raw) > CW_MAX_BODY) {
    cw_json(413, ['ok' => false, 'message' => 'Your submission is too large.']);
}
try {
    $input = json_decode($raw, true, 8, JSON_THROW_ON_ERROR);
} catch (JsonException) {
    cw_json(400, ['ok' => false, 'message' => 'The submission could not be read.']);
}
if (!is_array($input) || array_is_list($input)) {
    cw_json(400, ['ok' => false, 'message' => 'The submission could not be read.']);
}

// Honeypot: real people never see or fill this field.
if (isset($input['website']) && $input['website'] !== '') {
    cw_json(400, ['ok' => false, 'message' => 'The submission could not be read.']);
}

if (cw_rate_limited()) {
    header('Retry-After: ' . CW_RATE_WINDOW);
    cw_json(429, ['ok' => false, 'message' => 'Too many documents generated. Please wait a few minutes and try again.']);
}

if ($export === 'base') {
    try {
        $baseData = cw_load_json('base.json');
        $profanity = new ProfanityFilter(cw_load_json('profanity.json'));
    } catch (Throwable) {
        cw_json(500, ['ok' => false, 'message' => 'The site is misconfigured (data files missing).']);
    }
    // One or more bases. The older single-base shape {size, placements} is still accepted.
    $bases = $input['bases'] ?? [['name' => '', 'size' => $input['size'] ?? null, 'placements' => $input['placements'] ?? null]];
    if (!is_array($bases) || !array_is_list($bases) || $bases === [] || count($bases) > BaseCalculator::MAX_BASES) {
        cw_json(422, ['ok' => false, 'message' => 'You can export between 1 and ' . BaseCalculator::MAX_BASES . ' bases.']);
    }
    $calcs = [];
    $names = [];
    foreach ($bases as $i => $bs) {
        $label = 'Base ' . ($i + 1);
        if (!is_array($bs)) {
            cw_json(422, ['ok' => false, 'message' => $label . ' could not be read.']);
        }
        $city = Sanitiser::normalise($bs['name'] ?? '', false);
        if (mb_strlen($city) > BaseCalculator::MAX_CITY
            || ($city !== '' && (Sanitiser::injectionReason($city) !== null || $profanity->isProfane($city)))) {
            cw_json(422, ['ok' => false, 'message' => $label . ': please check the city name (up to ' . BaseCalculator::MAX_CITY . ' characters, no code or offensive language).']);
        }
        $calc = new BaseCalculator($baseData);
        if (!$calc->setSize($bs['size'] ?? null) || !$calc->loadCustoms($input['customs'] ?? null, $profanity) || !$calc->load($bs['placements'] ?? null)) {
            cw_json(422, ['ok' => false, 'message' => $label . ': ' . ($calc->errors[0] ?? 'the layout could not be read.')]);
        }
        $calcs[] = $calc;
        $names[] = $city;
    }
    try {
        $file = BaseExport::build($calcs, $names);
    } catch (Throwable) {
        cw_json(500, ['ok' => false, 'message' => 'Sorry, the spreadsheet could not be created.']);
    }
    $name = 'Cities-and-Wilds-Base.xlsx';
    header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    header('Content-Disposition: attachment; filename="' . $name . '"; filename*=UTF-8\'\'' . rawurlencode($name));
    header('Content-Length: ' . (string)filesize($file));
    readfile($file);
    @unlink($file);
    exit;
}

try {
    $forms = cw_load_json('forms.json');
    $profanity = new ProfanityFilter(cw_load_json('profanity.json'));
} catch (Throwable) {
    cw_json(500, ['ok' => false, 'message' => 'The site is misconfigured (data files missing).']);
}

$processor = new FormProcessor($formId, $forms[$formId], $profanity);
if (!$processor->process($input)) {
    cw_json(422, ['ok' => false, 'message' => 'Please correct the highlighted fields.', 'errors' => $processor->errors]);
}

$template = CW_TEMPLATES . '/' . basename((string)$forms[$formId]['template']);
try {
    $ph = $processor->placeholders();
    $file = DocxBuilder::build($template, $ph['scalars'], $ph['lists'], $ph['blocks']);
} catch (Throwable) {
    cw_json(500, ['ok' => false, 'message' => 'Sorry, the document could not be created.']);
}

$name = $processor->fileName();
header('Content-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document');
header('Content-Disposition: attachment; filename="' . $name . '"; filename*=UTF-8\'\'' . rawurlencode($name));
header('Content-Length: ' . (string)filesize($file));
readfile($file);
@unlink($file);
exit;
