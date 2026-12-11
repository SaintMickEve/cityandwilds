/*!
 * City and Wilds Info — offline document generation (desktop app).
 * A JavaScript port of the site's PHP export code (lib/FormProcessor.php,
 * lib/DocxBuilder.php, lib/BaseCalculator.php, lib/BaseExport.php and
 * lib/XlsxWriter.php) so the desktop app can build the Word and Excel files
 * itself, with no server. Validation matches the server exactly.
 * Needs JSZip (assets/vendor/jszip-3.10.1.min.js).
 */
(() => {
  'use strict';

  const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const len = (s) => [...String(s)].length;            // PHP mb_strlen
  const XML_BAD = /[^\u0009\u000A\u000D -퟿-�\u{10000}-\u{10FFFF}]/gu;
  const xmlEsc = (s) => String(s).replace(XML_BAD, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  const reQuote = (s) => s.replace(/[.*+?^${}()|[\]\\#]/g, '\\$&');
  const isInt = (v) => typeof v === 'number' && Number.isInteger(v);
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

  function fileSlug(value, max = 40) {
    let v = String(value).normalize('NFKD').replace(/\p{M}+/gu, '');
    v = v.replace(/[^\x20-\x7E]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return v.slice(0, max) || 'form';
  }

  /* ------------------------------------------------------------------ *
   * Word documents (port of DocxBuilder.php)
   * ------------------------------------------------------------------ */
  const Docx = {
    PARTS: /^word\/(document|header\d+|footer\d+)\.xml$/,
    escape(v) {
      return xmlEsc(v).replace(/\n/g, '</w:t><w:br/><w:t xml:space="preserve">');
    },
    dropMarkerRun(xml, marker) {
      return xml.replace(new RegExp(`<w:r>(?:(?!</w:r>).)*?${reQuote(marker)}.*?</w:r>`, 'gs'), '');
    },
    paraWith(marker, flags = 'gs') {
      return new RegExp(`<w:p\\b(?:(?!<w:p\\b|</w:p>).)*?${reQuote(marker)}.*?</w:p>`, flags);
    },
    blocks(xml, scalars, blocks) {
      const keys = [...new Set([...xml.matchAll(/\[\[OPT:([a-z0-9_]+)\]\]/g)].map((m) => m[1]))];
      for (const key of keys) {
        const marker = `[[OPT:${key}]]`;
        if (String(scalars[key] ?? '').trim() === '') xml = xml.replace(Docx.paraWith(marker), '');
        else xml = Docx.dropMarkerRun(xml, marker);
      }
      if (!xml.includes('[[BOX]]')) return xml;
      let linesUsed = 0;
      xml = xml.replace(Docx.paraWith('[[BOX]]', 's'), (para) => {
        const pm = para.match(/<w:pPr>.*?<\/w:pPr>/s);
        const pPr = pm ? pm[0] : '';
        const withSpacing = pPr.includes('<w:ind ') ? pPr.replace('<w:ind ', '<w:spacing w:before="80"/><w:ind ') : pPr;
        const hpPr = withSpacing.replace('<w:pPr>', '<w:pPr><w:keepNext/>');
        const kpPr = pPr.replace('<w:pPr>', '<w:pPr><w:keepNext/>');
        const small = (x) => x.split('w:val="28"/>').join('w:val="16"/>');
        let out = '';
        for (const b of blocks) {
          out += `<w:p>${hpPr}<w:r><w:rPr><w:b/><w:bCs/><w:color w:val="7A1717"/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr><w:t xml:space="preserve">${Docx.escape(b.heading)}</w:t></w:r></w:p>`;
          linesUsed++;
          const text = String(b.text);
          out += `<w:p>${pPr}<w:r><w:rPr><w:b w:val="0"/><w:bCs w:val="0"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr><w:t xml:space="preserve">${Docx.escape(text)}</w:t></w:r></w:p>`;
          for (const line of text.split('\n')) linesUsed += Math.max(1, Math.ceil(len(line) / 80));
          const lines = (b.lines || []).slice();
          while (lines.length && String(lines[lines.length - 1]) === '') lines.pop();
          if (lines.length) {
            out += `<w:p>${small(kpPr)}<w:r><w:rPr><w:b w:val="0"/><w:bCs w:val="0"/><w:i/><w:iCs/><w:color w:val="8A8A8A"/><w:sz w:val="14"/><w:szCs w:val="14"/></w:rPr><w:t xml:space="preserve">For GWM usage only</w:t></w:r></w:p>`;
            linesUsed++;
          }
          for (const line of lines) {
            out += `<w:p>${small(pPr)}<w:r><w:rPr><w:b w:val="0"/><w:bCs w:val="0"/><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr><w:t xml:space="preserve">${Docx.escape(line)}</w:t></w:r></w:p>`;
            linesUsed++;
          }
        }
        return out;
      });
      const pads = (xml.match(/\[\[BOXPAD\]\]/g) || []).length;
      const remove = Math.min(linesUsed > 30 ? pads : Math.max(0, pads - 2), Math.ceil(linesUsed * 0.9));
      for (let i = 0; i < remove; i++) xml = xml.replace(Docx.paraWith('[[BOXPAD]]', 's'), '');
      return Docx.dropMarkerRun(xml, '[[BOXPAD]]');
    },
    fill(xml, scalars, lists, blocks) {
      xml = Docx.blocks(xml, scalars, blocks || []);
      xml = xml.replace(/<w:p\b(?:(?!<w:p\b|<\/w:p>).)*?\[\[LIST:([a-z0-9_]+):(\d+)\]\].*?<\/w:p>/gs, (para, key, min) => {
        const items = lists[key] || [];
        const n = Math.max(items.length, Number(min));
        let out = '';
        for (let i = 0; i < n; i++) out += para.split(`[[LIST:${key}:${min}]]`).join(Docx.escape(items[i] ?? ''));
        return out;
      });
      return xml.replace(/\{\{([a-z0-9_]+)\}\}/g, (m, k) => Docx.escape(scalars[k] ?? ''));
    },
    async build(templateUrl, scalars, lists, blocks) {
      const r = await fetch(templateUrl);
      if (!r.ok) throw new Error('Could not open the document template.');
      const zip = await JSZip.loadAsync(await r.arrayBuffer(), { createFolders: false });
      for (const name of Object.keys(zip.files)) {
        if (!Docx.PARTS.test(name)) continue;
        const xml = await zip.file(name).async('string');
        if (xml.includes('{{') || xml.includes('[[')) zip.file(name, Docx.fill(xml, scalars, lists, blocks), { createFolders: false });
      }
      return zip.generateAsync({ type: 'blob', mimeType: DOCX_MIME, compression: 'DEFLATE' });
    },
  };

  /* ------------------------------------------------------------------ *
   * Form validation (port of FormProcessor.php)
   * ------------------------------------------------------------------ */
  class FormProcessor {
    constructor(formId, def, Clean) {
      this.formId = formId; this.def = def; this.Clean = Clean;
      this.errors = {}; this.clean = {};
    }
    process(input) {
      for (const f of this.def.fields) {
        const name = String(f.name);
        if (f.when && (this.clean[f.when[0]] ?? null) !== f.when[1]) { this.clean[name] = ''; continue; }
        const raw = input[name] ?? null;
        switch (f.type) {
          case 'text': this.clean[name] = this.text(f, raw, false); break;
          case 'textarea': this.clean[name] = this.text(f, raw, true); break;
          case 'select': case 'radio': case 'choice': this.clean[name] = this.choice(f, raw); break;
          case 'number': this.clean[name] = this.number(f, raw); break;
          case 'date': this.clean[name] = this.date(f, raw); break;
          case 'list': this.clean[name] = this.list(f, raw); break;
          default: this.clean[name] = null;
        }
      }
      if (this.formId === 'resources') this.checkBudget();
      return Object.keys(this.errors).length === 0;
    }
    fail(field, msg) { if (!(field in this.errors)) this.errors[field] = msg; }
    screen(field, value) {
      if (value === '') return true;
      const reason = this.Clean.injection(value);
      if (reason) { this.fail(field, reason); return false; }
      if (this.Clean.profane(value)) { this.fail(field, 'Please remove the offensive language.'); return false; }
      return true;
    }
    text(f, raw, multi) {
      const name = f.name;
      if (raw !== null && typeof raw !== 'string' && typeof raw !== 'number') { this.fail(name, 'Invalid value.'); return ''; }
      const v = this.Clean.normalise(raw, multi);
      const max = Number(f.max ?? 200);
      if (f.required && v === '') this.fail(name, 'This field is required.');
      else if (len(v) > max) this.fail(name, `Please keep this under ${max} characters.`);
      else if (!this.screen(name, v)) return '';
      return v;
    }
    choice(f, raw) {
      let v = typeof raw === 'string' ? this.Clean.normalise(raw, false) : '';
      if (v === '' && f.default !== undefined) v = String(f.default);
      if (v === '') { if (f.required) this.fail(f.name, 'Please choose an option.'); return ''; }
      if (!f.options.includes(v)) { this.fail(f.name, 'Please choose one of the listed options.'); return ''; }
      return v;
    }
    number(f, raw) {
      const name = f.name;
      if (raw === null || raw === '') { if (f.required) this.fail(name, 'This field is required.'); return null; }
      const s = isInt(raw) ? String(raw) : (typeof raw === 'string' ? raw.trim() : '');
      if (!/^\d{1,4}$/.test(s)) { this.fail(name, 'Please enter a whole number.'); return null; }
      const n = Number(s);
      const min = Number(f.min ?? 0), max = Number(f.max ?? 9999);
      if (n < min || n > max) { this.fail(name, `Please enter a number from ${min} to ${max}.`); return null; }
      const step = Number(f.step ?? 1);
      if (step > 1 && n % step !== 0) { this.fail(name, `Please spend points in multiples of ${step}.`); return null; }
      return n;
    }
    date(f, raw) {
      const s = typeof raw === 'string' ? raw.trim() : '';
      if (s === '') { if (f.required) this.fail(f.name, 'Please choose a date.'); return ''; }
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
      const ok = m && (() => { const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] && +m[1] >= 1; })();
      if (!ok) { this.fail(f.name, 'Please enter a valid date.'); return ''; }
      return `${m[3]}/${m[2]}/${m[1]}`;
    }
    list(f, raw) {
      const name = f.name;
      if (raw === null || raw === '') return [];
      if (!Array.isArray(raw)) { this.fail(name, 'Invalid list.'); return []; }
      const items = [];
      for (const item of raw) {
        if (typeof item !== 'string') { this.fail(name, 'Invalid list item.'); return []; }
        const v = this.Clean.normalise(item, false);
        if (v === '') continue;
        if (len(v) > Number(f.max ?? 300)) { this.fail(name, `Please keep each entry under ${Number(f.max)} characters.`); return []; }
        if (!this.screen(name, v)) return [];
        items.push(v);
      }
      if (items.length > Number(f.max_items ?? 20)) { this.fail(name, 'Too many entries.'); return []; }
      return items;
    }
    checkBudget() {
      const spent = this.spent();
      const budget = this.budget();
      if (budget === null) { if (spent > 0) this.fail('total_points', 'Enter your rolled Total Resource Points before allocating them.'); return; }
      if (spent > budget) this.fail('spend', `You have spent ${spent} points but only have ${budget}.`);
    }
    spent() {
      let t = 0;
      for (const f of this.def.fields) if ((f.group ?? '') === 'spend') t += Number(this.clean[f.name] || 0);
      return t;
    }
    budget() {
      if ((this.clean.method ?? '') === 'Rolled') {
        const t = this.clean.total_points ?? null;
        return isInt(t) && t > 0 ? t : null;
      }
      const start = String(this.clean.start ?? '');
      return this.def.budgets && start in this.def.budgets ? Number(this.def.budgets[start]) : null;
    }
    placeholders() {
      const c = this.clean;
      const s = {};
      const lists = {};
      for (const f of this.def.fields) {
        const v = c[f.name] ?? '';
        if (f.type === 'list') lists[f.name] = v;
        else s[f.name] = v === null ? '' : String(v);
      }
      switch (this.formId) {
        case 'character':
          s.archetype_sep = c.archetype_prereq !== '' ? ' – ' : ' ';
          if (c.archetype_prereq === '') s.archetype_prereq = 'Include how your character has the prerequisites';
          break;
        case 'resources': {
          for (const f of this.def.fields) {
            if ((f.group ?? '') !== 'spend') continue;
            const pts = Number(c[f.name] || 0);
            const qty = Math.floor(pts / Number(f.cost)) * Number(f.yieldQty);
            s[f.name] = pts > 0 ? `${qty}  (${pts} point${pts === 1 ? '' : 's'})` : '';
          }
          const budget = this.budget();
          s.start = c.start !== '' ? c.start : 'Regular/Boost';
          s.pointbuy = c.method === 'Point Buy' ? `– chosen: ${budget ?? 0} points (${c.start})` : '– not used (rolled)';
          s.spend_summary = `Points spent: ${this.spent()} of ${budget === null ? '?' : String(budget)}`;
          break;
        }
        case 'nonstandard': {
          const o = this.def.options;
          const stats = ['Creation Cost:', 'Output:', 'Special Output:', 'Upkeep:', 'Special Costs:', 'Toughness:', 'Repair Cost:'];
          const blocks = [{ heading: 'Application type', text: c.option }];
          if (c.option === o[0]) {
            blocks.push({ heading: 'Building 1 Name', text: c.b1_name }, { heading: 'Building 1 Description', text: c.b1_desc, lines: stats },
              { heading: 'Building 2 Name', text: c.b2_name }, { heading: 'Building 2 Description', text: c.b2_desc, lines: stats });
          } else if (c.option === o[1]) {
            let levels = [];
            for (let i = 0; i < 3; i++) levels = levels.concat(['Level (  )'], stats, ['']);
            blocks.push({ heading: 'Building(s) Name', text: c.lv_name }, { heading: 'Building(s) Description', text: c.lv_desc, lines: levels });
          } else {
            blocks.push({ heading: 'Archetype/Special Output', text: c.arch_desc });
          }
          return { scalars: s, lists, blocks };
        }
        case 'turn': {
          const m = s.date !== '' ? /^(\d{2})\/(\d{2})\/\d{2}(\d{2})$/.exec(s.date) : null;
          if (m) s.date = `\n${m[1]}/${m[2]}/${m[3]}`;
          break;
        }
        default:
      }
      return { scalars: s, lists, blocks: [] };
    }
    fileName() {
      const who = String(this.clean.character ?? '');
      return `${this.def.filename}-${fileSlug(who !== '' ? who : 'form')}.docx`;
    }
  }

  /* ------------------------------------------------------------------ *
   * Base layouts (port of BaseCalculator.php)
   * ------------------------------------------------------------------ */
  const MAX_WEAR = 999, MAX_BASES = 6, MAX_CITY = 30;
  const fmt = (items) => items.map((i) => (i.r === 'Signets' ? `${i.q}s` : `${i.q} ${i.r}`)).join(', ');
  const items = (list, choice) => list.map((it) => ({ r: String(it.r).split('{choice}').join(choice !== '' ? choice : 'chosen'), q: Number(it.q) }));

  class BaseCalculator {
    constructor(data) {
      this.data = data;
      this.byId = new Map(data.buildings.map((b) => [String(b.id), b]));
      this.cols = Number(data.cols); this.rows = Number(data.rows);
      this.startSize = this.cols * this.rows;
      this.maxSize = Number(data.maxSquares ?? this.startSize);
      this.size = this.startSize;
      this.errors = []; this.placed = [];
    }
    setSize(size) {
      if (size === null || size === undefined) return true;
      if (!isInt(size) || size < this.startSize || size > this.maxSize) {
        this.errors.push(`The base must have between ${this.startSize} and ${this.maxSize} squares.`);
        return false;
      }
      this.size = size;
      return true;
    }
    added() { return this.size - this.startSize; }
    expansionCost() { const n = this.added(); const t = (n * (n + 1)) / 2; return { influence: t, signets: 150 * t }; }
    loadCustoms(customs, Clean) {
      if (customs === null || customs === undefined || (Array.isArray(customs) && customs.length === 0)) return true;
      const lim = this.data.custom;
      if (!Array.isArray(customs) || customs.length > Number(lim.maxCustom)) { this.errors.push('The non-standard buildings could not be read.'); return false; }
      const allowed = new Set(lim.resources.flatMap((g) => g.items));
      for (const c of customs) {
        if (!isObj(c)) { this.errors.push('The non-standard buildings could not be read.'); return false; }
        const id = typeof c.id === 'string' ? c.id : '';
        if (!/^custom-[1-9]\d{0,5}$/.test(id) || this.byId.has(id)) { this.errors.push('A non-standard building has an invalid id.'); return false; }
        const name = Clean.normalise(c.name ?? '', false);
        let label = 'A non-standard building';
        const fail = (why) => { this.errors.push(`${label}: ${why}`); return false; };
        if (name === '' || len(name) > Number(lim.maxName)) return fail(`a name of 1 to ${lim.maxName} characters is required.`);
        const texts = { name };
        for (const k of ['special', 'specialCost']) {
          const t = Clean.normalise(c[k] ?? '', false);
          if (len(t) > Number(lim.maxText)) return fail(`special output and special costs must be ${lim.maxText} characters or fewer.`);
          texts[k] = t;
        }
        for (const t of Object.values(texts)) {
          if (t === '') continue;
          const why = Clean.injection(t);
          if (why) return fail(why);
          if (Clean.profane(t)) return fail('please remove the offensive language.');
        }
        label = name;
        const int = (v, min, max) => (isInt(v) && v >= min && v <= max ? v : null);
        const size = int(c.size ?? null, 1, Number(lim.maxSize));
        const tough = int(c.toughness ?? null, 1, Number(lim.maxToughness));
        const billets = (c.billets ?? null) === null ? 0 : int(c.billets, 0, Number(lim.maxBillets));
        if (size === null) return fail(`size must be 1 to ${lim.maxSize} squares.`);
        if (tough === null) return fail(`toughness must be a whole number from 1 to ${lim.maxToughness}.`);
        if (billets === null) return fail(`billets must be a whole number from 0 to ${lim.maxBillets}.`);
        const lists = {};
        for (const k of ['output', 'upkeep', 'repair']) {
          const raw = c[k] ?? {};
          if (!isObj(raw) && !(Array.isArray(raw) && raw.length === 0)) return fail(`the ${k} list could not be read.`);
          const list = [];
          for (const [r, q] of Object.entries(Array.isArray(raw) ? {} : raw)) {
            if (!allowed.has(r) || int(q, 0, Number(lim.maxQty)) === null) return fail(`the ${k} list contains an unknown resource or amount.`);
            if (q > 0) list.push({ r: String(r), q });
          }
          lists[k] = list;
        }
        if (!lists.repair.length) return fail('choose at least one resource for the repair cost.');
        this.byId.set(id, {
          id, name, label: name, level: 'NS', squares: size, upkeep: lists.upkeep, output: lists.output, effects: [],
          special: texts.special, specialCost: texts.specialCost, billets, toughness: String(tough), creation: '',
          repair: fmt(lists.repair), notes: 'Non-standard CW building', wiki: '', choice: null, page: 0,
        });
      }
      return true;
    }
    load(placements) {
      if (!Array.isArray(placements)) { this.errors.push('The base layout could not be read.'); return false; }
      const size = this.size;
      if (placements.length > size) { this.errors.push('Too many buildings for the grid.'); return false; }
      const used = new Array(size).fill(false);
      for (const p of placements) {
        if (!isObj(p)) { this.errors.push('The base layout could not be read.'); return false; }
        const id = typeof p.id === 'string' ? p.id : '';
        const at = p.at ?? null;
        if (!this.byId.has(id) || !isInt(at) || at < 0 || at >= size) { this.errors.push('The layout contains an unknown building or position.'); return false; }
        const b = this.byId.get(id);
        let choice = '';
        if (b.choice) {
          choice = typeof p.choice === 'string' ? p.choice : '';
          if (!this.data.choices[b.choice].options.includes(choice)) { this.errors.push(`Please choose an option for ${b.label}.`); return false; }
        }
        const wear = p.wear ?? 0;
        if (!isInt(wear) || wear < 0 || wear > MAX_WEAR) { this.errors.push(`Wear for ${b.label} must be a whole number from 0 to ${MAX_WEAR}.`); return false; }
        const n = Number(b.squares);
        if (at + n > size) { this.errors.push(`${b.label} does not fit at the end of the grid.`); return false; }
        for (let i = at; i < at + n; i++) {
          if (used[i]) { this.errors.push('Two buildings overlap on the grid.'); return false; }
          used[i] = true;
        }
        this.placed.push({ b, at, choice, wear });
      }
      this.placed.sort((x, y) => x.at - y.at);
      return true;
    }
    totals(kind) {
      const t = new Map();
      for (const p of this.placed) for (const it of items(p.b[kind], p.choice)) t.set(it.r, (t.get(it.r) || 0) + it.q);
      return this.order(t);
    }
    order(t) {
      const rank = new Map(this.data.order.map((r, i) => [r, i]));
      const cmp = (a, b) => ((rank.get(a) ?? 999) - (rank.get(b) ?? 999)) || (a < b ? -1 : a > b ? 1 : 0);
      return new Map([...t.entries()].sort((a, b) => cmp(a[0], b[0])));
    }
    billets() { return this.placed.reduce((a, p) => a + Number(p.b.billets || 0), 0); }
    label(p) { const l = String(p.b.label); return p.choice !== '' ? `${l} – ${p.choice}` : l; }
  }

  /* ------------------------------------------------------------------ *
   * Excel workbook (port of XlsxWriter.php)
   * ------------------------------------------------------------------ */
  const ST = { NORMAL: 0, HEADER: 1, CELL: 2, EMPTY: 3, TITLE: 4, BOLD: 5, WRAP: 6, TOTAL: 7, SUBTLE: 8, CONT: 9, NOTE: 10 };
  class XlsxWriter {
    constructor() { this.sheets = []; }
    addSheet(name) {
      this.sheets.push({ name: String(name).replace(/[[\]*?/\\:]/g, '').slice(0, 31), cells: new Map(), merges: [], cols: new Map(), heights: new Map() });
      return this.sheets.length - 1;
    }
    row(s, r) { const sh = this.sheets[s]; if (!sh.cells.has(r)) sh.cells.set(r, new Map()); return sh.cells.get(r); }
    set(s, row, col, v, style = ST.NORMAL) { this.row(s, row).set(col, [v, style, null, false]); }
    formula(s, row, col, f, style = ST.NORMAL, cached = null) { this.row(s, row).set(col, [f.replace(/^=+/, ''), style, cached, true]); }
    merge(s, r1, c1, r2, c2) { this.sheets[s].merges.push(`${XlsxWriter.ref(r1, c1)}:${XlsxWriter.ref(r2, c2)}`); }
    width(s, col, w) { this.sheets[s].cols.set(col, w); }
    height(s, row, h) { this.sheets[s].heights.set(row, h); }
    static colName(c) { let n = ''; for (c++; c > 0; c = Math.floor((c - 1) / 26)) n = String.fromCharCode(65 + ((c - 1) % 26)) + n; return n; }
    static ref(r, c) { return XlsxWriter.colName(c) + (r + 1); }
    sheetXml(sh) {
      let x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        + '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/>';
      if (sh.cols.size) {
        x += '<cols>';
        for (const [c, w] of [...sh.cols.entries()].sort((a, b) => a[0] - b[0])) x += `<col min="${c + 1}" max="${c + 1}" width="${w.toFixed(2)}" customWidth="1"/>`;
        x += '</cols>';
      }
      x += '<sheetData>';
      const rows = new Map(sh.cells);
      for (const r of sh.heights.keys()) if (!rows.has(r)) rows.set(r, new Map());
      for (const [r, cells] of [...rows.entries()].sort((a, b) => a[0] - b[0])) {
        const ht = sh.heights.has(r) ? ` ht="${sh.heights.get(r).toFixed(2)}" customHeight="1"` : '';
        x += `<row r="${r + 1}"${ht}>`;
        for (const [c, [v, st, cached, isF]] of [...cells.entries()].sort((a, b) => a[0] - b[0])) {
          const ref = XlsxWriter.ref(r, c);
          if (v === null || v === undefined || v === '') x += `<c r="${ref}" s="${st}"/>`;
          else if (isF) x += `<c r="${ref}" s="${st}"><f>${xmlEsc(v)}</f>${cached !== null && cached !== undefined ? `<v>${xmlEsc(String(cached))}</v>` : ''}</c>`;
          else if (typeof v === 'number') x += `<c r="${ref}" s="${st}"><v>${v}</v></c>`;
          else x += `<c r="${ref}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
        }
        x += '</row>';
      }
      x += '</sheetData>';
      if (sh.merges.length) x += `<mergeCells count="${sh.merges.length}">${sh.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`;
      return `${x}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`;
    }
    static styles() {
      const red = 'FF7A1717', slate = 'FF6D8396';
      return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        + '<fonts count="6">'
        + '<font><sz val="11"/><name val="Calibri"/></font>'
        + '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>'
        + '<font><b/><sz val="11"/><name val="Calibri"/></font>'
        + '<font><i/><sz val="10"/><color rgb="FF8A8A8A"/><name val="Calibri"/></font>'
        + `<font><b/><sz val="18"/><color rgb="${red}"/><name val="Calibri"/></font>`
        + '<font><i/><sz val="10"/><color rgb="FF5A514C"/><name val="Calibri"/></font>'
        + '</fonts>'
        + '<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
        + `<fill><patternFill patternType="solid"><fgColor rgb="${red}"/><bgColor indexed="64"/></patternFill></fill>`
        + '<fill><patternFill patternType="solid"><fgColor rgb="FFF2F5F8"/><bgColor indexed="64"/></patternFill></fill>'
        + '<fill><patternFill patternType="solid"><fgColor rgb="FFFBE6E4"/><bgColor indexed="64"/></patternFill></fill>'
        + '</fills>'
        + '<borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border>'
        + `<border><left style="thin"><color rgb="${slate}"/></left><right style="thin"><color rgb="${slate}"/></right><top style="thin"><color rgb="${slate}"/></top><bottom style="thin"><color rgb="${slate}"/></bottom><diagonal/></border>`
        + `<border><left/><right/><top style="medium"><color rgb="${red}"/></top><bottom style="medium"><color rgb="${red}"/></bottom><diagonal/></border>`
        + '</borders>'
        + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        + '<cellXfs count="11">'
        + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"><alignment vertical="top"/></xf>'
        + '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"><alignment vertical="center" wrapText="1"/></xf>'
        + '<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>'
        + '<xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>'
        + '<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
        + '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment vertical="top"/></xf>'
        + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"><alignment vertical="top" wrapText="1"/></xf>'
        + '<xf numFmtId="0" fontId="2" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>'
        + '<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment vertical="top" wrapText="1"/></xf>'
        + '<xf numFmtId="0" fontId="5" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>'
        + '<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
        + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    }
    moveLast() { this.sheets.unshift(this.sheets.pop()); }
    async save(title) {
      const z = new JSZip();
      const put = (name, data) => z.file(name, data, { createFolders: false });
      const n = this.sheets.length;
      let ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
        + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
        + '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>';
      let wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>';
      let rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
      this.sheets.forEach((sh, i) => {
        const k = i + 1;
        ct += `<Override PartName="/xl/worksheets/sheet${k}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`;
        wb += `<sheet name="${xmlEsc(sh.name)}" sheetId="${k}" r:id="rId${k}"/>`;
        rels += `<Relationship Id="rId${k}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${k}.xml"/>`;
        put(`xl/worksheets/sheet${k}.xml`, this.sheetXml(sh));
      });
      rels += `<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
      wb += '</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>';
      put('[Content_Types].xml', `${ct}</Types>`);
      put('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
        + '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>');
      put('xl/workbook.xml', wb);
      put('xl/_rels/workbook.xml.rels', rels);
      put('xl/styles.xml', XlsxWriter.styles());
      const now = `${new Date().toISOString().slice(0, 19)}Z`;
      put('docProps/core.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
        + `<dc:title>${xmlEsc(title)}</dc:title><dc:creator>City and Wilds Info</dc:creator>`
        + `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`);
      put('docProps/app.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>City and Wilds Info</Application></Properties>');
      return z.generateAsync({ type: 'blob', mimeType: XLSX_MIME, compression: 'DEFLATE' });
    }
  }

  /* ------------------------------------------------------------------ *
   * Base export workbook (port of BaseExport.php)
   * ------------------------------------------------------------------ */
  function position(at, n, cols) {
    const r = Math.floor(at / cols) + 1, c = (at % cols) + 1;
    if (n === 1) return `Row ${r}, column ${c}`;
    const end = at + n - 1;
    const r2 = Math.floor(end / cols) + 1, c2 = (end % cols) + 1;
    return r2 === r ? `Row ${r}, columns ${c}–${c2}` : `Row ${r} column ${c}, wrapping to row ${r2} column ${c2}`;
  }
  function grid(x, g, calc, label, row) {
    const cols = calc.cols, size = calc.size;
    const rows = Math.floor((size + cols - 1) / cols);
    x.set(g, row, 1, label, ST.HEADER);
    for (let k = 1; k < cols; k++) x.set(g, row, 1 + k, '', ST.HEADER);
    x.merge(g, row, 1, row, cols);
    row++;
    const added = calc.added();
    const cost = calc.expansionCost();
    x.set(g, row++, 1, added > 0
      ? `Squares: ${size} (${calc.startSize} starting + ${added} added). Expanding by ${added} square${added === 1 ? '' : 's'} costs ${cost.influence} influence point${cost.influence === 1 ? '' : 's'} and ${cost.signets}s in total (rulebook p. 19).`
      : `Squares: ${size} (the starting 4×4 base).`, ST.NOTE);
    for (let c = 0; c < cols; c++) x.set(g, row, 1 + c, `Column ${c + 1}`, ST.SUBTLE);
    row++;
    const owner = new Array(rows * cols).fill(null);
    calc.placed.forEach((p, i) => { for (let k = 0; k < Number(p.b.squares); k++) owner[p.at + k] = i; });
    for (let r = 0; r < rows; r++) {
      x.set(g, row + r, 0, `Row ${r + 1}`, ST.SUBTLE);
      x.height(g, row + r, 42);
      let c = 0;
      while (c < cols) {
        const idx = r * cols + c;
        if (idx >= size) break;
        const o = owner[idx];
        if (o === null) { x.set(g, row + r, 1 + c, 'Empty', ST.EMPTY); c++; continue; }
        const p = calc.placed[o];
        const start = c;
        while (c < cols && r * cols + c < size && owner[r * cols + c] === o) c++;
        const cont = p.at < r * cols + start;
        const text = calc.label(p) + (cont ? ' (cont.)' : '') + (!cont && p.wear > 0 ? ` (Wear ${p.wear})` : '');
        x.set(g, row + r, 1 + start, text, cont ? ST.CONT : ST.CELL);
        for (let k = start + 1; k < c; k++) x.set(g, row + r, 1 + k, '', ST.CELL);
        if (c - start > 1) x.merge(g, row + r, 1 + start, row + r, c);
      }
    }
    return row + rows + 1;
  }
  async function buildBaseWorkbook(calcs, names) {
    const x = new XlsxWriter();
    const first = calcs[0];
    const cols = first.cols;
    const title = 'Cities and Wilds Base';
    const multi = calcs.length > 1;
    const baseLabel = (i) => `Base ${i + 1}${(names[i] ?? '') !== '' ? ` – ${names[i]}` : ''}`;
    const all = [];
    calcs.forEach((calc, bi) => calc.placed.forEach((p) => all.push({ bi, p, calc })));
    const totals = {};
    for (const kind of ['upkeep', 'output']) {
      const t = new Map();
      for (const calc of calcs) for (const [r, q] of calc.totals(kind)) t.set(r, (t.get(r) || 0) + q);
      totals[kind] = first.order(t);
    }
    const billets = calcs.reduce((a, c) => a + c.billets(), 0);
    const effects = [];
    for (const a of all) for (const e of a.p.b.effects) effects.push(`${multi ? `Base ${a.bi + 1}, ` : ''}${a.p.b.label}: ${e}`);

    const sheets = {};
    for (const [kind, name] of [['upkeep', 'Upkeep'], ['output', 'Output']]) {
      const s = x.addSheet(name);
      const res = [...totals[kind].keys()];
      x.set(s, 0, 0, `${name} per Main Turn`, ST.TITLE);
      x.set(s, 1, 0, 'Calculated from the Cities and Wilds v2 rulebook building stats, for all of your bases together. Edit any number and the totals update.', ST.NOTE);
      const hdr = 3;
      x.set(s, hdr, 0, 'Order', ST.HEADER);
      x.set(s, hdr, 1, 'Base', ST.HEADER);
      x.set(s, hdr, 2, 'Building', ST.HEADER);
      res.forEach((r, i) => { x.set(s, hdr, 3 + i, r, ST.HEADER); x.width(s, 3 + i, Math.max(10, Math.min(22, len(r) + 3))); });
      if (kind === 'output') { x.set(s, hdr, 3 + res.length, 'Other effects', ST.HEADER); x.width(s, 3 + res.length, 60); }
      x.width(s, 0, 8); x.width(s, 1, 24); x.width(s, 2, 34);
      let r = hdr + 1;
      all.forEach((a, i) => {
        const p = a.p;
        x.set(s, r, 0, i + 1);
        x.set(s, r, 1, baseLabel(a.bi));
        x.set(s, r, 2, a.calc.label(p));
        const have = new Map();
        for (const it of items(p.b[kind], p.choice)) have.set(it.r, (have.get(it.r) || 0) + it.q);
        res.forEach((name2, j) => { if (have.has(name2)) x.set(s, r, 3 + j, have.get(name2)); });
        if (kind === 'output' && p.b.effects.length) x.set(s, r, 3 + res.length, p.b.effects.join('; '), ST.WRAP);
        r++;
      });
      const totalRow = r;
      x.set(s, totalRow, 0, '', ST.TOTAL);
      x.set(s, totalRow, 1, '', ST.TOTAL);
      x.set(s, totalRow, 2, 'TOTAL', ST.TOTAL);
      res.forEach((name2, j) => {
        const col = XlsxWriter.colName(3 + j);
        x.formula(s, totalRow, 3 + j, `SUM(${col}${hdr + 2}:${col}${r})`, ST.TOTAL, totals[kind].get(name2));
      });
      sheets[kind] = { res, row: totalRow, name };
    }

    const b = x.addSheet('Buildings');
    x.set(b, 0, 0, 'Buildings in upkeep order', ST.TITLE);
    x.set(b, 1, 0, 'Upkeep is paid base by base, left to right across each grid, top row first.', ST.NOTE);
    const heads = ['Order', 'Base', 'Building', 'Level', 'Squares', 'Grid position', 'Upkeep', 'Output', 'Special output', 'Special costs', 'Billets', 'Toughness', 'Wear', 'Creation cost', 'Repair cost', 'Rulebook page'];
    const widths = [8, 24, 32, 10, 9, 26, 34, 34, 34, 30, 9, 11, 8, 30, 18, 13];
    heads.forEach((hd, i) => { x.set(b, 3, i, hd, ST.HEADER); x.width(b, i, widths[i]); });
    all.forEach((a, i) => {
      const r = 4 + i;
      const p = a.p, bd = p.b;
      let out = fmt(items(bd.output, p.choice));
      if (bd.effects.length) out = (out + (out !== '' ? '; ' : '') + bd.effects.join('; ')).trim();
      const lv = String(bd.level);
      const vals = [i + 1, baseLabel(a.bi), a.calc.label(p),
        lv === 'R' ? 'Restricted (2)' : lv === 'NS' ? 'Non-standard' : `Level ${bd.level}`,
        Number(bd.squares), position(p.at, Number(bd.squares), cols),
        fmt(items(bd.upkeep, p.choice)), out, String(bd.special ?? ''), String(bd.specialCost ?? ''),
        Number(bd.billets || 0) || '', String(bd.toughness ?? ''), Number(p.wear), String(bd.creation ?? ''), String(bd.repair ?? ''),
        Number(bd.page || 0) || 'Not in rulebook'];
      vals.forEach((v, c) => x.set(b, r, c, v, ST.WRAP));
    });

    const g = x.addSheet('Base Grid');
    const d = new Date();
    const dd = `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
    x.set(g, 0, 0, title, ST.TITLE);
    x.set(g, 1, 0, `Exported from City and Wilds Info – Base Calculator on ${dd}. This information is not captured by the site.`, ST.NOTE);
    x.width(g, 0, 7);
    for (let c = 0; c < cols; c++) x.width(g, 1 + c, 24);
    let row = 3;
    calcs.forEach((calc, bi) => { row = grid(x, g, calc, baseLabel(bi), row) + 1; });
    const top = row;
    const half = Math.floor(cols / 2);
    for (const [kind, label, c0] of [['upkeep', multi ? 'Total Upkeep Costs (all bases)' : 'Total Upkeep Costs', 1], ['output', multi ? 'Total Output (all bases)' : 'Total Output', 1 + half]]) {
      x.set(g, top, c0, label, ST.HEADER);
      for (let k = 1; k < half; k++) x.set(g, top, c0 + k, '', ST.HEADER);
      x.merge(g, top, c0, top, c0 + half - 1);
      const info = sheets[kind];
      const tot = totals[kind];
      let r = top + 1;
      if (!tot.size) { x.set(g, r, c0, kind === 'upkeep' ? 'No upkeep yet' : 'No output yet', ST.SUBTLE); r++; }
      info.res.forEach((res, j) => {
        x.set(g, r, c0, res, ST.BOLD);
        x.formula(g, r, c0 + 1, `'${info.name}'!${XlsxWriter.ref(info.row, 3 + j)}`, ST.NORMAL, tot.get(res));
        r++;
      });
      if (kind === 'output') {
        if (billets > 0) x.set(g, r++, c0, `Billets: up to ${billets} troops`, ST.NOTE);
        for (const e of effects) {
          x.set(g, r, c0, e, ST.WRAP);
          x.merge(g, r, c0, r, c0 + half - 1);
          x.height(g, r, 30);
          r++;
        }
      }
    }
    x.set(g, top + 2 + Math.max(totals.upkeep.size, totals.output.size) + effects.length + 2, 1,
      'For more information and all copyright please visit labyrinthe.co.uk. This site holds no copyright claims and is a complement to the publications created by Labyrinthe', ST.NOTE);
    x.moveLast();
    return x.save(title);
  }

  /* ------------------------------------------------------------------ *
   * Public API: the same requests the site sends to api.php
   * ------------------------------------------------------------------ */
  window.CWOffline = function CWOffline(deps) {
    const { Clean, S } = deps;
    return {
      /** Form → Word. Returns {ok:true, blob, name} or {ok:false, message, errors}. */
      async form(formId, input) {
        const def = S.forms && S.forms[formId];
        if (!def) return { ok: false, message: 'Unknown form.' };
        if (!isObj(input)) return { ok: false, message: 'The submission could not be read.' };
        const fp = new FormProcessor(formId, def, Clean);
        if (!fp.process(input)) return { ok: false, message: 'Please correct the highlighted fields.', errors: fp.errors };
        const ph = fp.placeholders();
        try {
          const blob = await Docx.build(`templates/${String(def.template).split('/').pop()}`, ph.scalars, ph.lists, ph.blocks);
          return { ok: true, blob, name: fp.fileName() };
        } catch (e) {
          return { ok: false, message: 'Sorry, the document could not be created.' };
        }
      },
      /** Base layout(s) → Excel. Returns {ok:true, blob, name} or {ok:false, message}. */
      async base(input) {
        const bases = input.bases ?? [{ name: '', size: input.size ?? null, placements: input.placements ?? null }];
        if (!Array.isArray(bases) || !bases.length || bases.length > MAX_BASES) return { ok: false, message: `You can export between 1 and ${MAX_BASES} bases.` };
        const calcs = [], names = [];
        for (let i = 0; i < bases.length; i++) {
          const bs = bases[i];
          const label = `Base ${i + 1}`;
          if (!isObj(bs)) return { ok: false, message: `${label} could not be read.` };
          const city = Clean.normalise(bs.name ?? '', false);
          if (len(city) > MAX_CITY || (city !== '' && (Clean.injection(city) || Clean.profane(city)))) {
            return { ok: false, message: `${label}: please check the city name (up to ${MAX_CITY} characters, no code or offensive language).` };
          }
          const calc = new BaseCalculator(S.base);
          if (!calc.setSize(bs.size ?? null) || !calc.loadCustoms(input.customs ?? null, Clean) || !calc.load(bs.placements ?? null)) {
            return { ok: false, message: `${label}: ${calc.errors[0] ?? 'the layout could not be read.'}` };
          }
          calcs.push(calc); names.push(city);
        }
        try {
          return { ok: true, blob: await buildBaseWorkbook(calcs, names), name: 'Cities-and-Wilds-Base.xlsx' };
        } catch (e) {
          return { ok: false, message: 'Sorry, the spreadsheet could not be created.' };
        }
      },
    };
  };
})();
