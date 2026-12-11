<?php
declare(strict_types=1);

if (!defined('CW_APP')) {
    http_response_code(403);
    exit;
}

/**
 * Builds the "Export my base" workbook from one or more validated
 * BaseCalculators (one per base). Totals cover every base together.
 */
final class BaseExport
{
    /**
     * @param list<BaseCalculator> $calcs one per base, in order
     * @param list<string> $names city names (already validated; may be blank)
     */
    public static function build(array $calcs, array $names): string
    {
        $x = new XlsxWriter();
        $first = $calcs[0];
        $cols = $first->cols;
        $title = 'Cities and Wilds Base';
        $multi = count($calcs) > 1;
        $baseLabel = static fn(int $i): string => 'Base ' . ($i + 1) . (($names[$i] ?? '') !== '' ? ' – ' . $names[$i] : '');

        // Every placed building across all bases, in upkeep order (base 1 first).
        $all = [];
        foreach ($calcs as $bi => $calc) {
            foreach ($calc->placed as $p) {
                $all[] = ['bi' => $bi, 'p' => $p, 'calc' => $calc];
            }
        }
        $totals = [];
        foreach (['upkeep', 'output'] as $kind) {
            $t = [];
            foreach ($calcs as $calc) {
                foreach ($calc->totals($kind) as $r => $q) {
                    $t[$r] = ($t[$r] ?? 0) + $q;
                }
            }
            $totals[$kind] = $first->order($t);
        }
        $billets = array_sum(array_map(static fn($c) => $c->billets(), $calcs));
        $effects = [];
        foreach ($all as $a) {
            foreach ($a['p']['b']['effects'] as $e) {
                $effects[] = ($multi ? 'Base ' . ($a['bi'] + 1) . ', ' : '') . $a['p']['b']['label'] . ': ' . $e;
            }
        }

        // ---------- Upkeep / Output sheets (numbers + SUM formulas) ----------
        $sheets = [];
        foreach (['upkeep' => 'Upkeep', 'output' => 'Output'] as $kind => $name) {
            $s = $x->addSheet($name);
            $res = array_keys($totals[$kind]);
            $x->set($s, 0, 0, $name . ' per Main Turn', XlsxWriter::TITLE);
            $x->set($s, 1, 0, 'Calculated from the Cities and Wilds v2 rulebook building stats, for all of your bases together. Edit any number and the totals update.', XlsxWriter::NOTE);
            $hdr = 3;
            $x->set($s, $hdr, 0, 'Order', XlsxWriter::HEADER);
            $x->set($s, $hdr, 1, 'Base', XlsxWriter::HEADER);
            $x->set($s, $hdr, 2, 'Building', XlsxWriter::HEADER);
            foreach ($res as $i => $r) {
                $x->set($s, $hdr, 3 + $i, $r, XlsxWriter::HEADER);
                $x->width($s, 3 + $i, max(10, min(22, mb_strlen($r) + 3)));
            }
            if ($kind === 'output') {
                $x->set($s, $hdr, 3 + count($res), 'Other effects', XlsxWriter::HEADER);
                $x->width($s, 3 + count($res), 60);
            }
            $x->width($s, 0, 8);
            $x->width($s, 1, 24);
            $x->width($s, 2, 34);
            $r = $hdr + 1;
            foreach ($all as $i => $a) {
                $p = $a['p'];
                $x->set($s, $r, 0, $i + 1);
                $x->set($s, $r, 1, $baseLabel($a['bi']));
                $x->set($s, $r, 2, $a['calc']->label($p));
                $have = [];
                foreach (BaseCalculator::items($p['b'][$kind], $p['choice']) as $it) {
                    $have[$it['r']] = ($have[$it['r']] ?? 0) + $it['q'];
                }
                foreach ($res as $j => $name2) {
                    if (isset($have[$name2])) {
                        $x->set($s, $r, 3 + $j, $have[$name2]);
                    }
                }
                if ($kind === 'output' && $p['b']['effects']) {
                    $x->set($s, $r, 3 + count($res), implode('; ', $p['b']['effects']), XlsxWriter::WRAP);
                }
                $r++;
            }
            $totalRow = $r;
            $x->set($s, $totalRow, 0, '', XlsxWriter::TOTAL);
            $x->set($s, $totalRow, 1, '', XlsxWriter::TOTAL);
            $x->set($s, $totalRow, 2, 'TOTAL', XlsxWriter::TOTAL);
            foreach ($res as $j => $name2) {
                $col = XlsxWriter::colName(3 + $j);
                $x->formula($s, $totalRow, 3 + $j, 'SUM(' . $col . ($hdr + 2) . ':' . $col . $r . ')', XlsxWriter::TOTAL, $totals[$kind][$name2]);
            }
            $sheets[$kind] = ['res' => $res, 'row' => $totalRow, 'name' => $name];
        }

        // ---------- Buildings list ----------
        $b = $x->addSheet('Buildings');
        $x->set($b, 0, 0, 'Buildings in upkeep order', XlsxWriter::TITLE);
        $x->set($b, 1, 0, 'Upkeep is paid base by base, left to right across each grid, top row first.', XlsxWriter::NOTE);
        $heads = ['Order', 'Base', 'Building', 'Level', 'Squares', 'Grid position', 'Upkeep', 'Output', 'Special output', 'Special costs', 'Billets', 'Toughness', 'Wear', 'Creation cost', 'Repair cost', 'Rulebook page'];
        $widths = [8, 24, 32, 10, 9, 26, 34, 34, 34, 30, 9, 11, 8, 30, 18, 13];
        foreach ($heads as $i => $hd) {
            $x->set($b, 3, $i, $hd, XlsxWriter::HEADER);
            $x->width($b, $i, $widths[$i]);
        }
        foreach ($all as $i => $a) {
            $r = 4 + $i;
            $p = $a['p'];
            $bd = $p['b'];
            $out = BaseCalculator::fmt(BaseCalculator::items($bd['output'], $p['choice']));
            if ($bd['effects']) {
                $out = trim($out . ($out !== '' ? '; ' : '') . implode('; ', $bd['effects']));
            }
            $vals = [$i + 1, $baseLabel($a['bi']), $a['calc']->label($p),
                match ((string)$bd['level']) { 'R' => 'Restricted (2)', 'NS' => 'Non-standard', default => 'Level ' . $bd['level'] },
                (int)$bd['squares'], self::position($p['at'], (int)$bd['squares'], $cols),
                BaseCalculator::fmt(BaseCalculator::items($bd['upkeep'], $p['choice'])), $out, (string)$bd['special'], (string)$bd['specialCost'],
                (int)$bd['billets'] ?: '', (string)$bd['toughness'], (int)$p['wear'], (string)$bd['creation'], (string)($bd['repair'] ?? ''),
                (int)$bd['page'] ?: 'Not in rulebook'];
            foreach ($vals as $c => $v) {
                $x->set($b, $r, $c, $v, XlsxWriter::WRAP);
            }
        }

        // ---------- Base Grid: every base, one under another, then the combined totals ----------
        $g = $x->addSheet('Base Grid');
        $x->set($g, 0, 0, $title, XlsxWriter::TITLE);
        $x->set($g, 1, 0, 'Exported from City and Wilds Info – Base Calculator on ' . gmdate('d/m/Y') . '. This information is not captured by the site.', XlsxWriter::NOTE);
        $x->width($g, 0, 7);
        for ($c = 0; $c < $cols; $c++) {
            $x->width($g, 1 + $c, 24);
        }
        $row = 3;
        foreach ($calcs as $bi => $calc) {
            $row = self::grid($x, $g, $calc, $baseLabel($bi), $row) + 1;
        }

        // Totals boxes under the grids, linked to the Upkeep/Output sheets.
        $top = $row;
        $half = intdiv($cols, 2);
        foreach ([['upkeep', $multi ? 'Total Upkeep Costs (all bases)' : 'Total Upkeep Costs', 1], ['output', $multi ? 'Total Output (all bases)' : 'Total Output', 1 + $half]] as [$kind, $label, $c0]) {
            $x->set($g, $top, $c0, $label, XlsxWriter::HEADER);
            for ($k = 1; $k < $half; $k++) {
                $x->set($g, $top, $c0 + $k, '', XlsxWriter::HEADER);
            }
            $x->merge($g, $top, $c0, $top, $c0 + $half - 1);
            $info = $sheets[$kind];
            $tot = $totals[$kind];
            $r = $top + 1;
            if (!$tot) {
                $x->set($g, $r, $c0, $kind === 'upkeep' ? 'No upkeep yet' : 'No output yet', XlsxWriter::SUBTLE);
                $r++;
            }
            foreach ($info['res'] as $j => $res) {
                $x->set($g, $r, $c0, $res, XlsxWriter::BOLD);
                $x->formula($g, $r, $c0 + 1, "'" . $info['name'] . "'!" . XlsxWriter::ref($info['row'], 3 + $j), XlsxWriter::NORMAL, $tot[$res]);
                $r++;
            }
            if ($kind === 'output') {
                if ($billets > 0) {
                    $x->set($g, $r++, $c0, 'Billets: up to ' . $billets . ' troops', XlsxWriter::NOTE);
                }
                foreach ($effects as $e) {
                    $x->set($g, $r, $c0, $e, XlsxWriter::WRAP);
                    $x->merge($g, $r, $c0, $r, $c0 + $half - 1);
                    $x->height($g, $r, 30);
                    $r++;
                }
            }
        }
        $x->set($g, $top + 2 + max(count($totals['upkeep']), count($totals['output'])) + count($effects) + 2, 1,
            'For more information and all copyright please visit labyrinthe.co.uk. This site holds no copyright claims and is a complement to the publications created by Labyrinthe', XlsxWriter::NOTE);

        $x->moveLast();
        return $x->save($title);
    }

    /** Writes one base's grid starting at $row; returns the next free row. */
    private static function grid(XlsxWriter $x, int $g, BaseCalculator $calc, string $label, int $row): int
    {
        $cols = $calc->cols;
        $size = $calc->size;
        $rows = intdiv($size + $cols - 1, $cols);
        $x->set($g, $row, 1, $label, XlsxWriter::HEADER);
        for ($k = 1; $k < $cols; $k++) {
            $x->set($g, $row, 1 + $k, '', XlsxWriter::HEADER);
        }
        $x->merge($g, $row, 1, $row, $cols);
        $row++;
        $added = $calc->added();
        $cost = $calc->expansionCost();
        $x->set($g, $row++, 1, $added > 0
            ? sprintf('Squares: %d (%d starting + %d added). Expanding by %d square%s costs %d influence point%s and %ds in total (rulebook p. 19).',
                $size, $calc->startSize, $added, $added, $added === 1 ? '' : 's', $cost['influence'], $cost['influence'] === 1 ? '' : 's', $cost['signets'])
            : sprintf('Squares: %d (the starting 4×4 base).', $size), XlsxWriter::NOTE);
        for ($c = 0; $c < $cols; $c++) {
            $x->set($g, $row, 1 + $c, 'Column ' . ($c + 1), XlsxWriter::SUBTLE);
        }
        $row++;
        $owner = array_fill(0, $rows * $cols, null);
        foreach ($calc->placed as $i => $p) {
            for ($k = 0; $k < (int)$p['b']['squares']; $k++) {
                $owner[$p['at'] + $k] = $i;
            }
        }
        for ($r = 0; $r < $rows; $r++) {
            $x->set($g, $row + $r, 0, 'Row ' . ($r + 1), XlsxWriter::SUBTLE);
            $x->height($g, $row + $r, 42);
            $c = 0;
            while ($c < $cols) {
                $idx = $r * $cols + $c;
                if ($idx >= $size) {
                    break; // the last added row may be part-filled
                }
                $o = $owner[$idx];
                if ($o === null) {
                    $x->set($g, $row + $r, 1 + $c, 'Empty', XlsxWriter::EMPTY);
                    $c++;
                    continue;
                }
                $p = $calc->placed[$o];
                $start = $c;
                while ($c < $cols && $r * $cols + $c < $size && $owner[$r * $cols + $c] === $o) {
                    $c++;
                }
                $cont = $p['at'] < $r * $cols + $start;
                $text = $calc->label($p) . ($cont ? ' (cont.)' : '') . (!$cont && $p['wear'] > 0 ? ' (Wear ' . $p['wear'] . ')' : '');
                $x->set($g, $row + $r, 1 + $start, $text, $cont ? XlsxWriter::CONT : XlsxWriter::CELL);
                for ($k = $start + 1; $k < $c; $k++) {
                    $x->set($g, $row + $r, 1 + $k, '', XlsxWriter::CELL);
                }
                if ($c - $start > 1) {
                    $x->merge($g, $row + $r, 1 + $start, $row + $r, $c);
                }
            }
        }
        return $row + $rows + 1;
    }

    private static function position(int $at, int $n, int $cols): string
    {
        $r = intdiv($at, $cols) + 1;
        $c = $at % $cols + 1;
        if ($n === 1) {
            return "Row $r, column $c";
        }
        $end = $at + $n - 1;
        $r2 = intdiv($end, $cols) + 1;
        $c2 = $end % $cols + 1;
        return $r2 === $r ? "Row $r, columns {$c}–{$c2}" : "Row $r column $c, wrapping to row $r2 column $c2";
    }
}
