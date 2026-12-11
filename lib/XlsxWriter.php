<?php
declare(strict_types=1);

if (!defined('CW_APP')) {
    http_response_code(403);
    exit;
}

/**
 * Minimal, dependency-free .xlsx writer (Office Open XML) using ZipArchive.
 * Supports text, numbers, formulas with cached values, a few fixed styles,
 * merged cells, column widths and row heights.
 */
final class XlsxWriter
{
    // Style ids (see styles())
    public const NORMAL = 0, HEADER = 1, CELL = 2, EMPTY = 3, TITLE = 4, BOLD = 5, WRAP = 6, TOTAL = 7, SUBTLE = 8, CONT = 9, NOTE = 10;

    /** @var list<array> */
    private array $sheets = [];

    /** Adds a sheet and returns its index. */
    public function addSheet(string $name): int
    {
        $name = substr((string)preg_replace('/[\[\]\*\?\/\\\\:]/', '', $name), 0, 31);
        $this->sheets[] = ['name' => $name, 'cells' => [], 'merges' => [], 'cols' => [], 'heights' => []];
        return count($this->sheets) - 1;
    }

    /** Text or number cell. Text is ALWAYS stored as text, never as a formula (prevents formula injection). */
    public function set(int $s, int $row, int $col, mixed $v, int $style = self::NORMAL): void
    {
        $this->sheets[$s]['cells'][$row][$col] = [$v, $style, null, false];
    }

    /** Formula cell built by the application only (never from user input), with a cached value. */
    public function formula(int $s, int $row, int $col, string $f, int $style = self::NORMAL, mixed $cached = null): void
    {
        $this->sheets[$s]['cells'][$row][$col] = [ltrim($f, '='), $style, $cached, true];
    }

    public function merge(int $s, int $r1, int $c1, int $r2, int $c2): void
    {
        $this->sheets[$s]['merges'][] = self::ref($r1, $c1) . ':' . self::ref($r2, $c2);
    }

    public function width(int $s, int $col, float $w): void
    {
        $this->sheets[$s]['cols'][$col] = $w;
    }

    public function height(int $s, int $row, float $h): void
    {
        $this->sheets[$s]['heights'][$row] = $h;
    }

    public static function colName(int $c): string
    {
        $n = '';
        for ($c++; $c > 0; $c = intdiv($c - 1, 26)) {
            $n = chr(65 + (($c - 1) % 26)) . $n;
        }
        return $n;
    }

    public static function ref(int $r, int $c): string
    {
        return self::colName($c) . ($r + 1);
    }

    private static function x(string $s): string
    {
        $s = (string)preg_replace('/[^\x{9}\x{A}\x{D}\x{20}-\x{D7FF}\x{E000}-\x{FFFD}\x{10000}-\x{10FFFF}]/u', '', $s);
        return htmlspecialchars($s, ENT_XML1 | ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }

    private function sheetXml(array $sh): string
    {
        $x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            . '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/>';
        if ($sh['cols']) {
            ksort($sh['cols']);
            $x .= '<cols>';
            foreach ($sh['cols'] as $c => $w) {
                $x .= sprintf('<col min="%d" max="%d" width="%.2F" customWidth="1"/>', $c + 1, $c + 1, $w);
            }
            $x .= '</cols>';
        }
        $x .= '<sheetData>';
        $rows = $sh['cells'];
        foreach (array_keys($sh['heights']) as $r) {
            $rows[$r] ??= [];
        }
        ksort($rows);
        foreach ($rows as $r => $cells) {
            ksort($cells);
            $ht = isset($sh['heights'][$r]) ? sprintf(' ht="%.2F" customHeight="1"', $sh['heights'][$r]) : '';
            $x .= '<row r="' . ($r + 1) . '"' . $ht . '>';
            foreach ($cells as $c => [$v, $st, $cached, $isFormula]) {
                $ref = self::ref($r, $c);
                if ($v === null || $v === '') {
                    $x .= '<c r="' . $ref . '" s="' . $st . '"/>';
                } elseif ($isFormula) {
                    $x .= '<c r="' . $ref . '" s="' . $st . '"><f>' . self::x((string)$v) . '</f>'
                        . ($cached !== null ? '<v>' . self::x((string)$cached) . '</v>' : '') . '</c>';
                } elseif (is_int($v) || is_float($v)) {
                    $x .= '<c r="' . $ref . '" s="' . $st . '"><v>' . $v . '</v></c>';
                } else {
                    $x .= '<c r="' . $ref . '" s="' . $st . '" t="inlineStr"><is><t xml:space="preserve">' . self::x((string)$v) . '</t></is></c>';
                }
            }
            $x .= '</row>';
        }
        $x .= '</sheetData>';
        if ($sh['merges']) {
            $x .= '<mergeCells count="' . count($sh['merges']) . '">';
            foreach ($sh['merges'] as $m) {
                $x .= '<mergeCell ref="' . $m . '"/>';
            }
            $x .= '</mergeCells>';
        }
        return $x . '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>'
            . '<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>';
    }

    private static function styles(): string
    {
        $red = 'FF7A1717';
        $slate = 'FF6D8396';
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            . '<fonts count="6">'
            . '<font><sz val="11"/><name val="Calibri"/></font>'
            . '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>'
            . '<font><b/><sz val="11"/><name val="Calibri"/></font>'
            . '<font><i/><sz val="10"/><color rgb="FF8A8A8A"/><name val="Calibri"/></font>'
            . '<font><b/><sz val="18"/><color rgb="' . $red . '"/><name val="Calibri"/></font>'
            . '<font><i/><sz val="10"/><color rgb="FF5A514C"/><name val="Calibri"/></font>'
            . '</fonts>'
            . '<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
            . '<fill><patternFill patternType="solid"><fgColor rgb="' . $red . '"/><bgColor indexed="64"/></patternFill></fill>'
            . '<fill><patternFill patternType="solid"><fgColor rgb="FFF2F5F8"/><bgColor indexed="64"/></patternFill></fill>'
            . '<fill><patternFill patternType="solid"><fgColor rgb="FFFBE6E4"/><bgColor indexed="64"/></patternFill></fill>'
            . '</fills>'
            . '<borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border>'
            . '<border><left style="thin"><color rgb="' . $slate . '"/></left><right style="thin"><color rgb="' . $slate . '"/></right><top style="thin"><color rgb="' . $slate . '"/></top><bottom style="thin"><color rgb="' . $slate . '"/></bottom><diagonal/></border>'
            . '<border><left/><right/><top style="medium"><color rgb="' . $red . '"/></top><bottom style="medium"><color rgb="' . $red . '"/></bottom><diagonal/></border>'
            . '</borders>'
            . '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            . '<cellXfs count="11">'
            . '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"><alignment vertical="top"/></xf>'
            . '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"><alignment vertical="center" wrapText="1"/></xf>'
            . '<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>'
            . '<xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>'
            . '<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
            . '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment vertical="top"/></xf>'
            . '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"><alignment vertical="top" wrapText="1"/></xf>'
            . '<xf numFmtId="0" fontId="2" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>'
            . '<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment vertical="top" wrapText="1"/></xf>'
            . '<xf numFmtId="0" fontId="5" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>'
            . '<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
            . '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    }

    /** Moves the most recently added sheet to the front (becomes the first tab). */
    public function moveLast(): void
    {
        $last = array_pop($this->sheets);
        array_unshift($this->sheets, $last);
    }

    /** Writes the workbook to a temporary file and returns its path. */
    public function save(string $title): string
    {
        if (!class_exists('ZipArchive')) {
            throw new RuntimeException('The PHP zip extension is required.');
        }
        $tmpDir = is_writable(CW_STORAGE) ? CW_STORAGE : sys_get_temp_dir();
        $tmp = tempnam($tmpDir, 'cwxls');
        if ($tmp === false) {
            throw new RuntimeException('Could not create a temporary file.');
        }
        $z = new ZipArchive();
        if ($z->open($tmp, ZipArchive::OVERWRITE) !== true) {
            throw new RuntimeException('Could not create the spreadsheet.');
        }
        $n = count($this->sheets);
        $ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
            . '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            . '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            . '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
            . '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>';
        $wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>';
        $rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
        foreach ($this->sheets as $i => $sh) {
            $k = $i + 1;
            $ct .= '<Override PartName="/xl/worksheets/sheet' . $k . '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
            $wb .= '<sheet name="' . self::x($sh['name']) . '" sheetId="' . $k . '" r:id="rId' . $k . '"/>';
            $rels .= '<Relationship Id="rId' . $k . '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' . $k . '.xml"/>';
            $z->addFromString('xl/worksheets/sheet' . $k . '.xml', $this->sheetXml($sh));
        }
        $rels .= '<Relationship Id="rId' . ($n + 1) . '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
        $wb .= '</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>';
        $z->addFromString('[Content_Types].xml', $ct . '</Types>');
        $z->addFromString('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            . '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
            . '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>');
        $z->addFromString('xl/workbook.xml', $wb);
        $z->addFromString('xl/_rels/workbook.xml.rels', $rels);
        $z->addFromString('xl/styles.xml', self::styles());
        $now = gmdate('Y-m-d\TH:i:s\Z');
        $z->addFromString('docProps/core.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
            . '<dc:title>' . self::x($title) . '</dc:title><dc:creator>City and Wilds Info</dc:creator>'
            . '<dcterms:created xsi:type="dcterms:W3CDTF">' . $now . '</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">' . $now . '</dcterms:modified></cp:coreProperties>');
        $z->addFromString('docProps/app.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>City and Wilds Info</Application></Properties>');
        $z->close();
        return $tmp;
    }
}
