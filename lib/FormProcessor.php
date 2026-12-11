<?php
declare(strict_types=1);

if (!defined('CW_APP')) {
    http_response_code(403);
    exit;
}

/**
 * Validates a submission against the shared JSON form schema (data/forms.json)
 * and builds the placeholder values used by DocxBuilder.
 */
final class FormProcessor
{
    /** @var array<string,string> */
    public array $errors = [];
    /** @var array<string,mixed> */
    public array $clean = [];

    public function __construct(
        private readonly string $formId,
        private readonly array $def,
        private readonly ProfanityFilter $profanity,
    ) {
    }

    public function process(array $input): bool
    {
        foreach ($this->def['fields'] as $f) {
            $name = (string)$f['name'];
            // Fields that only apply to one choice are ignored (and cleared) when that choice isn't made.
            if (isset($f['when']) && ($this->clean[$f['when'][0]] ?? null) !== $f['when'][1]) {
                $this->clean[$name] = '';
                continue;
            }
            $raw = $input[$name] ?? null;
            $this->clean[$name] = match ($f['type']) {
                'text' => $this->text($f, $raw, false),
                'textarea' => $this->text($f, $raw, true),
                'select', 'radio', 'choice' => $this->choice($f, $raw),
                'number' => $this->number($f, $raw),
                'date' => $this->date($f, $raw),
                'list' => $this->list($f, $raw),
                default => null,
            };
        }
        if ($this->formId === 'resources') {
            $this->checkBudget();
        }
        return $this->errors === [];
    }

    private function fail(string $field, string $msg): void
    {
        $this->errors[$field] ??= $msg;
    }

    private function screen(string $field, string $value): bool
    {
        if ($value === '') {
            return true;
        }
        $reason = Sanitiser::injectionReason($value);
        if ($reason !== null) {
            $this->fail($field, $reason);
            return false;
        }
        if ($this->profanity->isProfane($value)) {
            $this->fail($field, 'Please remove the offensive language.');
            return false;
        }
        return true;
    }

    private function text(array $f, mixed $raw, bool $multi): string
    {
        $name = $f['name'];
        if ($raw !== null && !is_string($raw) && !is_int($raw) && !is_float($raw)) {
            $this->fail($name, 'Invalid value.');
            return '';
        }
        $v = Sanitiser::normalise($raw, $multi);
        $max = (int)($f['max'] ?? 200);
        if (!empty($f['required']) && $v === '') {
            $this->fail($name, 'This field is required.');
        } elseif (mb_strlen($v) > $max) {
            $this->fail($name, "Please keep this under {$max} characters.");
        } elseif (!$this->screen($name, $v)) {
            return '';
        }
        return $v;
    }

    private function choice(array $f, mixed $raw): string
    {
        $v = is_string($raw) ? Sanitiser::normalise($raw, false) : '';
        if ($v === '' && isset($f['default'])) {
            $v = (string)$f['default'];
        }
        if ($v === '') {
            if (!empty($f['required'])) {
                $this->fail($f['name'], 'Please choose an option.');
            }
            return '';
        }
        if (!in_array($v, $f['options'], true)) {
            $this->fail($f['name'], 'Please choose one of the listed options.');
            return '';
        }
        return $v;
    }

    private function number(array $f, mixed $raw): ?int
    {
        $name = $f['name'];
        if ($raw === null || $raw === '') {
            if (!empty($f['required'])) {
                $this->fail($name, 'This field is required.');
            }
            return null;
        }
        $s = is_int($raw) ? (string)$raw : (is_string($raw) ? trim($raw) : '');
        if (preg_match('/^\d{1,4}$/', $s) !== 1) {
            $this->fail($name, 'Please enter a whole number.');
            return null;
        }
        $n = (int)$s;
        if ($n < (int)($f['min'] ?? 0) || $n > (int)($f['max'] ?? 9999)) {
            $this->fail($name, sprintf('Please enter a number from %d to %d.', $f['min'] ?? 0, $f['max'] ?? 9999));
            return null;
        }
        $step = (int)($f['step'] ?? 1);
        if ($step > 1 && $n % $step !== 0) {
            $this->fail($name, "Please spend points in multiples of {$step}.");
            return null;
        }
        return $n;
    }

    private function date(array $f, mixed $raw): string
    {
        $s = is_string($raw) ? trim($raw) : '';
        if ($s === '') {
            if (!empty($f['required'])) {
                $this->fail($f['name'], 'Please choose a date.');
            }
            return '';
        }
        if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $s, $m) !== 1 || !checkdate((int)$m[2], (int)$m[3], (int)$m[1])) {
            $this->fail($f['name'], 'Please enter a valid date.');
            return '';
        }
        return sprintf('%02d/%02d/%04d', (int)$m[3], (int)$m[2], (int)$m[1]);
    }

    /** @return list<string> */
    private function list(array $f, mixed $raw): array
    {
        $name = $f['name'];
        if ($raw === null || $raw === '') {
            return [];
        }
        if (!is_array($raw) || !array_is_list($raw)) {
            $this->fail($name, 'Invalid list.');
            return [];
        }
        $items = [];
        foreach ($raw as $item) {
            if (!is_string($item)) {
                $this->fail($name, 'Invalid list item.');
                return [];
            }
            $v = Sanitiser::normalise($item, false);
            if ($v === '') {
                continue;
            }
            if (mb_strlen($v) > (int)($f['max'] ?? 300)) {
                $this->fail($name, 'Please keep each entry under ' . (int)$f['max'] . ' characters.');
                return [];
            }
            if (!$this->screen($name, $v)) {
                return [];
            }
            $items[] = $v;
        }
        if (count($items) > (int)($f['max_items'] ?? 20)) {
            $this->fail($name, 'Too many entries.');
            return [];
        }
        return $items;
    }

    /** Resource form: points may not exceed the chosen budget. */
    private function checkBudget(): void
    {
        $spent = $this->spent();
        $budget = $this->budget();
        if ($budget === null) {
            if ($spent > 0) {
                $this->fail('total_points', 'Enter your rolled Total Resource Points before allocating them.');
            }
            return;
        }
        if ($spent > $budget) {
            $this->fail('spend', "You have spent {$spent} points but only have {$budget}.");
        }
    }

    private function spent(): int
    {
        $t = 0;
        foreach ($this->def['fields'] as $f) {
            if (($f['group'] ?? '') === 'spend') {
                $t += (int)($this->clean[$f['name']] ?? 0);
            }
        }
        return $t;
    }

    private function budget(): ?int
    {
        if (($this->clean['method'] ?? '') === 'Rolled') {
            $t = $this->clean['total_points'] ?? null;
            return is_int($t) && $t > 0 ? $t : null;
        }
        $start = (string)($this->clean['start'] ?? '');
        return isset($this->def['budgets'][$start]) ? (int)$this->def['budgets'][$start] : null;
    }

    /** Values for the {{placeholders}} and [[LIST:...]] markers in the template. */
    public function placeholders(): array
    {
        $c = $this->clean;
        $s = [];
        $lists = [];
        foreach ($this->def['fields'] as $f) {
            $v = $c[$f['name']] ?? '';
            if ($f['type'] === 'list') {
                $lists[$f['name']] = $v;
            } else {
                $s[$f['name']] = $v === null ? '' : (string)$v;
            }
        }
        switch ($this->formId) {
            case 'character':
                $s['archetype_sep'] = $c['archetype_prereq'] !== '' ? ' – ' : ' ';
                if ($c['archetype_prereq'] === '') {
                    $s['archetype_prereq'] = 'Include how your character has the prerequisites';
                }
                break;
            case 'resources':
                foreach ($this->def['fields'] as $f) {
                    if (($f['group'] ?? '') !== 'spend') {
                        continue;
                    }
                    $pts = (int)($c[$f['name']] ?? 0);
                    $qty = intdiv($pts, (int)$f['cost']) * (int)$f['yieldQty'];
                    $s[$f['name']] = $pts > 0 ? sprintf('%d  (%d point%s)', $qty, $pts, $pts === 1 ? '' : 's') : '';
                }
                $budget = $this->budget();
                $s['start'] = $c['start'] !== '' ? $c['start'] : 'Regular/Boost';
                $s['pointbuy'] = ($c['method'] === 'Point Buy')
                    ? sprintf('– chosen: %d points (%s)', $budget ?? 0, $c['start'])
                    : '– not used (rolled)';
                $s['spend_summary'] = sprintf('Points spent: %d of %s', $this->spent(), $budget === null ? '?' : (string)$budget);
                break;
            case 'nonstandard':
                $o = $this->def['options'];
                // Stat lines left for the GWM to complete.
                $stats = ['Creation Cost:', 'Output:', 'Special Output:', 'Upkeep:', 'Special Costs:', 'Toughness:', 'Repair Cost:'];
                $blocks = [['heading' => 'Application type', 'text' => $c['option']]];
                if ($c['option'] === $o[0]) {
                    $blocks[] = ['heading' => 'Building 1 Name', 'text' => $c['b1_name']];
                    $blocks[] = ['heading' => 'Building 1 Description', 'text' => $c['b1_desc'], 'lines' => $stats];
                    $blocks[] = ['heading' => 'Building 2 Name', 'text' => $c['b2_name']];
                    $blocks[] = ['heading' => 'Building 2 Description', 'text' => $c['b2_desc'], 'lines' => $stats];
                } elseif ($c['option'] === $o[1]) {
                    $levels = [];
                    for ($i = 0; $i < 3; $i++) {
                        $levels = array_merge($levels, ['Level (  )'], $stats, ['']);
                    }
                    $blocks[] = ['heading' => 'Building(s) Name', 'text' => $c['lv_name']];
                    $blocks[] = ['heading' => 'Building(s) Description', 'text' => $c['lv_desc'], 'lines' => $levels];
                } else {
                    $blocks[] = ['heading' => 'Archetype/Special Output', 'text' => $c['arch_desc']];
                }
                return ['scalars' => $s, 'lists' => $lists, 'blocks' => $blocks];
            case 'turn':
                // Short date on its own line so it fits the narrow header cell.
                if ($s['date'] !== '' && preg_match('#^(\d{2})/(\d{2})/\d{2}(\d{2})$#', $s['date'], $m) === 1) {
                    $s['date'] = "\n{$m[1]}/{$m[2]}/{$m[3]}";
                }
                break;
        }
        return ['scalars' => $s, 'lists' => $lists, 'blocks' => []];
    }

    public function fileName(): string
    {
        $who = (string)($this->clean['character'] ?? '');
        return $this->def['filename'] . '-' . Sanitiser::fileSlug($who !== '' ? $who : 'form') . '.docx';
    }
}
