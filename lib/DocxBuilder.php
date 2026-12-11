<?php
declare(strict_types=1);

if (!defined('CW_APP')) {
    http_response_code(403);
    exit;
}

/**
 * Fills a .docx template (a copy of the original form with {{placeholders}})
 * so the generated document keeps the original formatting.
 */
final class DocxBuilder
{
    private const PARTS_PATTERN = '#^word/(document|header\d+|footer\d+)\.xml$#';

    public static function escape(string $v): string
    {
        // Strip characters that are illegal in XML 1.0, then escape.
        $v = (string)preg_replace('/[^\x{9}\x{A}\x{D}\x{20}-\x{D7FF}\x{E000}-\x{FFFD}\x{10000}-\x{10FFFF}]/u', '', $v);
        $v = htmlspecialchars($v, ENT_XML1 | ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        return str_replace("\n", '</w:t><w:br/><w:t xml:space="preserve">', $v);
    }

    /** Removes a whole run that contains the given marker text. */
    private static function dropMarkerRun(string $xml, string $marker): string
    {
        $m = preg_quote($marker, '#');
        return (string)preg_replace('#<w:r>(?:(?!</w:r>).)*?' . $m . '.*?</w:r>#s', '', $xml);
    }

    /**
     * Optional paragraphs: [[OPT:key]] paragraphs are deleted when $scalars[key] is empty.
     * Box content: the [[BOX]] paragraph becomes one bold-header paragraph plus body text per block,
     * and as many blank [[BOXPAD]] lines are removed as are needed to keep the box roughly the same size.
     */
    private static function blocks(string $xml, array $scalars, array $blocks): string
    {
        foreach (array_unique(preg_match_all('#\[\[OPT:([a-z0-9_]+)\]\]#', $xml, $mm) ? $mm[1] : []) as $key) {
            $marker = '[[OPT:' . $key . ']]';
            if (trim((string)($scalars[$key] ?? '')) === '') {
                $xml = (string)preg_replace('#<w:p\b(?:(?!<w:p\b|</w:p>).)*?' . preg_quote($marker, '#') . '.*?</w:p>#s', '', $xml);
            } else {
                $xml = self::dropMarkerRun($xml, $marker);
            }
        }
        if (!str_contains($xml, '[[BOX]]')) {
            return $xml;
        }
        $linesUsed = 0;
        $xml = (string)preg_replace_callback('#<w:p\b(?:(?!<w:p\b|</w:p>).)*?\[\[BOX\]\].*?</w:p>#s', static function (array $m) use ($blocks, &$linesUsed): string {
            $pPr = preg_match('#<w:pPr>.*?</w:pPr>#s', $m[0], $pm) ? $pm[0] : '';
            // Schema order: keepNext first, spacing just before ind.
            $withSpacing = str_contains($pPr, '<w:ind ') ? str_replace('<w:ind ', '<w:spacing w:before="80"/><w:ind ', $pPr) : $pPr;
            $hpPr = str_replace('<w:pPr>', '<w:pPr><w:keepNext/>', $withSpacing);
            $kpPr = str_replace('<w:pPr>', '<w:pPr><w:keepNext/>', $pPr);
            $out = '';
            foreach ($blocks as $b) {
                $out .= '<w:p>' . $hpPr . '<w:r><w:rPr><w:b/><w:bCs/><w:color w:val="7A1717"/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr><w:t xml:space="preserve">'
                    . self::escape((string)$b['heading']) . '</w:t></w:r></w:p>';
                $linesUsed++;
                $text = (string)$b['text'];
                $out .= '<w:p>' . $pPr . '<w:r><w:rPr><w:b w:val="0"/><w:bCs w:val="0"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr><w:t xml:space="preserve">'
                    . self::escape($text) . '</w:t></w:r></w:p>';
                foreach (explode("\n", $text) as $line) {
                    $linesUsed += max(1, (int)ceil(mb_strlen($line) / 80));
                }
                // Extra fixed lines under a block (e.g. stat lines for the GWM to complete).
                $lines = array_values((array)($b['lines'] ?? []));
                while ($lines !== [] && (string)end($lines) === '') {
                    array_pop($lines); // no trailing blank at the end of a block
                }
                // Paragraph marks at the small size too, so blank lines stay short.
                $small = static fn(string $x): string => str_replace(['w:val="28"/>'], ['w:val="16"/>'], $x);
                if ($lines !== []) {
                    // Small grey label marking the lines as GWM-only.
                    $out .= '<w:p>' . $small($kpPr) . '<w:r><w:rPr><w:b w:val="0"/><w:bCs w:val="0"/><w:i/><w:iCs/><w:color w:val="8A8A8A"/><w:sz w:val="14"/><w:szCs w:val="14"/></w:rPr><w:t xml:space="preserve">For GWM usage only</w:t></w:r></w:p>';
                    $linesUsed++;
                }
                foreach ($lines as $line) {
                    // Smaller text so the GWM lines fit on one page.
                    $out .= '<w:p>' . $small($pPr) . '<w:r><w:rPr><w:b w:val="0"/><w:bCs w:val="0"/><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr><w:t xml:space="preserve">'
                        . self::escape((string)$line) . '</w:t></w:r></w:p>';
                    $linesUsed++;
                }
            }
            return $out;
        }, $xml, 1);
        $pads = preg_match_all('#\[\[BOXPAD\]\]#', $xml);
        // Keep 2 pad lines normally; long content may use them all so nothing spills.
        $remove = min($linesUsed > 30 ? $pads : max(0, $pads - 2), (int)ceil($linesUsed * 0.9));
        for ($i = 0; $i < $remove; $i++) {
            $xml = (string)preg_replace('#<w:p\b(?:(?!<w:p\b|</w:p>).)*?\[\[BOXPAD\]\].*?</w:p>#s', '', $xml, 1);
        }
        return self::dropMarkerRun($xml, '[[BOXPAD]]');
    }

    public static function fill(string $xml, array $scalars, array $lists, array $blocks = []): string
    {
        $xml = self::blocks($xml, $scalars, $blocks);
        // Repeatable bullet paragraphs: [[LIST:key:minimum]]
        $xml = (string)preg_replace_callback(
            '#<w:p\b(?:(?!<w:p\b|</w:p>).)*?\[\[LIST:([a-z0-9_]+):(\d+)\]\].*?</w:p>#s',
            static function (array $m) use ($lists): string {
                $items = array_values($lists[$m[1]] ?? []);
                $n = max(count($items), (int)$m[2]);
                $out = '';
                for ($i = 0; $i < $n; $i++) {
                    $out .= str_replace('[[LIST:' . $m[1] . ':' . $m[2] . ']]', self::escape((string)($items[$i] ?? '')), $m[0]);
                }
                return $out;
            },
            $xml
        );
        // Scalar placeholders: {{key}}
        return (string)preg_replace_callback(
            '/\{\{([a-z0-9_]+)\}\}/',
            static fn(array $m): string => self::escape((string)($scalars[$m[1]] ?? '')),
            $xml
        );
    }

    /** Builds the document and returns the path of a temporary file. */
    public static function build(string $template, array $scalars, array $lists, array $blocks = []): string
    {
        if (!class_exists('ZipArchive')) {
            throw new RuntimeException('The PHP zip extension is required.');
        }
        $tmpDir = is_writable(CW_STORAGE) ? CW_STORAGE : sys_get_temp_dir();
        $tmp = tempnam($tmpDir, 'cwdoc');
        if ($tmp === false || !copy($template, $tmp)) {
            throw new RuntimeException('Could not create a temporary document.');
        }
        $zip = new ZipArchive();
        if ($zip->open($tmp) !== true) {
            @unlink($tmp);
            throw new RuntimeException('Could not open the document template.');
        }
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $name = (string)$zip->getNameIndex($i);
            if (preg_match(self::PARTS_PATTERN, $name) !== 1) {
                continue;
            }
            $xml = (string)$zip->getFromIndex($i);
            if (str_contains($xml, '{{') || str_contains($xml, '[[')) {
                $zip->addFromString($name, self::fill($xml, $scalars, $lists, $blocks));
            }
        }
        $zip->close();
        return $tmp;
    }
}
