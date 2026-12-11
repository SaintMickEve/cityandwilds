<?php
declare(strict_types=1);

if (!defined('CW_APP')) {
    http_response_code(403);
    exit;
}

/**
 * Swear filter with leet-speak normalisation, repeated-letter collapsing and
 * spaced-out letter detection. Whole-word list avoids the "Scunthorpe problem"
 * for words such as Assassin or Cockatrice.
 */
final class ProfanityFilter
{
    /** @var list<string> */
    private array $substring;
    /** @var array<string,true> */
    private array $words;
    /** @var array<string,true> */
    private array $allow;

    private const LEET = [
        '0' => 'o', '1' => 'i', '!' => 'i', '|' => 'i', '3' => 'e', '4' => 'a', '@' => 'a',
        '5' => 's', '$' => 's', '7' => 't', '+' => 't', '8' => 'b', '9' => 'g', '€' => 'e', '£' => 'l',
    ];

    public function __construct(array $lists)
    {
        $this->substring = array_values(array_map(fn($w) => self::squash((string)$w), $lists['substring'] ?? []));
        $this->words = array_fill_keys(array_map('strval', $lists['words'] ?? []), true);
        $this->allow = array_fill_keys(array_map('strval', $lists['allow'] ?? []), true);
    }

    public static function squash(string $s): string
    {
        return (string)preg_replace('/(.)\1+/u', '$1', $s);
    }

    /** @return list<string> */
    private static function tokens(string $text): array
    {
        $text = mb_strtolower($text, 'UTF-8');
        if (class_exists('Normalizer')) {
            $d = Normalizer::normalize($text, Normalizer::FORM_KD);
            if (is_string($d)) {
                $text = (string)preg_replace('/\p{Mn}+/u', '', $d);
            }
        }
        // Leet substitutions only inside words (digits between letters etc.).
        $text = (string)preg_replace_callback('/[\p{L}0-9!|@$+€£]+/u', static function ($m) {
            $w = $m[0];
            if (preg_match('/^[0-9]+$/', $w)) {
                return $w; // plain numbers stay numbers
            }
            return strtr($w, self::LEET);
        }, $text);
        $tokens = preg_split('/[^\p{L}]+/u', $text, -1, PREG_SPLIT_NO_EMPTY) ?: [];
        // Join runs of single letters: "f u c k" / "f.u.c.k".
        $out = $tokens;
        $run = '';
        foreach ($tokens as $t) {
            if (mb_strlen($t) === 1) {
                $run .= $t;
            } else {
                if (mb_strlen($run) > 2) {
                    $out[] = $run;
                }
                $run = '';
            }
        }
        if (mb_strlen($run) > 2) {
            $out[] = $run;
        }
        return $out;
    }

    public function isProfane(string $text): bool
    {
        foreach (self::tokens($text) as $tok) {
            if (isset($this->allow[$tok])) {
                continue;
            }
            $reduced = (string)preg_replace('/(.)\1{2,}/u', '$1$1', $tok); // "asssss" -> "ass"
            if (isset($this->words[$tok]) || isset($this->words[$reduced]) || (mb_strlen(self::squash($tok)) > 3 && isset($this->words[self::squash($tok)]))) {
                return true;
            }
            $sq = self::squash($tok);
            if (isset($this->allow[$sq])) {
                continue;
            }
            foreach ($this->substring as $bad) {
                if ($bad !== '' && str_contains($sq, $bad)) {
                    return true;
                }
            }
        }
        return false;
    }
}
