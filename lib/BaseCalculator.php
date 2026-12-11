<?php
declare(strict_types=1);

if (!defined('CW_APP')) {
    http_response_code(403);
    exit;
}

/**
 * Validates a Base Calculator layout against data/base.json (built from the
 * rulebook) and recalculates upkeep and output. Totals sent by the browser
 * are never trusted.
 */
final class BaseCalculator
{
    public const MAX_WEAR = 999;
    public const MAX_BASES = 6;      // the first base plus up to 5 more
    public const MAX_CITY = 30;      // characters in a city name

    /** @var array<string,array> */
    private array $byId = [];
    public int $cols;
    public int $rows;
    /** Number of squares in the base: 16 to start, plus any added (expanded) squares. */
    public int $size;
    public int $startSize;
    public int $maxSize;
    /** @var list<string> */
    public array $errors = [];
    /** @var list<array{b:array,at:int,choice:string,wear:int}> */
    public array $placed = [];

    public function __construct(private readonly array $data)
    {
        foreach ($data['buildings'] as $b) {
            $this->byId[(string)$b['id']] = $b;
        }
        $this->cols = (int)$data['cols'];
        $this->rows = (int)$data['rows'];
        $this->startSize = $this->cols * $this->rows;
        $this->maxSize = (int)($data['maxSquares'] ?? $this->startSize);
        $this->size = $this->startSize;
    }

    /** Sets the number of squares (starting 4x4 plus added squares, always 4 wide). */
    public function setSize(mixed $size): bool
    {
        if ($size === null) {
            return true;
        }
        if (!is_int($size) || $size < $this->startSize || $size > $this->maxSize) {
            $this->errors[] = "The base must have between {$this->startSize} and {$this->maxSize} squares.";
            return false;
        }
        $this->size = $size;
        return true;
    }

    public function added(): int
    {
        return $this->size - $this->startSize;
    }

    /** Rulebook p. 19: the nth added square costs n influence points and 150s x n. */
    public function expansionCost(): array
    {
        $n = $this->added();
        $t = intdiv($n * ($n + 1), 2);
        return ['influence' => $t, 'signets' => 150 * $t];
    }

    /**
     * Registers the player's non-standard buildings (sent with the export).
     * Every field is re-validated here; nothing from the browser is trusted.
     */
    public function loadCustoms(mixed $customs, ProfanityFilter $profanity): bool
    {
        if ($customs === null || $customs === []) {
            return true;
        }
        $lim = $this->data['custom'];
        if (!is_array($customs) || !array_is_list($customs) || count($customs) > (int)$lim['maxCustom']) {
            $this->errors[] = 'The non-standard buildings could not be read.';
            return false;
        }
        $allowed = [];
        foreach ($lim['resources'] as $g) {
            foreach ($g['items'] as $r) {
                $allowed[$r] = true;
            }
        }
        foreach ($customs as $c) {
            if (!is_array($c)) {
                $this->errors[] = 'The non-standard buildings could not be read.';
                return false;
            }
            $id = is_string($c['id'] ?? null) ? $c['id'] : '';
            if (preg_match('/^custom-[1-9]\d{0,5}$/', $id) !== 1 || isset($this->byId[$id])) {
                $this->errors[] = 'A non-standard building has an invalid id.';
                return false;
            }
            $name = Sanitiser::normalise($c['name'] ?? '', false);
            // Only echo the name back once it has passed every check.
            $label = 'A non-standard building';
            $fail = function (string $why) use (&$label): bool {
                $this->errors[] = $label . ': ' . $why;
                return false;
            };
            if ($name === '' || mb_strlen($name) > (int)$lim['maxName']) {
                return $fail('a name of 1 to ' . $lim['maxName'] . ' characters is required.');
            }
            $texts = ['name' => $name];
            foreach (['special', 'specialCost'] as $k) {
                $t = Sanitiser::normalise($c[$k] ?? '', false);
                if (mb_strlen($t) > (int)$lim['maxText']) {
                    return $fail('special output and special costs must be ' . $lim['maxText'] . ' characters or fewer.');
                }
                $texts[$k] = $t;
            }
            foreach ($texts as $t) {
                if ($t === '') {
                    continue;
                }
                $why = Sanitiser::injectionReason($t);
                if ($why !== null) {
                    return $fail($why);
                }
                if ($profanity->isProfane($t)) {
                    return $fail('please remove the offensive language.');
                }
            }
            $label = $name;
            $int = static fn($v, int $min, int $max): ?int => is_int($v) && $v >= $min && $v <= $max ? $v : null;
            $size = $int($c['size'] ?? null, 1, (int)$lim['maxSize']);
            $tough = $int($c['toughness'] ?? null, 1, (int)$lim['maxToughness']);
            $billets = ($c['billets'] ?? null) === null ? 0 : $int($c['billets'], 0, (int)$lim['maxBillets']);
            if ($size === null) {
                return $fail('size must be 1 to ' . $lim['maxSize'] . ' squares.');
            }
            if ($tough === null) {
                return $fail('toughness must be a whole number from 1 to ' . $lim['maxToughness'] . '.');
            }
            if ($billets === null) {
                return $fail('billets must be a whole number from 0 to ' . $lim['maxBillets'] . '.');
            }
            $lists = [];
            foreach (['output', 'upkeep', 'repair'] as $k) {
                $raw = $c[$k] ?? [];
                if (!is_array($raw) || ($raw !== [] && array_is_list($raw))) {
                    return $fail("the {$k} list could not be read.");
                }
                $list = [];
                foreach ($raw as $r => $q) {
                    if (!isset($allowed[$r]) || $int($q, 0, (int)$lim['maxQty']) === null) {
                        return $fail("the {$k} list contains an unknown resource or amount.");
                    }
                    if ($q > 0) {
                        $list[] = ['r' => (string)$r, 'q' => $q];
                    }
                }
                $lists[$k] = $list;
            }
            if ($lists['repair'] === []) {
                return $fail('choose at least one resource for the repair cost.');
            }
            $this->byId[$id] = [
                'id' => $id, 'name' => $name, 'label' => $name, 'level' => 'NS', 'squares' => $size,
                'upkeep' => $lists['upkeep'], 'output' => $lists['output'], 'effects' => [],
                'special' => $texts['special'], 'specialCost' => $texts['specialCost'], 'billets' => $billets,
                'toughness' => (string)$tough, 'creation' => '', 'repair' => self::fmt($lists['repair']),
                'notes' => 'Non-standard CW building', 'wiki' => '', 'choice' => null, 'page' => 0,
            ];
        }
        return true;
    }

    public function load(mixed $placements): bool
    {
        if (!is_array($placements) || !array_is_list($placements)) {
            $this->errors[] = 'The base layout could not be read.';
            return false;
        }
        $size = $this->size;
        if (count($placements) > $size) {
            $this->errors[] = 'Too many buildings for the grid.';
            return false;
        }
        $used = array_fill(0, $size, false);
        foreach ($placements as $p) {
            if (!is_array($p)) {
                $this->errors[] = 'The base layout could not be read.';
                return false;
            }
            $id = is_string($p['id'] ?? null) ? $p['id'] : '';
            $at = $p['at'] ?? null;
            if (!isset($this->byId[$id]) || !is_int($at) || $at < 0 || $at >= $size) {
                $this->errors[] = 'The layout contains an unknown building or position.';
                return false;
            }
            $b = $this->byId[$id];
            $choice = '';
            if (!empty($b['choice'])) {
                $choice = is_string($p['choice'] ?? null) ? $p['choice'] : '';
                if (!in_array($choice, $this->data['choices'][$b['choice']]['options'], true)) {
                    $this->errors[] = 'Please choose an option for ' . $b['label'] . '.';
                    return false;
                }
            }
            $wear = $p['wear'] ?? 0;
            if (!is_int($wear) || $wear < 0 || $wear > self::MAX_WEAR) {
                $this->errors[] = 'Wear for ' . $b['label'] . ' must be a whole number from 0 to ' . self::MAX_WEAR . '.';
                return false;
            }
            $n = (int)$b['squares'];
            if ($at + $n > $size) {
                $this->errors[] = $b['label'] . ' does not fit at the end of the grid.';
                return false;
            }
            for ($i = $at; $i < $at + $n; $i++) {
                if ($used[$i]) {
                    $this->errors[] = 'Two buildings overlap on the grid.';
                    return false;
                }
                $used[$i] = true;
            }
            $this->placed[] = ['b' => $b, 'at' => $at, 'choice' => $choice, 'wear' => $wear];
        }
        // Upkeep is paid left to right, top row first.
        usort($this->placed, static fn($x, $y) => $x['at'] <=> $y['at']);
        return true;
    }

    /** @return list<array{r:string,q:int}> */
    public static function items(array $list, string $choice): array
    {
        $out = [];
        foreach ($list as $it) {
            $out[] = ['r' => str_replace('{choice}', $choice !== '' ? $choice : 'chosen', (string)$it['r']), 'q' => (int)$it['q']];
        }
        return $out;
    }

    /** @return array<string,int> ordered resource => quantity */
    public function totals(string $kind): array
    {
        $t = [];
        foreach ($this->placed as $p) {
            foreach (self::items($p['b'][$kind], $p['choice']) as $it) {
                $t[$it['r']] = ($t[$it['r']] ?? 0) + $it['q'];
            }
        }
        return $this->order($t);
    }

    /** @param array<string,int> $t */
    public function order(array $t): array
    {
        $rank = array_flip($this->data['order']);
        uksort($t, static function ($a, $b) use ($rank) {
            $ra = $rank[$a] ?? 999;
            $rb = $rank[$b] ?? 999;
            return $ra === $rb ? strcmp($a, $b) : $ra <=> $rb;
        });
        return $t;
    }

    public function billets(): int
    {
        return array_sum(array_map(static fn($p) => (int)$p['b']['billets'], $this->placed));
    }

    /** @return list<string> */
    public function effects(): array
    {
        $e = [];
        foreach ($this->placed as $p) {
            foreach ($p['b']['effects'] as $x) {
                $e[] = $p['b']['label'] . ': ' . $x;
            }
        }
        return $e;
    }

    public function label(array $p): string
    {
        $l = (string)$p['b']['label'];
        return $p['choice'] !== '' ? $l . ' – ' . $p['choice'] : $l;
    }

    public static function fmt(array $items): string
    {
        return implode(', ', array_map(static fn($i) => $i['r'] === 'Signets' ? $i['q'] . 's' : $i['q'] . ' ' . $i['r'], $items));
    }
}
