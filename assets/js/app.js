/*!
 * City and Wilds Info — single page app
 * A fan site based on the Labyrinthe City and Wilds Game.
 * All content is loaded from /data/*.json. No database.
 */
(() => {
  'use strict';

  const ASSET_V = (document.currentScript && document.currentScript.dataset.v) || '1.2.0';
  const ICONS = `assets/img/icons.svg?v=${encodeURIComponent(ASSET_V)}`;
  const SVGNS = 'http://www.w3.org/2000/svg';
  const EMAIL = 'gwm@labyrinthe.co.uk';
  const SITE = 'City and Wilds Info';
  const main = document.getElementById('main');
  const csrfMeta = document.querySelector('meta[name="csrf-token"]');
  const CSRF = csrfMeta ? csrfMeta.getAttribute('content') : '';

  const S = { wiki: null, sheet: null, forms: null, prof: null, byId: new Map(), cats: new Map(), byCat: new Map(), text: new Map(), view: '' };

  /* ------------------------------------------------------------------ *
   * DOM helpers — every piece of user or content text goes in via
   * textContent; only rulebook HTML from wiki.json goes through DOMPurify.
   * ------------------------------------------------------------------ */
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'html') el.append(safeFragment(v));
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : String(v));
      }
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }
  function icon(name, cls) {
    const s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('focusable', 'false');
    if (cls) s.setAttribute('class', cls);
    const u = document.createElementNS(SVGNS, 'use');
    u.setAttribute('href', `${ICONS}#i-${name}`);
    s.append(u);
    return s;
  }
  const medal = (name, size) => h('span', { class: 'medal' + (size ? ' ' + size : '') }, icon(name));

  const PURIFY_CFG = {
    ALLOWED_TAGS: ['p', 'ul', 'ol', 'li', 'strong', 'em', 'b', 'i', 'a', 'h3', 'h4', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
      'dl', 'dt', 'dd', 'div', 'span', 'small', 'br', 'input', 'button', 'mark'],
    ALLOWED_ATTR: ['href', 'class', 'id', 'type', 'placeholder', 'aria-label', 'maxlength', 'role', 'title'],
    ALLOW_DATA_ATTR: true,
    ALLOWED_URI_REGEXP: /^(?:#\/|https:\/\/|mailto:)/i,
  };
  function safeFragment(html) {
    const tpl = document.createElement('template');
    if (window.DOMPurify && typeof window.DOMPurify.sanitize === 'function') {
      tpl.innerHTML = window.DOMPurify.sanitize(String(html), PURIFY_CFG);
    } else {
      // Fallback: never inject raw HTML — show text only.
      const d = document.createElement('div');
      d.textContent = String(html).replace(/<[^>]+>/g, ' ');
      return d;
    }
    tpl.content.querySelectorAll('a[href^="https://"]').forEach((a) => { a.target = '_blank'; a.rel = 'noopener'; });
    return tpl.content;
  }
  function toast(msg, bad) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.className = 'toast' + (bad ? ' bad' : '');
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.hidden = true; }, 4200);
  }
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const store = {
    get(k) { try { return JSON.parse(window.localStorage.getItem(k) || 'null'); } catch (e) { return null; } },
    set(k, v) { try { window.localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } },
    del(k) { try { window.localStorage.removeItem(k); } catch (e) { /* ignore */ } },
  };

  /* ------------------------------------------------------------------ *
   * Input sanitising (mirrors lib/Sanitiser.php + lib/ProfanityFilter.php).
   * The server repeats every check — this is for instant feedback.
   * ------------------------------------------------------------------ */
  const INJECTION = [
    [/<\s*\/?\s*[a-z!?][^>]*>/i, 'HTML or script tags are not allowed.'],
    [/(java|vb)script\s*:/i, 'Script links are not allowed.'],
    [/data\s*:\s*[a-z]+\/[a-z0-9.+-]+\s*[;,]/i, 'Embedded data links are not allowed.'],
    [/\bon[a-z]{3,}\s*=/i, 'Script event handlers are not allowed.'],
    [/<\?|\?>|<%|%>|\{\{|\}\}|\$\{|\{%|%\}|\[\[|\]\]/, 'Template or code markers are not allowed.'],
    [/\bunion\s+(all\s+)?select\b/i, 'Database commands are not allowed.'],
    [/\b(drop|truncate)\s+(table|database)\b/i, 'Database commands are not allowed.'],
    [/\binsert\s+into\s+[\w`"[\]]+\s*(\(|values\b)/i, 'Database commands are not allowed.'],
    [/\bdelete\s+from\s+[\w`"[\]]+\s*(where\b|;|$)/im, 'Database commands are not allowed.'],
    [/\bupdate\s+[\w`"[\]]+\s+set\s+[\w`"[\]]+\s*=/i, 'Database commands are not allowed.'],
    [/;\s*(drop|delete|update|insert|alter|exec)\b/i, 'Database commands are not allowed.'],
    [/\b(xp_cmdshell|information_schema|sleep\s*\(\s*\d|benchmark\s*\()/i, 'Database commands are not allowed.'],
    [/['"]\s*(or|and)\s+['"]?\w+['"]?\s*=\s*['"]?\w+/i, 'That looks like a database injection attempt.'],
    [/&#x?[0-9a-f]+;?|%3c|%3e|%00|\\x[0-9a-f]{2}|\\u[0-9a-f]{4}/i, 'Encoded characters are not allowed.'],
    [/`[^`]*`|\$\([^)]*\)/, 'Shell command syntax is not allowed.'],
    [/^\s*[=+\-@]\s*[a-z]+[a-z0-9.]*\s*\(/im, 'Spreadsheet formulas are not allowed.'],
  ];
  const Clean = {
    normalise(v, multi) {
      let s = typeof v === 'string' ? v : (typeof v === 'number' ? String(v) : '');
      try { s = s.normalize('NFKC'); } catch (e) { /* old browser */ }
      s = s.replace(/\r\n?/g, '\n')
        .replace(/[​-‏‪-‮⁠-⁤﻿]/g, '')
        // eslint-disable-next-line no-control-regex
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
      if (multi) s = s.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n');
      else s = s.replace(/\s+/g, ' ');
      return s.trim();
    },
    injection(s) {
      for (const [re, why] of INJECTION) if (re.test(s)) return why;
      return null;
    },
    LEET: { 0: 'o', 1: 'i', '!': 'i', '|': 'i', 3: 'e', 4: 'a', '@': 'a', 5: 's', $: 's', 7: 't', '+': 't', 8: 'b', 9: 'g', '€': 'e', '£': 'l' },
    squash: (s) => s.replace(/(.)\1+/gu, '$1'),
    tokens(text) {
      let t = text.toLowerCase();
      try { t = t.normalize('NFKD').replace(/\p{Mn}+/gu, ''); } catch (e) { /* ignore */ }
      t = t.replace(/[\p{L}0-9!|@$+€£]+/gu, (w) => (/^[0-9]+$/.test(w) ? w : w.replace(/[0-9!|@$+€£]/g, (c) => Clean.LEET[c] || c)));
      const toks = t.split(/[^\p{L}]+/u).filter(Boolean);
      const out = toks.slice();
      let run = '';
      for (const k of toks) {
        if ([...k].length === 1) run += k;
        else { if (run.length > 2) out.push(run); run = ''; }
      }
      if (run.length > 2) out.push(run);
      return out;
    },
    profane(text) {
      const P = S.prof;
      if (!P || !text) return false;
      if (!P._ready) {
        P._sub = P.substring.map(Clean.squash);
        P._words = new Set(P.words);
        P._allow = new Set(P.allow);
        P._ready = true;
      }
      for (const tok of Clean.tokens(text)) {
        if (P._allow.has(tok)) continue;
        const reduced = tok.replace(/(.)\1{2,}/gu, '$1$1');
        const sq = Clean.squash(tok);
        if (P._words.has(tok) || P._words.has(reduced) || (sq.length > 3 && P._words.has(sq))) return true;
        if (P._allow.has(sq)) continue;
        if (P._sub.some((b) => b && sq.includes(b))) return true;
      }
      return false;
    },
    /** Search box / filter text: short, plain, no markup. */
    query(v, max = 60) {
      return Clean.normalise(String(v || ''), false).replace(/[<>{}[\]`$\\]/g, '').slice(0, max);
    },
  };

  /* ------------------------------------------------------------------ *
   * Desktop app (Tauri): documents are built locally by offline.js, files
   * are saved through a Save dialog and outside links open in the browser.
   * ------------------------------------------------------------------ */
  const TAURI = window.__TAURI__ || null;
  const DESKTOP = !!TAURI || document.documentElement.dataset.desktop === '1';
  let OFFLINE = null;
  const offline = () => (OFFLINE || (OFFLINE = window.CWOffline({ Clean, S })));

  /** Saves a file: a Save dialog in the desktop app, a normal download on the web. Resolves false if cancelled. */
  async function saveBlob(blob, name) {
    if (TAURI && TAURI.dialog && TAURI.fs) {
      const ext = (name.split('.').pop() || '').toLowerCase();
      const kind = { docx: 'Word document', xlsx: 'Excel workbook', json: 'Base data' }[ext] || 'File';
      const path = await TAURI.dialog.save({ defaultPath: name, filters: [{ name: kind, extensions: [ext] }] });
      if (!path) return false;
      await TAURI.fs.writeFile(path, new Uint8Array(await blob.arrayBuffer()));
      return true;
    }
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  }
  const SAVED = DESKTOP ? 'saved' : 'downloaded';

  /**
   * Asks for a Word (form) or Excel (base) file: from api.php on the web, built locally in the desktop app.
   * Resolves {ok:true, blob, name} or {ok:false, message, errors}.
   */
  async function requestFile(path, payload, mime, fallbackName) {
    if (DESKTOP) {
      const q = new URLSearchParams(path.split('?')[1] || '');
      const data = JSON.parse(JSON.stringify(payload));
      return q.get('export') === 'base' ? offline().base(data) : offline().form(q.get('form') || '', data);
    }
    const r = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': CSRF, Accept: `${mime}, application/json` },
      body: JSON.stringify(payload),
    });
    const ct = r.headers.get('Content-Type') || '';
    if (r.ok && ct.includes(mime.split('/')[1].split('.').pop())) {
      const m = /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') || '');
      return { ok: true, blob: await r.blob(), name: m ? m[1].replace(/[^A-Za-z0-9._-]/g, '') : fallbackName };
    }
    let j = {};
    try { j = await r.json(); } catch (x) { /* not JSON */ }
    return { ok: false, message: j.message, errors: j.errors };
  }

  if (DESKTOP) {
    document.addEventListener('click', async (e) => {
      const a = e.target.closest && e.target.closest('a[href]');
      if (!a || e.defaultPrevented) return;
      const href = a.getAttribute('href') || '';
      // Outside links and email addresses open in the user's own browser or mail app.
      if (/^(https?:|mailto:)/i.test(href)) {
        e.preventDefault();
        try { if (TAURI && TAURI.opener) await TAURI.opener.openUrl(href); } catch (err) { toast('Could not open that link.', true); }
        return;
      }
      // Blank forms bundled with the app: save a copy through the Save dialog.
      if (a.hasAttribute('download') && !href.startsWith('blob:')) {
        e.preventDefault();
        try {
          const r = await fetch(href);
          if (!r.ok) throw new Error('missing');
          const name = a.getAttribute('download') || href.split('/').pop();
          if (await saveBlob(await r.blob(), name)) toast(`${name} saved.`);
        } catch (err) { toast('Sorry, that file could not be saved.', true); }
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * Data loading
   * ------------------------------------------------------------------ */
  async function getJSON(name) {
    const r = await fetch(`data/${name}.json`, { credentials: 'same-origin', cache: 'no-cache' });
    if (!r.ok) throw new Error(`Could not load ${name}`);
    return r.json();
  }
  async function load() {
    const [wiki, sheet, forms, prof, base, wilds, ocean] = await Promise.all(['wiki', 'sheet', 'forms', 'profanity', 'base', 'wilds', 'ocean'].map(getJSON));
    S.wiki = wiki; S.sheet = sheet; S.forms = forms; S.prof = prof; S.base = base; S.wilds = wilds; S.ocean = ocean;
    S.bById = new Map(base.buildings.map((b) => [b.id, b]));
    for (const c of wiki.categories) { S.cats.set(c.id, c); S.byCat.set(c.id, []); }
    const parser = new DOMParser();
    for (const a of wiki.articles) {
      S.byId.set(a.id, a);
      (S.byCat.get(a.cat) || S.byCat.set(a.cat, []).get(a.cat)).push(a);
      const spaced = a.html.replace(/<\/(p|h3|h4|li|dt|dd|td|th|div|tr)>/g, '$& ').replace(/<br\s*\/?>/g, ' ');
      const doc = parser.parseFromString(`<body>${spaced}</body>`, 'text/html');
      S.text.set(a.id, (doc.body.textContent || '').replace(/\s+/g, ' ').trim());
    }
  }

  /* ------------------------------------------------------------------ *
   * Router
   * ------------------------------------------------------------------ */
  const SECTIONS = {
    wiki: { n: 1, title: 'Basic Rules', icon: 'tome', blurb: 'A searchable wiki of the Cities and Wilds v2 rulebook — zones, turns, buildings, troops, ships and more.' },
    character: { n: 2, title: 'Start your character', icon: 'helm', blurb: 'Fill in the character submission form online and download it as a Word document.' },
    resources: { n: 3, title: 'Your starting spend', icon: 'pouch', blurb: 'Allocate your 90 or 130 starting points across the commodities with a live calculator.' },
    turn: { n: 4, title: 'Submit your turn', icon: 'scroll', blurb: 'Write up your six actions and free actions, then generate your turn submission.' },
    sheet: { n: 5, title: 'Understanding your character sheet', icon: 'lens', blurb: 'Hover over each part of a sample starting sheet to see what it means.' },
    base: { n: 6, title: 'Base Calculator', icon: 'build', blurb: 'Lay out buildings on your 4×4 base grid, see your total upkeep and output, and export it to Excel.' },
    nonstandard: { n: 9, title: 'Non-Standards', icon: 'quill', blurb: 'Write your own Non-Standard application for the GWM and export it as a Word document, ready to send.' },
    ocean: { n: 8, title: 'The Ocean', icon: 'ship', blurb: 'Learn how to get a ship and crew, read an example Ocean map, and take Ocean actions and sea combat orders.' },
    wilds: { n: 7, title: 'The Wilds', icon: 'map', blurb: 'Explore example Wilderness maps square by square, and learn how to target a square in your turn.' },
  };
  const ID_RE = /^[a-z0-9-]{1,80}$/;

  function parseHash() {
    const raw = (location.hash || '#/').slice(1);
    const parts = raw.split('/').filter(Boolean).slice(0, 3);
    return parts;
  }
  function setNav(sec) {
    document.querySelectorAll('#site-nav a').forEach((a) => {
      if (a.dataset.sec === sec) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    const nav = document.getElementById('site-nav');
    const tog = document.querySelector('.nav-toggle');
    if (nav && nav.classList.contains('open')) { nav.classList.remove('open'); tog.setAttribute('aria-expanded', 'false'); }
  }
  function setTitle(t) { document.title = t ? `${t} – ${SITE}` : SITE; }
  function swap(...nodes) {
    hideCallout();
    main.replaceChildren(...nodes);
  }
  function focusMain() {
    const h1 = main.querySelector('h1');
    if (h1) { h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); }
  }

  function router() {
    const p = parseHash();
    const sec = p[0] || '';
    try {
      if (!sec) { S.view = 'home'; setNav(''); renderHome(); window.scrollTo(0, 0); focusMain(); return; }
      if (sec === 'wiki') {
        setNav('wiki');
        if (!p[1]) renderWikiHome();
        else if (p[1] === 'search') renderWikiSearch(decodeSafe(p[2]));
        else if (p[1] === 'c' && p[2] && S.cats.has(p[2])) renderWikiCategory(p[2]);
        else if (ID_RE.test(p[1]) && S.byId.has(p[1])) renderArticle(p[1]);
        else renderNotFound();
        S.view = 'wiki';
        window.scrollTo(0, 0); focusMain();
        return;
      }
      if (sec === 'character' || sec === 'resources' || sec === 'turn' || sec === 'nonstandard') {
        setNav(sec); S.view = sec; renderForm(sec); window.scrollTo(0, 0); focusMain(); return;
      }
      if (sec === 'base') {
        setNav('base'); S.view = 'base'; renderBase(); window.scrollTo(0, 0); focusMain(); return;
      }
      if (sec === 'ocean') {
        setNav('ocean');
        if (S.view !== 'ocean' || !main.querySelector('.wfig-ocean')) { renderOcean(); window.scrollTo(0, 0); focusMain(); }
        S.view = 'ocean';
        if (p[1] && ID_RE.test(p[1])) requestAnimationFrame(() => wildsGo(p[1]));
        return;
      }
      if (sec === 'wilds') {
        setNav('wilds');
        if (S.view !== 'wilds' || !main.querySelector('.wfig')) { renderWilds(); window.scrollTo(0, 0); focusMain(); }
        S.view = 'wilds';
        if (p[1] && ID_RE.test(p[1])) requestAnimationFrame(() => wildsGo(p[1]));
        return;
      }
      if (sec === 'sheet') {
        setNav('sheet');
        if (S.view !== 'sheet' || !main.querySelector('.sheet-layout')) { renderSheet(); window.scrollTo(0, 0); focusMain(); }
        S.view = 'sheet';
        if (p[1] && ID_RE.test(p[1])) requestAnimationFrame(() => showHotspot(p[1], true));
        return;
      }
      renderNotFound();
    } catch (err) {
      console.error(err);
      swap(h('div', { class: 'panel' }, h('h1', { text: 'Something went wrong' }), h('p', { text: 'Please reload the page.' })));
    }
  }
  function decodeSafe(s) {
    try { return Clean.query(decodeURIComponent(s || '')); } catch (e) { return ''; }
  }
  function renderNotFound() {
    setTitle('Not found');
    swap(h('div', { class: 'panel' }, h('h1', { text: 'Lost in the Wilderness' }),
      h('p', { text: 'That page could not be found. Your vision score must be too low.' }),
      h('a', { class: 'btn', href: '#/' }, 'Return to City')));
  }

  /* ------------------------------------------------------------------ *
   * Home
   * ------------------------------------------------------------------ */
  function renderHome() {
    setTitle('');
    const zones = [
      ['castle', 'The City', 'Build and grow your base, trade with the city and recruit an army.', 'city-zone', '#/base'],
      ['tree', 'The Wilderness', 'Forage, gather and fight monsters for raw resources and treasure.', 'wilderness', '#/wilds'],
      ['ship', 'The Ocean', 'Fish, dredge and raid ships and sea monsters for great rewards.', 'ocean', '#/ocean'],
    ];
    swap(
      h('section', { class: 'hero' },
        h('div', null,
          h('h1', { text: 'City and Wilds Info' }),
          h('p', { class: 'lede', text: 'A fan site based on the Labyrinthe City and Wilds Game' }),
          h('p', { text: 'Cities and Wilds is the downtime game of the Labyrinthe world. It covers everything your character does between adventures: building a home, raising an army and exploring the world.' }),
          h('p', { text: 'This site walks you through the rules, the start-up forms, your monthly turn and your first character sheet. It also has a calculator for planning your base, guides to the Wilds and the Ocean, and a form for Non-Standard applications.' }),
          h('div', { class: 'btn-row' },
            h('a', { class: 'btn', href: '#/wiki' }, icon('tome'), 'Read the rules'),
            h('a', { class: 'btn ghost', href: '#/character' }, icon('helm'), 'Start your character'))),
        h('div', { class: 'hero-art' }, icon('crest'))),
      h('div', { class: 'zones' }, zones.map(([ic, t, d, id, guide]) =>
        h('div', { class: 'zone' }, medal(ic, 'sm'), h('div', null, h('h3', { text: t }), h('p', { text: d }),
          h('p', { class: 'zone-links' }, h('a', { href: `#/wiki/${id}` }, 'Rules'), ' · ',
            h('a', { href: guide }, guide === '#/base' ? 'Base Calculator' : guide === '#/wilds' ? 'The Wilds guide' : 'The Ocean guide')))))),
      h('h2', { text: 'Getting started, step by step' }),
      h('div', { class: 'sections' }, Object.entries(SECTIONS).sort((a, b) => a[1].n - b[1].n).map(([k, s]) =>
        h('a', { class: 'sec-card', href: `#/${k}` },
          h('span', { class: 'num', text: `${s.n}.` }), medal(s.icon), h('h2', { text: s.title, 'data-n': `${s.n}.` }), h('p', { text: s.blurb }),
          h('span', { class: 'go' }, 'Open', icon('arrow'))))),
    );
  }

  /* ------------------------------------------------------------------ *
   * Wiki (1. Basic Rules)
   * ------------------------------------------------------------------ */
  function pageHead(sec, extra) {
    const s = SECTIONS[sec];
    return h('div', { class: 'page-head' }, medal(s.icon), h('div', null,
      h('div', { class: 'kicker', text: `section ${s.n}` }), h('h1', { text: `${s.n}. ${s.title}` }), extra || null));
  }

  function wikiShell(activeId, content) {
    const active = activeId ? S.byId.get(activeId) : null;
    const input = h('input', { type: 'search', id: 'wiki-q', placeholder: 'Search the rules…', 'aria-label': 'Search the rules', maxlength: '60', autocomplete: 'off', enterkeyhint: 'search' });
    const side = h('aside', { class: 'wiki-side', 'aria-label': 'Rules topics' },
      h('div', { class: 'wiki-search' }, h('div', { class: 'search-box' }, icon('search'), input)),
      h('button', { class: 'wiki-side-toggle', type: 'button', 'aria-expanded': 'false' }, 'Browse topics', h('span', { class: 'chev', 'aria-hidden': 'true' })),
      h('ul', { class: 'cat-list' }, S.wiki.categories.map((c) => {
        const list = S.byCat.get(c.id) || [];
        const open = active && active.cat === c.id;
        const subId = `cat-${c.id}`;
        const btn = h('button', { type: 'button', 'aria-expanded': open ? 'true' : 'false', 'aria-controls': subId },
          medal(c.icon, 'xs'), c.name, h('span', { class: 'count', text: String(list.length) }), h('span', { class: 'chev', 'aria-hidden': 'true' }));
        const sub = h('ul', { id: subId, hidden: !open }, list.map((a) => h('li', null,
          h('a', { href: `#/wiki/${a.id}`, 'aria-current': a.id === activeId ? 'page' : null, text: a.title }))));
        btn.addEventListener('click', () => {
          const o = btn.getAttribute('aria-expanded') === 'true';
          btn.setAttribute('aria-expanded', o ? 'false' : 'true');
          sub.hidden = o;
        });
        return h('li', null, btn, sub);
      })));
    const tog = side.querySelector('.wiki-side-toggle');
    tog.addEventListener('click', () => {
      const o = side.classList.toggle('open');
      tog.setAttribute('aria-expanded', o ? 'true' : 'false');
    });
    const mainCol = h('div', { class: 'wiki-main' }, content);
    const run = debounce(() => {
      const q = Clean.query(input.value);
      if (q.length < 2) return;
      history.replaceState(null, '', `#/wiki/search/${encodeURIComponent(q)}`);
      mainCol.replaceChildren(searchResults(q));
      setTitle(`Search: ${q}`);
    }, 180);
    input.addEventListener('input', run);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } });
    swap(pageHead('wiki'), h('div', { class: 'wiki' }, side, mainCol));
    return { input, mainCol };
  }

  function renderWikiHome() {
    setTitle('1. Basic Rules');
    const starts = ['introduction', 'playing-the-game', 'your-character', 'bases-and-buildings', 'wilderness-actions', 'troops-and-combat', 'action-reference', 'resources'];
    wikiShell(null, h('div', { class: 'panel article' },
      h('p', { class: 'summary', text: 'A wiki-style encyclopaedia of the Cities and Wilds v2 rulebook. Search for any term, or browse the topics below. Every entry notes the rulebook page it comes from.' }),
      h('h3', { text: 'Start here' }),
      h('div', { class: 'mini-grid' }, starts.filter((id) => S.byId.has(id)).map((id) => {
        const a = S.byId.get(id);
        return h('a', { class: 'mini-card', href: `#/wiki/${id}` }, h('strong', { text: a.title }), h('span', { text: a.summary }));
      })),
      h('h3', { text: 'All topics' }),
      h('div', { class: 'cat-grid' }, S.wiki.categories.map((c) =>
        h('a', { class: 'cat-card', href: `#/wiki/c/${c.id}` }, medal(c.icon, 'sm'),
          h('div', null, h('strong', { text: c.name }), h('span', { text: `${(S.byCat.get(c.id) || []).length} entries` })))))));
  }

  function renderWikiCategory(cid) {
    const c = S.cats.get(cid);
    setTitle(c.name);
    const list = S.byCat.get(cid) || [];
    wikiShell(null, h('div', { class: 'panel article' },
      h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, h('a', { href: '#/wiki', text: 'Basic Rules' }), '›', h('span', { text: c.name })),
      h('div', { class: 'article-head' }, medal(c.icon), h('h2', { text: c.name, class: 'm0' })),
      h('ul', { class: 'results' }, list.map((a) => h('li', null, h('a', { href: `#/wiki/${a.id}` },
        h('strong', { text: a.title }), h('small', { text: a.summary })))))));
    const open = main.querySelector(`#cat-${cid}`);
    if (open) { open.hidden = false; open.previousElementSibling.setAttribute('aria-expanded', 'true'); }
  }

  function renderArticle(id) {
    const a = S.byId.get(id);
    const c = S.cats.get(a.cat);
    setTitle(a.title);
    const siblings = S.byCat.get(a.cat) || [];
    const i = siblings.indexOf(a);
    const prev = siblings[i - 1];
    const next = siblings[i + 1];
    const body = h('div', { class: 'article-body', html: a.html });
    const see = (a.see || []).filter((x) => S.byId.has(x) && x !== a.id);
    const art = h('article', { class: 'panel article' },
      h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' },
        h('a', { href: '#/wiki', text: 'Basic Rules' }), '›', h('a', { href: `#/wiki/c/${c.id}`, text: c.name })),
      h('div', { class: 'article-head' }, medal(c.icon), h('h1', { text: a.title })),
      h('div', { class: 'meta-row' },
        h('a', { class: 'tag', href: `#/wiki/c/${c.id}`, text: c.name }),
        a.page ? h('span', { class: 'tag plain', text: `Rulebook p. ${a.page}` }) : null),
      a.summary && !['archetype', 'building', 'troop', 'ship'].includes(a.kind) ? h('p', { class: 'summary', text: a.summary }) : null,
      body,
      see.length ? h('section', { class: 'see-also' }, h('h2', { text: 'See also' }),
        h('div', { class: 'mini-grid' }, see.map((x) => {
          const s = S.byId.get(x);
          return h('a', { class: 'mini-card', href: `#/wiki/${x}` }, h('strong', { text: s.title }), h('span', { text: s.summary }));
        }))) : null,
      h('nav', { class: 'pager', 'aria-label': 'More in this topic' },
        prev ? h('a', { href: `#/wiki/${prev.id}` }, h('small', { text: '‹ Previous' }), prev.title) : h('span'),
        next ? h('a', { class: 'next', href: `#/wiki/${next.id}` }, h('small', { text: 'Next ›' }), next.title) : h('span')));
    wikiShell(id, art);
    enhanceArticle(art);
  }

  function enhanceArticle(root) {
    root.querySelectorAll('input.tbl-filter').forEach((inp) => {
      const table = root.querySelector(`#${CSS.escape(inp.dataset.target || '')}`);
      if (!table) return;
      inp.addEventListener('input', () => {
        const q = Clean.query(inp.value, 40).toLowerCase();
        table.querySelectorAll('tbody tr').forEach((tr) => { tr.hidden = q && !tr.textContent.toLowerCase().includes(q); });
      });
    });
    const chips = root.querySelector('.chip-filter');
    if (chips) {
      chips.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-lv]');
        if (!b) return;
        const lv = b.dataset.lv;
        chips.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        root.querySelectorAll('[data-lvg]').forEach((g) => { g.hidden = lv !== 'all' && g.dataset.lvg !== lv; });
        root.querySelectorAll('[data-lvh]').forEach((g) => { g.hidden = lv !== 'all' && g.dataset.lvh !== lv; });
      });
    }
  }

  function search(q) {
    const toks = q.toLowerCase().split(/\s+/).filter((t) => t.length >= 2).slice(0, 6);
    if (!toks.length) return [];
    const out = [];
    for (const a of S.wiki.articles) {
      const title = a.title.toLowerCase();
      const tags = (a.tags || []).join(' ').toLowerCase();
      const sum = (a.summary || '').toLowerCase();
      const text = S.text.get(a.id).toLowerCase();
      let score = 0;
      let all = true;
      for (const t of toks) {
        let s = 0;
        if (title === t) s += 30;
        if (title.includes(t)) s += 12 + (new RegExp(`(^|\\W)${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(title) ? 6 : 0);
        if (tags.includes(t)) s += 6;
        if (sum.includes(t)) s += 3;
        const n = text.split(t).length - 1;
        if (n) s += 1 + Math.min(n, 8) * 0.4;
        if (!s) { all = false; break; }
        score += s;
      }
      if (all) out.push({ a, score });
    }
    out.sort((x, y) => y.score - x.score || x.a.title.localeCompare(y.a.title));
    return out.slice(0, 40).map((x) => x.a);
  }
  function highlight(text, toks) {
    const frag = document.createDocumentFragment();
    if (!toks.length) { frag.append(text); return frag; }
    const re = new RegExp(`(${toks.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
    text.split(re).forEach((part, i) => frag.append(i % 2 ? h('mark', { text: part }) : document.createTextNode(part)));
    return frag;
  }
  function searchResults(q) {
    const res = search(q);
    const toks = q.toLowerCase().split(/\s+/).filter((t) => t.length >= 2);
    return h('div', { class: 'panel article' },
      h('nav', { class: 'crumbs' }, h('a', { href: '#/wiki', text: 'Basic Rules' }), '›', h('span', { text: 'Search' })),
      h('h2', { class: 'm0' }, `${res.length} result${res.length === 1 ? '' : 's'} for “`, h('span', { text: q }), '”'),
      res.length ? h('ul', { class: 'results' }, res.map((a) => {
        const text = S.text.get(a.id);
        const at = Math.max(0, text.toLowerCase().indexOf(toks[0] || ''));
        const snip = (at > 60 ? '…' : '') + text.slice(Math.max(0, at - 60), at + 120) + '…';
        return h('li', null, h('a', { href: `#/wiki/${a.id}` }, h('strong', null, highlight(a.title, toks)),
          h('small', { text: S.cats.get(a.cat).name }), h('span', null, highlight(snip, toks))));
      })) : h('p', { text: 'Nothing found. Try a single word such as “upkeep”, “forage” or “garrison”.' }));
  }
  function renderWikiSearch(q) {
    setTitle(`Search: ${q}`);
    const { input } = wikiShell(null, q.length >= 2 ? searchResults(q) : h('div', { class: 'panel' }, h('p', { text: 'Type at least two letters to search.' })));
    input.value = q;
  }

  /* ------------------------------------------------------------------ *
   * Forms (2, 3, 4)
   * ------------------------------------------------------------------ */
  const FORM_INTRO = {
    character: {
      lead: 'Your Cities and Wilds character must be a character that exists in the Labyrinthe Live Role Play system. Fill in the form below, then generate a Word document in the format of the official character submission form.',
      links: [['your-character', 'Your Character'], ['archetypes', 'Archetypes'], ['positions-of-power', 'Positions of Power']],
    },
    resources: {
      lead: 'Before your first turn you will need to choose how you allocate your starting funds. Look at the following commodities and choose how you allocate your 90/130 starting points (depending on whether you choose a normal or boosted start)',
      links: [['resources', 'Resources and Materials'], ['buildings', 'Buildings Catalogue'], ['bases-and-buildings', 'Upkeep']],
    },
    nonstandard: {
      lead: '',
      links: [['buildings', 'Buildings Catalogue'], ['archetypes', 'Archetypes'], ['upgrading-and-plans', 'Upgrading and Plans']],
    },
    turn: {
      lead: 'Each turn is up to six actions plus as many free actions as you like. Fill in your actions below and generate the turn submission document, then email it to the GWM.',
      links: [['playing-the-game', 'Playing the Game'], ['action-reference', 'Action Reference'], ['turn-stages', 'Stages of a Turn']],
    },
  };

  function fieldMap(id) { return new Map(S.forms[id].fields.map((f) => [f.name, f])); }

  function control(f) {
    const id = `f-${f.name}`;
    const common = { id, name: f.name, 'aria-describedby': `${id}-help ${id}-err` };
    if (f.required) common['aria-required'] = 'true';
    let el;
    if (f.type === 'textarea') el = h('textarea', { ...common, rows: f.rows || 3, maxlength: f.max || 500 });
    else if (f.type === 'select') {
      el = h('select', common, h('option', { value: '', text: 'Choose…' }), f.options.map((o) => h('option', { value: o, text: o })));
    } else if (f.type === 'radio') {
      el = h('div', { class: 'radio-row', role: 'radiogroup', id, 'aria-labelledby': `${id}-lbl` }, f.options.map((o, i) =>
        h('label', null, h('input', { type: 'radio', name: f.name, value: o, checked: (f.default ? f.default === o : i === 0) || null }), o)));
    } else if (f.type === 'choice') {
      el = h('div', { class: 'ns-choices', role: 'radiogroup', id, 'aria-labelledby': `${id}-lbl`, 'aria-describedby': `${id}-err` }, f.options.map((o, i) =>
        h('label', { class: 'ns-card' },
          h('input', { type: 'radio', name: f.name, value: o, class: 'sr' }),
          medal((f.icons || [])[i] || 'quill'),
          h('span', { class: 'ns-card-text', text: o }),
          h('span', { class: 'ns-tick', 'aria-hidden': 'true' }))));
    } else if (f.type === 'number') {
      el = h('input', { ...common, type: 'number', inputmode: 'numeric', min: f.min ?? 0, max: f.max ?? 9999, step: f.step || 1, value: f.default ?? '' });
    } else if (f.type === 'date') {
      el = h('input', { ...common, type: 'date' });
    } else {
      el = h('input', { ...common, type: 'text', maxlength: f.max || 200, autocomplete: f.autocomplete || 'off', spellcheck: 'true' });
    }
    return el;
  }
  function wikiLink(id, label) {
    return S.byId.has(id) ? h('a', { href: `#/wiki/${id}`, target: '_blank', rel: 'noopener', text: label || `Read: ${S.byId.get(id).title}` }) : null;
  }
  function fieldBox(f, opts = {}) {
    const id = `f-${f.name}`;
    const lbl = (f.type === 'radio' || f.type === 'choice')
      ? h('span', { class: 'lbl', id: `${id}-lbl` }, f.label, f.required ? h('span', { class: 'req-star', 'aria-hidden': 'true', text: '*' }) : null)
      : h('label', { for: id }, f.label, f.required ? h('span', { class: 'req-star', 'aria-hidden': 'true', text: '*' }) : null);
    const ctl = control(f);
    const help = h('div', { class: 'help', id: `${id}-help` }, f.help || '', f.wiki ? [' ', wikiLink(f.wiki, 'What is this?')] : null);
    const box = h('div', { class: `field${opts.full || f.type === 'textarea' ? ' full' : ''}`, 'data-field': f.name }, lbl, ctl,
      (f.help || f.wiki) ? help : null, h('div', { class: 'err', id: `${id}-err`, role: 'alert' }));
    if (f.type === 'textarea') {
      const cnt = h('div', { class: 'count', 'aria-hidden': 'true', text: `0 / ${f.max}` });
      box.insertBefore(cnt, box.querySelector('.err'));
      ctl.addEventListener('input', () => { cnt.textContent = `${ctl.value.length} / ${f.max}`; });
    }
    return box;
  }
  function listBox(f) {
    const id = `f-${f.name}`;
    const items = h('div', { class: 'list-items', id });
    const add = (val = '') => {
      if (items.children.length >= (f.max_items || 20)) { toast(`You can add up to ${f.max_items} entries.`); return; }
      const inp = h('input', { type: 'text', name: `${f.name}[]`, maxlength: f.max || 300, 'aria-label': `${f.label} entry`, autocomplete: 'off' });
      inp.value = val;
      const del = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Remove entry', title: 'Remove entry' }, icon('close'));
      const row = h('div', { class: 'list-row' }, inp, del);
      del.addEventListener('click', () => {
        if (items.children.length > 1) row.remove(); else inp.value = '';
        items.dispatchEvent(new Event('input', { bubbles: true }));
      });
      items.append(row);
      return inp;
    };
    for (let i = 0; i < (f.min_items || 1); i++) add();
    const btn = h('button', { type: 'button', class: 'btn ghost small add-btn' }, icon('plus'), 'Add another');
    btn.addEventListener('click', () => { const i = add(); if (i) i.focus(); });
    const box = h('div', { class: 'field full list-field', 'data-field': f.name },
      h('span', { class: 'lbl', id: `${id}-lbl` }, f.label),
      f.help || f.wiki ? h('div', { class: 'help' }, f.help || '', f.wiki ? [' ', wikiLink(f.wiki, 'What is this?')] : null) : null,
      items, btn, h('div', { class: 'err', role: 'alert' }));
    box._add = add;
    box._items = items;
    return box;
  }

  function collect(form, id) {
    const data = {};
    for (const f of S.forms[id].fields) {
      if (f.type === 'list') {
        data[f.name] = [...form.querySelectorAll(`[name="${f.name}[]"]`)].map((i) => i.value);
      } else if (f.type === 'radio' || f.type === 'choice') {
        const c = form.querySelector(`input[name="${f.name}"]:checked`);
        data[f.name] = c ? c.value : '';
      } else {
        const el = form.elements.namedItem(f.name);
        data[f.name] = el ? el.value : '';
      }
    }
    const hp = form.querySelector('input[name="website"]');
    data.website = hp ? hp.value : '';
    return data;
  }
  function restore(form, id, data) {
    if (!data) return;
    for (const f of S.forms[id].fields) {
      const v = data[f.name];
      if (v === undefined || v === null) continue;
      if (f.type === 'list') {
        const box = form.querySelector(`[data-field="${f.name}"]`);
        if (!box || !Array.isArray(v)) continue;
        box._items.replaceChildren();
        const vals = v.slice(0, f.max_items || 20).map((x) => String(x));
        while (vals.length < (f.min_items || 1)) vals.push('');
        vals.forEach((x) => box._add(x));
      } else if (f.type === 'radio' || f.type === 'choice') {
        const r = form.querySelector(`input[name="${f.name}"][value="${CSS.escape(String(v))}"]`);
        if (r) r.checked = true;
      } else {
        const el = form.elements.namedItem(f.name);
        if (el && typeof v === 'string') el.value = v;
      }
    }
    form.querySelectorAll('textarea').forEach((t) => t.dispatchEvent(new Event('input')));
  }

  function validate(id, data) {
    const errs = {};
    const def = S.forms[id];
    const screen = (name, v) => {
      const why = Clean.injection(v);
      if (why) { errs[name] = why; return false; }
      if (Clean.profane(v)) { errs[name] = 'Please remove the offensive language.'; return false; }
      return true;
    };
    for (const f of def.fields) {
      if (f.when && data[f.when[0]] !== f.when[1]) continue; // only applies to another choice
      const raw = data[f.name];
      if (f.type === 'text' || f.type === 'textarea') {
        const v = Clean.normalise(raw, f.type === 'textarea');
        if (f.required && !v) errs[f.name] = 'This field is required.';
        else if (v.length > (f.max || 200)) errs[f.name] = `Please keep this under ${f.max} characters.`;
        else screen(f.name, v);
      } else if (f.type === 'select' || f.type === 'radio' || f.type === 'choice') {
        if (!raw && f.required) errs[f.name] = 'Please choose an option.';
        else if (raw && !f.options.includes(raw)) errs[f.name] = 'Please choose one of the listed options.';
      } else if (f.type === 'number') {
        const v = String(raw ?? '').trim();
        if (!v) { if (f.required) errs[f.name] = 'This field is required.'; continue; }
        if (!/^\d{1,4}$/.test(v)) { errs[f.name] = 'Please enter a whole number.'; continue; }
        const n = Number(v);
        if (n < (f.min ?? 0) || n > (f.max ?? 9999)) errs[f.name] = `Please enter a number from ${f.min ?? 0} to ${f.max ?? 9999}.`;
        else if ((f.step || 1) > 1 && n % f.step) errs[f.name] = `Please spend points in multiples of ${f.step}.`;
      } else if (f.type === 'date') {
        if (!raw && f.required) errs[f.name] = 'Please choose a date.';
        else if (raw && !/^\d{4}-\d{2}-\d{2}$/.test(raw)) errs[f.name] = 'Please enter a valid date.';
      } else if (f.type === 'list') {
        for (const item of raw || []) {
          const v = Clean.normalise(item, false);
          if (!v) continue;
          if (v.length > (f.max || 300)) { errs[f.name] = `Please keep each entry under ${f.max} characters.`; break; }
          if (!screen(f.name, v)) break;
        }
      }
    }
    if (id === 'resources') {
      const b = budgetInfo(data);
      if (b.budget === null && b.spent > 0) errs.total_points = 'Enter your rolled Total Resource Points before allocating them.';
      else if (b.budget !== null && b.spent > b.budget) errs.spend = `You have spent ${b.spent} points but only have ${b.budget}.`;
    }
    return errs;
  }
  function showErrors(form, errs, alertBox) {
    form.querySelectorAll('.has-err').forEach((x) => x.classList.remove('has-err'));
    form.querySelectorAll('.field .err').forEach((x) => { x.textContent = ''; });
    let first = null;
    for (const [name, msg] of Object.entries(errs)) {
      let box = form.querySelector(`[data-field="${CSS.escape(name)}"]`);
      if (name === 'spend') box = form.querySelector('[data-field="spend"]');
      if (!box) continue;
      box.classList.add('has-err');
      const e = box.querySelector('.err');
      if (e) e.textContent = msg;
      first = first || box;
    }
    const n = Object.keys(errs).length;
    alertBox.textContent = n ? `Please check ${n === 1 ? 'the highlighted field' : `the ${n} highlighted fields`} before generating your document.` : '';
    alertBox.classList.toggle('show', n > 0);
    if (first) {
      first.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const c = first.querySelector('input, select, textarea');
      if (c) c.focus({ preventScroll: true });
    }
  }

  /* --- resources: budget calculator --- */
  function budgetInfo(data) {
    const def = S.forms.resources;
    let spent = 0;
    for (const f of def.fields) if (f.group === 'spend') spent += Number(data[f.name]) || 0;
    let budget = null;
    if (data.method === 'Rolled') { const t = Number(data.total_points); budget = t > 0 ? t : null; }
    else if (def.budgets[data.start] !== undefined) budget = def.budgets[data.start];
    return { spent, budget };
  }

  function renderForm(id) {
    const def = S.forms[id];
    const sec = SECTIONS[id];
    const F = fieldMap(id);
    const intro = FORM_INTRO[id];
    setTitle(`${sec.n}. ${sec.title}`);

    const SUBJ = { turn: 'TURN SUBMISSION', nonstandard: 'C&W NON-S APP' }[id];
    const emailNote = h('div', { class: 'email-note' }, medal('seal', 'sm'),
      h('p', null, 'A completed form is to be sent to the email address ',
        h('a', { href: `mailto:${EMAIL}${SUBJ ? `?subject=${encodeURIComponent(SUBJ)}` : ''}`, text: EMAIL }),
        SUBJ ? ['. The subject header must be: ', h('strong', { text: SUBJ }), '.'] : '.'));
    const dl = h('div', { class: 'dl-card' }, h('strong', { text: 'Prefer to fill it in yourself?' }),
      h('p', { text: 'Download the blank Word document instead.' }),
      h('a', { class: 'btn ghost small', href: `downloads/${def.blank}`, download: def.blank }, icon('download'), 'Download blank form'));
    const alertBox = h('div', { class: 'form-alert', role: 'alert' });
    const status = h('span', { class: 'status', role: 'status', 'aria-live': 'polite' });
    const submit = id === 'nonstandard'
      ? h('button', { class: 'btn btn-export', type: 'submit' }, icon('download'), 'Export my application (Word document)')
      : h('button', { class: 'btn', type: 'submit' }, icon('quill'), 'Generate Word document');
    const clear = h('button', { class: 'btn ghost', type: 'button' }, 'Clear form');
    const form = h('form', { class: 'panel cw-form', novalidate: true, autocomplete: 'off', 'data-form': id },
      alertBox,
      h('div', { class: 'hp', 'aria-hidden': 'true' }, h('label', { for: 'f-website', text: 'Website' }), h('input', { id: 'f-website', name: 'website', type: 'text', tabindex: '-1', autocomplete: 'off' })));

    if (id === 'character') buildCharacter(form, F);
    else if (id === 'resources') buildResources(form, F);
    else if (id === 'nonstandard') buildNonstandard(form, F);
    else buildTurn(form, F);

    form.append(h('div', { class: 'form-actions' }, submit, clear, status));

    const lead = h('div', null,
      id === 'nonstandard' ? nonstandardIntro() : (id === 'resources' ? h('p', { class: 'summary', text: intro.lead }) : h('p', { text: intro.lead })),
      h('p', { class: 'muted' }, 'Helpful rules: ', intro.links.map(([w, t], i) => [i ? ' · ' : '', h('a', { href: `#/wiki/${w}`, text: t })])));

    if (id === 'nonstandard') {
      // A blank copy of the exported document, for filling in by hand.
      const blankBar = h('div', { class: 'blank-bar' },
        h('p', null, h('strong', { text: 'Prefer to fill it in by hand? ' }), 'Download the same application document with every box left empty.'),
        h('a', { class: 'btn ghost', href: `downloads/${def.blank}`, download: 'CW-Non-Standard-Application-Blank.docx' }, icon('download'), 'Export Blank App Form'));
      swap(pageHead(id), emailNote, lead, blankBar, form);
    } else {
      swap(pageHead(id), emailNote, h('div', { class: 'intro-grid' }, lead, dl), form);
    }

    // Draft persistence (per browser only)
    const key = `cw-draft-${id}`;
    restore(form, id, store.get(key));
    if (id === 'turn' && !form.elements.namedItem('date').value) form.elements.namedItem('date').value = new Date().toISOString().slice(0, 10);
    form.dispatchEvent(new Event('cw:refresh'));
    const save = debounce(() => store.set(key, collect(form, id)), 400);
    form.addEventListener('input', save);
    form.addEventListener('change', save);
    // Clear a field's error as soon as the user changes it.
    const clearErr = (e) => {
      const box = e.target.closest && e.target.closest('[data-field]');
      if (box && box.classList.contains('has-err')) { box.classList.remove('has-err'); const er = box.querySelector('.err'); if (er) er.textContent = ''; }
      if (!form.querySelector('.has-err')) alertBox.classList.remove('show');
    };
    form.addEventListener('input', clearErr);
    form.addEventListener('change', clearErr);

    clear.addEventListener('click', () => {
      if (!window.confirm('Clear everything you have entered on this form?')) return;
      store.del(key);
      renderForm(id);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = collect(form, id);
      const errs = validate(id, data);
      showErrors(form, errs, alertBox);
      if (Object.keys(errs).length) { status.textContent = ''; return; }
      submit.disabled = true;
      status.className = 'status';
      status.textContent = 'Inscribing your document…';
      try {
        const res = await requestFile(`api.php?form=${encodeURIComponent(id)}`, data, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', `${def.filename}.docx`);
        if (res.ok) {
          if (!(await saveBlob(res.blob, res.name))) { status.className = 'status'; status.textContent = 'Save cancelled.'; return; }
          status.className = 'status good';
          status.replaceChildren('Document ready — now email it to ', h('a', { href: `mailto:${EMAIL}${SUBJ ? `?subject=${encodeURIComponent(SUBJ)}` : ''}`, text: EMAIL }), SUBJ ? ` with the subject “${SUBJ}”.` : '.');
          toast(`Your Word document has been ${SAVED}.`);
        } else {
          if (res.errors) showErrors(form, res.errors, alertBox);
          status.className = 'status bad';
          status.textContent = res.message || 'Sorry, something went wrong. Please try again.';
          toast(status.textContent, true);
        }
      } catch (err) {
        status.className = 'status bad';
        status.textContent = DESKTOP ? 'Sorry, the document could not be created.' : 'Could not reach the server. Please check your connection and try again.';
      } finally {
        submit.disabled = false;
      }
    });
  }

  function buildCharacter(form, F) {
    const archInfo = h('div', { class: 'help', 'aria-live': 'polite' });
    const archBox = fieldBox(F.get('archetype'));
    archBox.append(archInfo);
    const sel = archBox.querySelector('select');
    const refresh = () => {
      archInfo.replaceChildren();
      const a = S.wiki.articles.find((x) => x.kind === 'archetype' && x.title === sel.value);
      if (a) archInfo.append(h('div', { class: 'callout-note', html: a.html.split('</dl>')[0] + '</dl>' }), wikiLink(a.id, `Read more about ${a.title}`));
    };
    sel.addEventListener('change', refresh);
    form.addEventListener('cw:refresh', refresh);
    form.append(
      h('fieldset', null, h('legend', null, medal('helm', 'xs'), 'Your details'),
        h('div', { class: 'form-grid' }, ['start_type', 'name', 'character', 'class_race', 'starting_city'].map((n) => fieldBox(F.get(n))))),
      h('fieldset', null, h('legend', null, medal('mask', 'xs'), 'Archetype'),
        h('div', { class: 'form-grid' }, archBox, fieldBox(F.get('archetype_prereq')))),
      h('fieldset', null, h('legend', null, medal('crown', 'xs'), 'CC cards and positions'),
        h('div', { class: 'form-grid' }, fieldBox(F.get('cc_cards')), fieldBox(F.get('positions')))),
      h('fieldset', null, h('legend', null, medal('tome', 'xs'), 'Your story'),
        h('div', { class: 'form-grid' }, fieldBox(F.get('history')), fieldBox(F.get('goals')))));
    archBox.classList.add('full');
  }

  function buildResources(form, F) {
    const def = S.forms.resources;
    const bar = h('i');
    const nums = h('span', { class: 'nums' });
    const left = h('span', { class: 'left' });
    const budget = h('div', { class: 'budget', 'data-field': 'spend', role: 'status', 'aria-live': 'polite' },
      h('span', { class: 'lbl', text: 'Points spent' }), nums, h('span', { class: 'bar', 'aria-hidden': 'true' }, bar), left, h('div', { class: 'err' }));
    const rolls = h('fieldset', { 'data-group': 'rolls' }, h('legend', null, medal('orb', 'xs'), 'Rolls'),
      h('p', { class: 'help', text: 'Rolls 2d10, 1 Reroll / 3d10, 3 Rerolls. Only needed if you chose to roll instead of the point buy.' }),
      h('div', { class: 'rolls' }, [1, 2, 3, 4, 5, 6, 7].map((i) => fieldBox(F.get(`roll_${i}`)))),
      h('div', { class: 'form-grid', style: null }, fieldBox(F.get('total_points'))));
    const tiers = h('div', { class: 'res-tiers' }, def.tiers.map((t) => h('div', { class: 'tier' },
      h('div', { class: 'tier-head' }, h('strong', { text: t.tier }), h('span', { text: t.rate })),
      def.fields.filter((f) => f.tier === t.tier).map((f) => {
        const inp = h('input', { id: `f-${f.name}`, name: f.name, type: 'number', inputmode: 'numeric', min: 0, max: f.max, step: f.cost, placeholder: '0', 'aria-describedby': `f-${f.name}-y` });
        const y = h('span', { class: 'yield', id: `f-${f.name}-y` }, '0', h('small', { text: f.label.toLowerCase() }));
        return h('div', { class: 'res-row', 'data-field': f.name }, h('label', { for: `f-${f.name}`, text: f.label }), inp, y, h('div', { class: 'err sr' }));
      }))));
    form.append(
      h('fieldset', null, h('legend', null, medal('helm', 'xs'), 'Your details'),
        h('div', { class: 'form-grid' }, ['name', 'character', 'start', 'method'].map((n) => fieldBox(F.get(n))))),
      rolls,
      h('fieldset', null, h('legend', null, medal('pouch', 'xs'), 'Allocate your points'),
        h('p', { class: 'help', text: 'Enter the number of points you spend on each commodity. The quantity you receive is shown on the right. Rare commodities cost points in pairs and Elite in threes.' }),
        budget, tiers,
        h('p', { class: 'muted' }, 'See ', h('a', { href: '#/wiki/resources', text: 'Resources and Materials' }), ' for what each commodity is used for.')));
    const refresh = () => {
      const data = collect(form, 'resources');
      rolls.hidden = data.method !== 'Rolled';
      const b = budgetInfo(data);
      for (const f of def.fields.filter((x) => x.group === 'spend')) {
        const pts = Number(data[f.name]) || 0;
        const q = Math.floor(pts / f.cost) * f.yieldQty;
        const y = form.querySelector(`#f-${f.name}-y`);
        y.firstChild.nodeValue = String(q);
      }
      nums.textContent = b.budget === null ? `${b.spent} / ?` : `${b.spent} / ${b.budget}`;
      const pct = b.budget ? Math.min(100, (b.spent / b.budget) * 100) : 0;
      bar.style.width = `${pct}%`;
      const over = b.budget !== null && b.spent > b.budget;
      budget.classList.toggle('over', over);
      left.textContent = b.budget === null
        ? (data.method === 'Rolled' ? 'Enter your rolled total' : 'Choose Regular or Boost')
        : (over ? `${b.spent - b.budget} over budget` : `${b.budget - b.spent} left to spend`);
    };
    form.addEventListener('input', refresh);
    form.addEventListener('change', refresh);
    form.addEventListener('cw:refresh', refresh);
  }

  function nonstandardIntro() {
    const o = S.forms.nonstandard.options;
    return h('div', null,
      h('p', null, 'In Cities and Wilds you can write and submit your own non-published requests to the Game World Manager. These are ', h('strong', { text: 'paid-for requests' }),
        '. Each application can be one of:'),
      (() => {
        const icons = S.forms.nonstandard.fields.find((f) => f.type === 'choice').icons;
        // Shown in this order: archetype page, two buildings, three levels.
        const info = [
          [2, '15 lines of archetype/special output abilities (estimated to be 4–6 in total).',
            'The more descriptive and justified you are, the more space each takes and so the fewer you apply for, but the more chance that what you want happens.'],
          [0, '2 buildings of different types, such as Business (3) and Forge (3).', null],
          [1, '3 buildings of the same type, such as Forge (2), Forge (3) and Forge (4).', null],
        ];
        const items = [];
        info.forEach(([i, line, extra], n) => {
          if (n) items.push(h('li', { class: 'ns-or', 'aria-hidden': 'true', text: 'or' }));
          items.push(h('li', null, medal(icons[i], 'xs'),
            h('div', null, h('strong', { text: o[i] }), h('span', { class: 'ns-desc', text: line }), extra ? h('span', { class: 'ns-desc muted', text: extra }) : null)));
        });
        return h('ul', { class: 'ns-list' }, items);
      })(),
      h('div', { class: 'ns-mix' }, h('strong', { text: 'A mix is also acceptable. ' }), 'For example:',
        h('ul', null, h('li', { text: '7 lines of archetype/special output (2–3 as a guideline)' }),
          h('li', { class: 'ns-and', text: 'and' }),
          h('li', { text: '1 level of a building, such as Business (3)' }))),
      h('div', { class: 'callout-note' }, h('strong', { text: 'Please note: ' }), 'writing a request does not guarantee that it will be approved, and you will still be charged.'));
  }

  function buildNonstandard(form, F) {
    const choiceF = F.get('option');
    const groups = new Map(choiceF.options.map((o) => [o, h('div', { class: 'form-grid ns-group', 'data-for': o, hidden: true })]));
    for (const f of S.forms.nonstandard.fields) {
      if (f.when) groups.get(f.when[1]).append(fieldBox(f, { full: true }));
    }
    const detailsBox = h('fieldset', { class: 'ns-details', hidden: true }, h('legend', null, medal('scroll', 'xs'), h('span', { class: 'ns-details-title', text: 'Your application' })),
      h('p', { class: 'help', text: 'This goes in the main box of your Word document, under bold headings.' }), [...groups.values()]);
    form.append(
      h('fieldset', null, h('legend', null, medal('helm', 'xs'), 'Your details'),
        h('div', { class: 'form-grid' }, ['player', 'character', 'classes', 'race', 'alignment', 'powers', 'archetypes', 'bases', 'positions'].map((n) => fieldBox(F.get(n))),
          fieldBox(F.get('notes'), { full: true }))),
      h('fieldset', null, h('legend', null, medal('quill', 'xs'), 'Choose your application'),
        h('div', { class: 'form-grid' }, fieldBox(choiceF, { full: true }))),
      detailsBox);
    const refresh = () => {
      const c = form.querySelector('input[name="option"]:checked');
      const v = c ? c.value : '';
      for (const [o, g] of groups) g.hidden = o !== v;
      detailsBox.hidden = !v;
      if (v) detailsBox.querySelector('.ns-details-title').textContent = v;
      form.querySelectorAll('.ns-card').forEach((card) => card.classList.toggle('on', card.querySelector('input').checked));
    };
    form.addEventListener('change', (e) => { if (e.target.name === 'option') refresh(); });
    form.addEventListener('cw:refresh', refresh);
  }

  function buildTurn(form, F) {
    const actions = h('div', { class: 'actions-table' }, [1, 2, 3, 4, 5, 6].map((i) => {
      const a = fieldBox(F.get(`action_${i}`));
      a.classList.remove('full');
      a.querySelector('label').textContent = `Action ${i}`;
      if (F.get(`action_${i}`).required) a.querySelector('label').append(h('span', { class: 'req-star', 'aria-hidden': 'true', text: '*' }));
      const m = fieldBox(F.get(`mod_${i}`));
      m.classList.add('mod');
      m.querySelector('label').textContent = 'Modifier (archetype)';
      return h('div', { class: 'action-row' }, h('span', { class: 'n', text: `${i}.` }), a, m);
    }));
    form.append(
      h('fieldset', null, h('legend', null, medal('scroll', 'xs'), 'Turn header'),
        h('p', { class: 'help', text: 'The quarter and month shown in the header of the turn submission form, and the date you are submitting.' }),
        h('div', { class: 'form-grid' }, fieldBox(F.get('q')), fieldBox(F.get('m')), fieldBox(F.get('date')))),
      h('fieldset', null, h('legend', null, medal('helm', 'xs'), 'Who you are'),
        h('div', { class: 'form-grid' }, fieldBox(F.get('player')), fieldBox(F.get('character')), fieldBox(F.get('city')))),
      h('fieldset', null, h('legend', null, medal('seal', 'xs'), 'Corrections and items cashed in'),
        listBox(F.get('corrections')), listBox(F.get('cashed_in'))),
      h('fieldset', null, h('legend', null, medal('crown', 'xs'), 'Free actions and position action'),
        listBox(F.get('free_actions')), listBox(F.get('position_action'))),
      h('fieldset', null, h('legend', null, medal('swords', 'xs'), 'Turn Actions'),
        h('p', { class: 'help' }, 'Up to six actions. Include modifiers from archetypes or positions for relevant actions. In the Wilderness, name the square, e.g. “Gather C1 (Trees)”: ',
          h('a', { href: '#/wilds/w-referencing', text: 'how to reference a square' }), '. ',
          wikiLink('action-reference', 'See every action.')),
        actions),
      h('fieldset', null, h('legend', null, medal('tome', 'xs'), 'Notes'), listBox(F.get('notes'))));
  }

  /* ------------------------------------------------------------------ *
   * 5. Character sheet explained — image map with callouts
   * ------------------------------------------------------------------ */
  let callout = null;
  let calloutFor = null;
  let hideTimer = null;
  let cleanupPos = null;

  function ensureCallout() {
    if (callout) return callout;
    const arrow = h('div', { class: 'arrow' });
    const close = h('button', { class: 'x', type: 'button', 'aria-label': 'Close explanation' }, icon('close'));
    callout = h('div', { class: 'callout', role: 'dialog', 'aria-modal': 'false', hidden: true, 'aria-labelledby': 'callout-title' }, close, h('div', { class: 'callout-body' }), arrow);
    close.addEventListener('click', () => hideCallout(true));
    callout.addEventListener('mouseenter', () => clearTimeout(hideTimer));
    callout.addEventListener('mouseleave', () => scheduleHide());
    document.body.append(callout);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideCallout(true); });
    document.addEventListener('click', (e) => {
      if (!callout.hidden && !callout.contains(e.target) && !e.target.closest('.hs')) hideCallout();
    });
    window.addEventListener('resize', () => { if (calloutFor) position(calloutFor); });
    return callout;
  }
  function hsLinks(hs) {
    return h('div', { class: 'links' }, (hs.links || []).filter((x) => S.byId.has(x)).map((x) =>
      h('a', { class: 'tag', href: `#/wiki/${x}`, text: S.byId.get(x).title })));
  }
  function showCallout(btn, hs) {
    ensureCallout();
    clearTimeout(hideTimer);
    if (calloutFor && calloutFor !== btn) calloutFor.classList.remove('on');
    if (calloutFor !== btn || callout.hidden) btn._openedAt = Date.now();
    calloutFor = btn;
    btn.classList.add('on');
    btn.setAttribute('aria-expanded', 'true');
    const n = btn.dataset.n;
    callout.querySelector('.callout-body').replaceChildren(
      h('h4', { id: 'callout-title' }, h('span', { class: 'tag', text: n }), hs.title),
      h('p', { html: hs.text }),
      ...[hs.example ? h('div', { class: 'ex', html: `<strong>Worked example:</strong> ${hs.example}` }) : null,
        hs.turn ? h('div', { class: 'ex' }, h('strong', { text: 'On your turn: ' }), h('code', { text: hs.turn })) : null,
        h('div', { class: 'help', text: 'Read more in the wiki:' }), hsLinks(hs)].filter(Boolean));
    callout.hidden = false;
    position(btn);
    document.querySelectorAll('.sheet-index a.on').forEach((a) => a.classList.remove('on'));
    const idx = document.querySelector(`.sheet-index a[data-hs="${CSS.escape(hs.id)}"]`);
    if (idx) idx.classList.add('on');
  }
  function position(btn) {
    const FUI = window.FloatingUIDOM;
    const arrowEl = callout.querySelector('.arrow');
    if (cleanupPos) { cleanupPos(); cleanupPos = null; }
    if (!FUI) {
      const r = btn.getBoundingClientRect();
      callout.style.left = `${Math.max(8, Math.min(window.scrollX + r.left, window.scrollX + document.documentElement.clientWidth - callout.offsetWidth - 8))}px`;
      callout.style.top = `${window.scrollY + r.bottom + 10}px`;
      arrowEl.style.display = 'none';
      return;
    }
    const narrow = window.matchMedia('(max-width: 700px)').matches;
    const update = () => FUI.computePosition(btn, callout, {
      placement: narrow ? 'bottom' : 'right-start',
      strategy: 'absolute',
      middleware: [FUI.offset(12), FUI.flip({ fallbackPlacements: ['left-start', 'bottom', 'top'] }), FUI.shift({ padding: 10 }), FUI.arrow({ element: arrowEl })],
    }).then(({ x, y, placement, middlewareData }) => {
      Object.assign(callout.style, { left: `${x}px`, top: `${y}px` });
      if (narrow && !update.done) {
        update.done = true;
        const r = callout.getBoundingClientRect();
        if (r.bottom > window.innerHeight || r.top < 0) callout.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      const side = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' }[placement.split('-')[0]];
      const ad = middlewareData.arrow || {};
      Object.assign(arrowEl.style, {
        left: ad.x != null ? `${ad.x}px` : '', top: ad.y != null ? `${ad.y}px` : '', right: '', bottom: '', [side]: '-7px',
        borderLeft: side === 'left' || side === 'bottom' ? '1px solid var(--red)' : '0',
        borderTop: side === 'top' || side === 'left' ? '1px solid var(--red)' : '0',
        borderRight: side === 'right' || side === 'top' ? '1px solid var(--red)' : '0',
        borderBottom: side === 'bottom' || side === 'right' ? '1px solid var(--red)' : '0',
      });
    });
    cleanupPos = FUI.autoUpdate ? FUI.autoUpdate(btn, callout, update) : (update(), null);
  }
  function scheduleHide() { clearTimeout(hideTimer); hideTimer = setTimeout(() => hideCallout(), 260); }
  function hideCallout(returnFocus) {
    clearTimeout(hideTimer);
    if (cleanupPos) { cleanupPos(); cleanupPos = null; }
    if (callout) callout.hidden = true;
    if (calloutFor) {
      calloutFor.classList.remove('on');
      calloutFor.setAttribute('aria-expanded', 'false');
      if (returnFocus === true && document.contains(calloutFor)) calloutFor.focus();
    }
    calloutFor = null;
  }
  function showHotspot(id, scroll) {
    const btn = document.querySelector(`.hs[data-id="${CSS.escape(id)}"]`);
    const hs = allHotspots().find((x) => x.id === id);
    if (!btn || !hs) return;
    if (scroll) btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => { showCallout(btn, hs); btn.focus({ preventScroll: true }); }, scroll ? 380 : 0);
  }

  function renderSheet() {
    setTitle('5. Understanding your character sheet');
    const hsAll = S.sheet.hotspots;
    const num = new Map(hsAll.map((x, i) => [x.id, i + 1]));
    const index = h('aside', { class: 'panel sheet-index', 'aria-label': 'Sheet sections index' },
      h('h2', { class: 'm0', text: 'Index' }),
      S.sheet.pages.map((p) => [h('h3', { text: p.title }),
        h('ol', { style: null }, hsAll.filter((x) => x.page === p.page).map((x) =>
          h('li', null, h('a', { href: `#/sheet/${x.id}`, 'data-hs': x.id, text: x.title }))))]));
    // keep numbering continuous across the three ordered lists
    let counter = 0;
    index.querySelectorAll('ol').forEach((ol) => { ol.style.counterReset = `hs ${counter}`; counter += ol.children.length; });

    const showAll = h('input', { type: 'checkbox', id: 'hs-all' });
    const pages = S.sheet.pages.map((p) => {
      const fig = h('figure', { class: 'sheet-figure' },
        h('img', { src: p.src, width: p.w, height: p.h, alt: `${p.title} of a sample starting character sheet. Use the numbered buttons to explore each section.`, loading: p.page === 1 ? 'eager' : 'lazy', decoding: 'async' }));
      const items = hsAll.filter((x) => x.page === p.page);
      for (const x of items) {
        const n = num.get(x.id);
        const b = h('button', { type: 'button', class: 'hs', 'data-id': x.id, 'data-n': String(n), 'aria-label': `${n}. ${x.title}`, 'aria-expanded': 'false', 'aria-haspopup': 'dialog' },
          h('span', { class: 'pin', 'aria-hidden': 'true', text: String(n) }));
        const [l, t, w, hh] = x.rect;
        Object.assign(b.style, { left: `${l}%`, top: `${t}%`, width: `${w}%`, height: `${hh}%` });
        b.addEventListener('mouseenter', () => { if (window.matchMedia('(hover: hover)').matches) showCallout(b, x); });
        b.addEventListener('mouseleave', () => { if (window.matchMedia('(hover: hover)').matches) scheduleHide(); });
        b.addEventListener('focus', () => showCallout(b, x));
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          const justOpened = Date.now() - (b._openedAt || 0) < 400;
          if (calloutFor === b && callout && !callout.hidden && !justOpened) hideCallout(); else showCallout(b, x);
        });
        fig.append(b);
      }
      const list = h('ol', { class: 'breakdown' }, items.map((x) => h('li', { id: `bd-${x.id}` },
        h('div', null, h('h4', { text: x.title }), h('p', { html: x.text }),
          x.example ? h('div', { class: 'example', html: `<span>Worked example</span>${x.example}` }) : null,
          h('div', { class: 'links' }, hsLinks(x), h('a', { class: 'tag plain', href: `#/sheet/${x.id}`, text: 'Show on sheet' }))))));
      list.style.setProperty('--start', String(num.get(items[0].id) - 1));
      return h('section', { class: 'sheet-page panel', 'aria-labelledby': `pg-${p.page}` },
        h('h2', { id: `pg-${p.page}` }, medal(['helm', 'castle', 'pouch'][p.page - 1], 'sm'), p.title), fig,
        h('details', null, h('summary', { text: 'Read this page as a list' }), list));
    });
    const content = h('div', { class: 'sheet-content' },
      h('div', { class: 'sheet-tools' }, h('label', { for: 'hs-all' }, showAll, 'Highlight every section'),
        h('span', { class: 'muted', text: 'Hover over, tap or tab to a numbered area to see what it means.' })),
      pages);
    showAll.addEventListener('change', () => content.classList.toggle('show-all', showAll.checked));
    swap(pageHead('sheet'),
      h('p', { class: 'summary', text: 'After Starting your character, you will receive a document with sections that looks similar to the following, which breaks down all of the information you’ll need to start playing' }),
      h('div', { class: 'sheet-layout' }, index, content));
  }

  /* ------------------------------------------------------------------ *
   * 6. Base Calculator
   * Up to six bases (the first plus up to five more), each with its own
   * grid. Layouts live only in this browser (localStorage) or in a JSON
   * file the player saves. Export is generated by api.php?export=base,
   * which recalculates everything and stores nothing.
   * ------------------------------------------------------------------ */
  const BASE_KEY = 'cw-bases-v3';
  const OLD_BASE_KEY = 'cw-base-v2';
  const MAX_BASES = 6;              // the first base plus up to 5 more
  const CITY_MAX = 30;              // characters in a city name
  const WEAR_MAX = 999;
  const SAVE_TYPE = 'cw-bases';
  const SAVE_MAX_BYTES = 512 * 1024;
  const fill = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
  const B = { bases: [], customs: new Map(), cid: 1, uid: 1, kid: 1 };
  const bStart = () => S.base.cols * S.base.rows;
  const newBase = () => ({ key: B.kid++, name: '', size: bStart(), items: [], selected: null, moving: null });

  /* ---- Non-standard CW buildings (player-defined, shared by every base) ---- */
  const CRES = () => S.base.custom.resources.flatMap((g) => g.items);
  const bDef = (id) => S.bById.get(id) || B.customs.get(id);
  function cList(obj) {
    const out = [];
    for (const r of CRES()) { const q = obj && obj[r]; if (Number.isInteger(q) && q > 0) out.push({ r, q }); }
    return out;
  }
  /** Validates a raw non-standard building; returns { errors, clean }. Mirrors BaseCalculator::loadCustoms. */
  function cValidate(raw) {
    const L = S.base.custom;
    const e = {};
    const name = Clean.normalise(String(raw.name ?? ''), false);
    const txt = (k) => Clean.normalise(String(raw[k] ?? ''), false);
    const screen = (k, v) => {
      if (!v) return;
      const why = Clean.injection(v) || (Clean.profane(v) ? 'Please remove the offensive language.' : null);
      if (why) e[k] = why;
    };
    if (!name) e.name = 'Please give the building a name.';
    else if (name.length > L.maxName) e.name = `Please keep the name to ${L.maxName} characters or fewer.`;
    else screen('name', name);
    const special = txt('special');
    const specialCost = txt('specialCost');
    for (const [k, v] of [['special', special], ['specialCost', specialCost]]) {
      if (v.length > L.maxText) e[k] = `Please keep this to ${L.maxText} characters or fewer.`; else screen(k, v);
    }
    const num = (v) => (String(v ?? '').trim() === '' ? null : (/^\d{1,4}$/.test(String(v).trim()) ? Number(v) : NaN));
    const size = num(raw.size);
    if (!Number.isInteger(size) || size < 1 || size > L.maxSize) e.size = `Choose a size from 1 to ${L.maxSize} squares.`;
    const billets = num(raw.billets);
    if (billets !== null && (!Number.isInteger(billets) || billets > L.maxBillets)) e.billets = `Billets must be a whole number up to ${L.maxBillets}.`;
    const toughness = num(raw.toughness);
    if (toughness === null) e.toughness = 'Toughness is required.';
    else if (!Number.isInteger(toughness) || toughness < 1 || toughness > L.maxToughness) e.toughness = `Toughness must be a whole number from 1 to ${L.maxToughness}.`;
    const lists = {};
    for (const k of ['output', 'upkeep', 'repair']) {
      lists[k] = {};
      const src = raw[k] && typeof raw[k] === 'object' && !Array.isArray(raw[k]) ? raw[k] : {};
      for (const [r, q] of Object.entries(src)) {
        if (!CRES().includes(r)) continue;
        const n = num(q);
        if (n === null || n === 0) continue;
        if (!Number.isInteger(n) || n > L.maxQty) { e[k] = `Amounts must be whole numbers from 0 to ${L.maxQty}.`; break; }
        lists[k][r] = n;
      }
    }
    if (!e.repair && !Object.keys(lists.repair).length) e.repair = 'Repair cost is required: set at least one resource above zero.';
    return { errors: e, clean: { id: raw.id, name, size, billets: billets === null || Number.isNaN(billets) ? null : billets, toughness, special, specialCost, ...lists } };
  }
  function cToDef(c) {
    return { id: c.id, name: c.name, label: c.name, level: 'NS', squares: c.size, upkeep: cList(c.upkeep), output: cList(c.output), effects: [],
      special: c.special, specialCost: c.specialCost, billets: c.billets || 0, toughness: String(c.toughness), creation: '',
      repair: bFmt(cList(c.repair)), notes: 'Non-standard CW building (not from the rulebook).', wiki: '', choice: null, page: 0, custom: true, raw: c };
  }

  /** City name: up to 30 characters, screened like every other input. */
  function cityCheck(raw) {
    const v = Clean.normalise(String(raw ?? ''), false);
    if (v.length > CITY_MAX) return { v, err: `Please keep the city name to ${CITY_MAX} characters or fewer.` };
    if (!v) return { v, err: null };
    return { v, err: Clean.injection(v) || (Clean.profane(v) ? 'Please remove the offensive language.' : null) };
  }
  const wearOf = (v) => (Number.isInteger(v) && v >= 0 && v <= WEAR_MAX ? v : 0);

  /* ---- Grid helpers (all per base) ---- */
  function bOcc(bs, ignoreUid, look = bDef) {
    const occ = new Array(bs.size).fill(null);
    for (const it of bs.items) {
      if (it.uid === ignoreUid) continue;
      const n = look(it.id).squares;
      for (let k = 0; k < n; k++) occ[it.at + k] = it.uid;
    }
    return occ;
  }
  function bFits(at, n, occ) {
    if (at < 0 || at + n > occ.length) return false;
    for (let k = 0; k < n; k++) if (occ[at + k] !== null) return false;
    return true;
  }
  function bFirstFit(n, occ) {
    for (let i = 0; i + n <= occ.length; i++) if (bFits(i, n, occ)) return i;
    return -1;
  }
  const bItems = (list, choice) => list.map((x) => ({ r: x.r.replace('{choice}', choice || 'chosen'), q: x.q }));
  const bFmt = (list) => list.map((x) => (x.r === 'Signets' ? `${x.q}s` : `${x.q} ${x.r}`)).join(', ');
  const bLabel = (it) => { const b = bDef(it.id); return it.choice ? `${b.label} – ${it.choice}` : b.label; };
  const bOrdered = (bs) => bs.items.slice().sort((a, b) => a.at - b.at);
  const bAll = () => B.bases.flatMap((bs, bi) => bOrdered(bs).map((it) => ({ it, bi })));
  const baseTitle = (bs, bi) => `Base ${bi + 1}${bs.name ? ` – ${bs.name}` : ''}`;
  const bCount = () => B.bases.reduce((a, bs) => a + bs.items.length, 0);
  function bTotals(kind) {
    const t = new Map();
    for (const { it } of bAll()) {
      for (const x of bItems(bDef(it.id)[kind], it.choice)) t.set(x.r, (t.get(x.r) || 0) + x.q);
    }
    const rank = new Map(S.base.order.map((r, i) => [r, i]));
    return [...t.entries()].sort((a, b) => ((rank.get(a[0]) ?? 999) - (rank.get(b[0]) ?? 999)) || a[0].localeCompare(b[0]));
  }
  const rc = (i) => ({ row: Math.floor(i / S.base.cols) + 1, col: (i % S.base.cols) + 1 });

  /* ---- Saving and loading (browser storage and JSON files share one format) ---- */
  function bSerialize() {
    return {
      app: 'City and Wilds Info', type: SAVE_TYPE, version: 3, saved: new Date().toISOString(),
      bases: B.bases.map((bs) => ({
        name: bs.name, size: bs.size,
        buildings: bOrdered(bs).map((it) => ({ id: it.id, name: bLabel(it), at: it.at, choice: it.choice, wear: it.wear || 0 })),
      })),
      customs: [...B.customs.values()].map((d) => d.raw),
    };
  }
  /**
   * Rebuilds bases from saved data, checking every value. Anything that fails
   * a check is skipped and counted. Accepts the older single-base format too.
   */
  function bRestore(data) {
    const res = { bases: [], customs: new Map(), cid: 1, skipped: 0, buildings: 0, ok: false };
    if (!data || typeof data !== 'object' || Array.isArray(data)) return res;
    const rawBases = Array.isArray(data.bases) ? data.bases
      : (Array.isArray(data.items) ? [{ name: '', size: data.size, buildings: data.items }] : null);
    if (!rawBases || !rawBases.length) return res;
    const maxC = S.base.custom.maxCustom;
    const rawCustoms = Array.isArray(data.customs) ? data.customs : [];
    res.skipped += Math.max(0, rawCustoms.length - maxC);
    for (const raw of rawCustoms.slice(0, maxC)) {
      if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !/^custom-[1-9]\d{0,5}$/.test(raw.id) || res.customs.has(raw.id)) { res.skipped++; continue; }
      const { errors, clean } = cValidate(raw);
      if (Object.keys(errors).length) { res.skipped++; continue; }
      res.customs.set(clean.id, cToDef(clean));
      res.cid = Math.max(res.cid, Number(clean.id.slice(7)) + 1);
    }
    const look = (id) => S.bById.get(id) || res.customs.get(id);
    res.skipped += Math.max(0, rawBases.length - MAX_BASES);
    for (const rb of rawBases.slice(0, MAX_BASES)) {
      if (!rb || typeof rb !== 'object' || Array.isArray(rb)) { res.skipped++; continue; }
      const bs = newBase();
      const c = cityCheck(rb.name);
      if (c.err) res.skipped++; else bs.name = c.v;
      if (Number.isInteger(rb.size) && rb.size >= bStart() && rb.size <= S.base.maxSquares) bs.size = rb.size;
      const list = Array.isArray(rb.buildings) ? rb.buildings : (Array.isArray(rb.items) ? rb.items : []);
      res.skipped += Math.max(0, list.length - S.base.maxSquares);
      for (const it of list.slice(0, S.base.maxSquares)) {
        const b = it && typeof it === 'object' && typeof it.id === 'string' ? look(it.id) : null;
        if (!b || !Number.isInteger(it.at)) { res.skipped++; continue; }
        const choice = b.choice ? String(it.choice || '') : '';
        if (b.choice && !S.base.choices[b.choice].options.includes(choice)) { res.skipped++; continue; }
        if (!bFits(it.at, b.squares, bOcc(bs, null, look))) { res.skipped++; continue; }
        bs.items.push({ uid: B.uid++, id: b.id, at: it.at, choice, wear: wearOf(it.wear) });
        res.buildings++;
      }
      res.bases.push(bs);
    }
    res.ok = res.bases.length > 0;
    return res;
  }
  function bApply(r) {
    B.bases = r.bases; B.customs = r.customs; B.cid = r.cid;
  }
  function bReset() {
    B.bases = [newBase()]; B.customs = new Map(); B.cid = 1;
  }
  function bLoad() {
    const r = bRestore(store.get(BASE_KEY) || store.get(OLD_BASE_KEY));
    if (r.ok) bApply(r); else bReset();
  }
  function bSave() { store.set(BASE_KEY, bSerialize()); }

  /** A styled warning dialog. Resolves true if the player confirms. */
  function confirmBox(title, body, okText) {
    return new Promise((resolve) => {
      const ok = h('button', { type: 'button', class: 'btn danger' }, okText);
      const no = h('button', { type: 'button', class: 'btn ghost' }, 'Cancel');
      const dlg = h('dialog', { class: 'picker bconfirm', role: 'alertdialog', 'aria-labelledby': 'bc-h', 'aria-describedby': 'bc-d' },
        h('div', { class: 'pk-head' }, h('h2', { id: 'bc-h', class: 'm0' }, icon('warn', 'bc-icon'), title)),
        h('div', { class: 'bc-body', id: 'bc-d' }, body),
        h('div', { class: 'bc-actions' }, no, ok));
      document.body.append(dlg);
      let done = false;
      const finish = (v) => { if (done) return; done = true; if (dlg.open) dlg.close(); dlg.remove(); resolve(v); };
      ok.addEventListener('click', () => finish(true));
      no.addEventListener('click', () => finish(false));
      dlg.addEventListener('cancel', (e) => { e.preventDefault(); finish(false); });
      dlg.addEventListener('click', (e) => { if (e.target === dlg) finish(false); });
      if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
      no.focus();
    });
  }

  function renderBase() {
    setTitle('6. Base Calculator');
    bLoad();
    const basesWrap = h('div', { class: 'bbases' });
    const addBaseBox = h('div', { class: 'baddbase' });
    const upBox = h('section', { class: 'btotal', 'aria-labelledby': 'tu-h' });
    const outBox = h('section', { class: 'btotal', 'aria-labelledby': 'to-h' });
    const included = h('p', { class: 'bincluded muted' });
    const status = h('span', { class: 'status', role: 'status', 'aria-live': 'polite' });
    const dataStatus = h('p', { class: 'status bdata-status', role: 'status', 'aria-live': 'polite' });
    const exportBtn = h('button', { class: 'btn', type: 'button' }, icon('download'), 'Export my base');
    const customBtn = h('button', { class: 'btn ghost', type: 'button' }, icon('anvil'), 'Add non-standard CW Building');
    const clearBtn = h('button', { class: 'btn ghost', type: 'button' }, icon('erase'), 'Clear Data');
    const saveBtn = h('button', { class: 'btn ghost', type: 'button' }, icon('save'), 'Save Base(s) Data');
    const loadBtn = h('button', { class: 'btn ghost', type: 'button' }, icon('upload'), 'Load Base(s) Data');
    const fileIn = h('input', { type: 'file', accept: '.json,application/json', hidden: true, 'aria-hidden': 'true', tabindex: '-1' });

    const customForm = buildCustomForm();
    const picker = buildPicker();
    let boards = [];

    /** Rebuilds every base card (after adding, removing, clearing or loading bases). */
    function rebuild() {
      boards = B.bases.map((bs, bi) => makeBoard(bs, bi));
      fill(basesWrap, boards.map((b) => b.el));
      paintAll();
    }
    function paintAll() {
      boards.forEach((b) => b.paint());
      paintAddBase();
      paintTotals();
    }
    const boardOf = (bs) => boards.find((b) => b.bs === bs);

    function paintAddBase() {
      const extra = B.bases.length - 1;
      const left = MAX_BASES - B.bases.length;
      const add = h('button', { type: 'button', class: 'btn ghost', disabled: left === 0 || null }, icon('plus'), 'Add another base');
      add.addEventListener('click', addBase);
      fill(addBaseBox, add,
        h('span', { class: 'muted', text: left
          ? `You can add up to ${MAX_BASES - 1} more bases (${extra} added, ${left} left). Each new base starts as a 4×4 grid.`
          : `You have added the maximum of ${MAX_BASES - 1} more bases.` }));
    }
    function addBase() {
      if (B.bases.length >= MAX_BASES) { toast(`You can have up to ${MAX_BASES} bases.`, true); return; }
      B.bases.push(newBase()); bSave(); rebuild();
      const b = boards[boards.length - 1];
      b.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      b.focusName();
      toast(`Base ${B.bases.length} added.`);
    }
    async function removeBase(bs, bi) {
      const n = bs.items.length;
      const ok = await confirmBox(`Remove ${baseTitle(bs, bi)}?`,
        [h('p', { text: `This removes the base${n ? ` and the ${n} building${n === 1 ? '' : 's'} on it` : ''} from this page. Bases after it move up one place.` }),
          h('p', { class: 'muted', text: 'Your non-standard CW buildings are kept.' })], 'Remove base');
      if (!ok) return;
      B.bases = B.bases.filter((x) => x !== bs); bSave(); rebuild();
      toast(`${baseTitle(bs, bi)} removed.`);
    }

    function totalList(entries, empty) {
      if (!entries.length) return h('p', { class: 'muted', text: empty });
      return h('dl', { class: 'tlist' }, entries.map(([r, q]) => [h('dt', { text: r }), h('dd', { text: r === 'Signets' ? `${q}s` : String(q) })]));
    }
    function paintTotals() {
      const n = bCount();
      const nb = B.bases.length;
      const across = nb > 1 ? ` across ${nb} bases` : '';
      const up = bTotals('upkeep');
      fill(upBox, h('h2', { id: 'tu-h' }, medal('pouch', 'xs'), 'Total Upkeep Costs'),
        h('p', { class: 'tsub', text: n ? `Per Main Turn for ${n} building${n === 1 ? '' : 's'}${across}, paid base by base, left to right.` : 'Add buildings to a grid to see their upkeep.' }),
        totalList(up, 'No upkeep yet.'),
        up.some(([r]) => r === 'Textile') ? h('p', { class: 'muted', text: 'Textile = any of Wool, Linen or Silk.' }) : null);
      const all = bAll();
      const billets = all.reduce((a, { it }) => a + (bDef(it.id).billets || 0), 0);
      const effects = all.flatMap(({ it, bi }) => bDef(it.id).effects.map((e) => `${nb > 1 ? `Base ${bi + 1}, ` : ''}${bLabel(it)}: ${e}`));
      fill(outBox, h('h2', { id: 'to-h' }, medal('anvil', 'xs'), 'Total Output'),
        h('p', { class: 'tsub', text: n ? `Per Main Turn${across}, if every upkeep is paid. Special outputs are not included.` : 'Add buildings to a grid to see their output.' }),
        totalList(bTotals('output'), 'No output yet.'),
        billets ? h('p', { class: 'tnote' }, h('strong', { text: 'Billets: ' }), `up to ${billets} troops`) : null,
        effects.length ? h('ul', { class: 'teffects' }, effects.map((e) => h('li', { text: e }))) : null);
      included.textContent = nb > 1
        ? `Totals include all ${nb} bases: ${B.bases.map((bs, bi) => `${baseTitle(bs, bi)} (${bs.items.length} building${bs.items.length === 1 ? '' : 's'})`).join(', ')}.`
        : '';
      included.hidden = nb < 2;
    }

    /* ---- One base: city name, grid, expansion and details panel ---- */
    function makeBoard(bs, bi) {
      const grid = h('div', { class: 'bgrid', role: 'group' });
      const expand = h('div', { class: 'bexpand' });
      const panel = h('aside', { class: 'bpanel panel', 'aria-live': 'polite' });
      const banner = h('div', { class: 'bmove', hidden: true, role: 'status' });
      const head = h('div', { class: 'bhead' });
      const nameId = `bcity-${bs.key}`;
      const nameIn = h('input', { id: nameId, type: 'text', maxlength: String(CITY_MAX), value: bs.name, placeholder: 'e.g. Halgar', autocomplete: 'off', 'aria-describedby': `${nameId}-help` });
      const nameCount = h('span', { class: 'bcount', 'aria-hidden': 'true' });
      const nameErr = h('div', { class: 'err', role: 'alert' });
      const nameField = h('div', { class: 'field bcity-field' },
        h('label', { for: nameId, text: 'City name' }), nameIn,
        h('div', { class: 'help', id: `${nameId}-help` }, `Optional, up to ${CITY_MAX} characters. `, nameCount), nameErr);
      const addBtn = h('button', { class: 'btn small', type: 'button' }, icon('plus'), 'Add a building');
      const remBtn = B.bases.length > 1 ? h('button', { class: 'btn ghost small', type: 'button' }, icon('close'), 'Remove base') : null;
      const title = h('h2', { class: 'bcard-title m0' });
      const el = h('section', { class: 'bcard', 'aria-labelledby': `bt-${bs.key}` },
        h('div', { class: 'bcard-top panel' },
          h('div', { class: 'bcard-name' }, h('span', { class: 'bnum', id: `bt-${bs.key}`, text: `Base ${bi + 1}` }), title),
          nameField,
          h('div', { class: 'btn-row' }, addBtn, remBtn)),
        banner,
        h('div', { class: 'blayout' },
          h('div', { class: 'bboard panel' }, head, h('div', { class: 'bscroll' }, grid), expand),
          panel));

      function paintName() {
        title.textContent = bs.name || 'Unnamed city';
        title.classList.toggle('muted', !bs.name);
        head.textContent = bs.name ? `BASE ${bi + 1}: ${bs.name.toUpperCase()}` : (B.bases.length > 1 ? `BASE ${bi + 1}` : 'YOUR BASE');
        nameCount.textContent = `${nameIn.value.length}/${CITY_MAX}`;
      }
      nameIn.addEventListener('input', () => {
        const { v, err } = cityCheck(nameIn.value);
        nameErr.textContent = err || '';
        nameField.classList.toggle('has-err', !!err);
        if (!err) { bs.name = v; bSave(); paintTotals(); }
        paintName();
      });

      function paintGrid() {
        const occ = bOcc(bs);
        const cols = S.base.cols;
        grid.classList.toggle('moving', !!bs.moving);
        const movingOcc = bs.moving ? bOcc(bs, bs.moving) : null;
        const movingN = bs.moving ? bDef(bs.items.find((x) => x.uid === bs.moving).id).squares : 0;
        const nodes = [];
        for (let i = 0; i < occ.length; i++) {
          const { row, col } = rc(i);
          if (occ[i] === null) {
            const canMove = bs.moving && bFits(i, movingN, movingOcc);
            const cell = h('button', { type: 'button', class: 'bcell empty' + (canMove ? ' drop' : ''), 'data-i': String(i),
              'aria-label': bs.moving ? `Row ${row}, column ${col}: ${canMove ? 'move here' : 'not enough room'}` : `Row ${row}, column ${col}: Empty. Add a building here` },
            h('span', { class: 'bname', text: bs.moving && canMove ? 'Move here' : 'Empty' }));
            cell.style.gridRow = String(row); cell.style.gridColumn = String(col);
            nodes.push(cell);
            continue;
          }
          // a building segment starts here if the previous cell in this row has a different owner, or at column 1
          const uid = occ[i];
          if (col > 1 && occ[i - 1] === uid) continue;
          let span = 1;
          while (col - 1 + span < cols && occ[i + span] === uid) span++;
          const it = bs.items.find((x) => x.uid === uid);
          const b = bDef(it.id);
          const cont = it.at < i;
          const cell = h('button', { type: 'button', class: `bcell built lv-${b.level}${cont ? ' cont' : ''}${bs.selected === uid ? ' sel' : ''}${bs.moving === uid ? ' lifting' : ''}`,
            'data-uid': String(uid), 'aria-pressed': bs.selected === uid ? 'true' : 'false',
            'aria-label': `${bLabel(it)}${cont ? ' (continued)' : ''}${it.wear ? `, wear ${it.wear}` : ''}, row ${row}, column ${col}. Show details` },
          h('span', { class: 'bname', text: bLabel(it) + (cont ? ' (cont.)' : '') }),
          !cont && b.squares > 1 && span === b.squares ? h('span', { class: 'bsq', text: `${b.squares} squares` }) : null,
          !cont && it.wear ? h('span', { class: 'bwear', text: `Wear ${it.wear}` }) : null);
          cell.style.gridRow = String(row); cell.style.gridColumn = `${col} / span ${span}`;
          nodes.push(cell);
        }
        // "Add a square": the next square always goes below the left-most bottom square, filling rightwards (max 4 wide).
        if (bs.size < S.base.maxSquares) {
          const { row, col } = rc(bs.size);
          const slot = h('button', { type: 'button', class: 'bcell addsq', 'data-add': '1', 'aria-label': `Add a square to ${baseTitle(bs, bi)} at row ${row}, column ${col}` },
            h('span', { class: 'bplus', 'aria-hidden': 'true', text: '+' }), h('span', { class: 'bname', text: 'Add a square' }));
          slot.style.gridRow = String(row); slot.style.gridColumn = String(col);
          nodes.push(slot);
        }
        fill(grid, ...nodes);
        grid.setAttribute('aria-label', `${baseTitle(bs, bi)} grid, ${S.base.cols} squares wide, ${bs.size} squares in total`);
      }
      function paint() {
        paintName();
        paintGrid();
        paintExpand();
        paintPanel();
        banner.hidden = !bs.moving;
        if (bs.moving) {
          const it = bs.items.find((x) => x.uid === bs.moving);
          const cancel = h('button', { type: 'button', class: 'btn ghost small' }, 'Cancel move');
          cancel.addEventListener('click', () => { bs.moving = null; paint(); });
          fill(banner, h('strong', { text: `Moving ${bLabel(it)}: ` }), 'choose a highlighted empty square. ', cancel);
        }
      }
      function paintExpand() {
        const added = bs.size - bStart();
        const t = (added * (added + 1)) / 2;
        const addSq = h('button', { type: 'button', class: 'btn ghost small' }, icon('plus'), 'Add a square');
        const remSq = h('button', { type: 'button', class: 'btn ghost small', disabled: added === 0 || null }, icon('close'), 'Remove last square');
        addSq.disabled = bs.size >= S.base.maxSquares;
        addSq.addEventListener('click', addSquare);
        remSq.addEventListener('click', removeSquare);
        fill(expand,
          h('p', { class: 'bexp-info' }, h('strong', { text: `${bs.size} squares` }),
            added ? ` (${bStart()} starting + ${added} added). Expanding by ${added} square${added === 1 ? '' : 's'} costs ${t} influence point${t === 1 ? '' : 's'} and ${150 * t}s in total. ` : ' (the starting 4×4 base). ',
            h('a', { href: '#/wiki/expanding-your-base', text: 'How expanding works' })),
          h('div', { class: 'btn-row' }, addSq, remSq));
      }
      function addSquare() {
        if (bs.size >= S.base.maxSquares) { toast(`A base can have up to ${S.base.maxSquares} squares here.`, true); return; }
        const { row, col } = rc(bs.size);
        bs.size += 1; bSave(); paint();
        toast(`Square added to ${baseTitle(bs, bi)} at row ${row}, column ${col}.`);
        const c = grid.querySelector(`.bcell.empty[data-i="${bs.size - 1}"]`);
        if (c) c.focus();
      }
      function removeSquare() {
        if (bs.size <= bStart()) return;
        if (bOcc(bs)[bs.size - 1] !== null) { toast('The last square has a building on it. Move or remove that building first.', true); return; }
        bs.size -= 1; bs.moving = null; bSave(); paint();
        toast('Last square removed.');
      }
      function paintPanel() {
        const it = bs.items.find((x) => x.uid === bs.selected);
        if (!it) {
          fill(panel, h('h2', { class: 'm0', text: 'How to use' }),
            h('ol', { class: 'howto' },
              h('li', { text: 'Select an Empty square, or use “Add a building”.' }),
              h('li', { text: 'Pick a building. Buildings that need 2 squares fill the next square to the right, and can wrap onto the next row.' }),
              h('li', { text: 'Select a building to see its details, record its wear, move it or remove it.' }),
              h('li', { text: 'Not in the rulebook? Use “Add non-standard CW Building” to enter its stats yourself.' }),
              h('li', { text: 'Use “Save Base(s) Data” to keep a copy, and “Export my base” to download an Excel spreadsheet.' })),
            h('p', { class: 'muted' }, 'Each base begins as a 4×4 grid, as in the rules. Use “+ Add a square” to expand it: new squares go below the bottom-left square and fill to the right, four to a row. ',
              h('a', { href: '#/wiki/bases-and-buildings', text: 'How upkeep and outputs work' }), '.'));
          return;
        }
        const b = bDef(it.id);
        const { row, col } = rc(it.at);
        const rows = [['Base', baseTitle(bs, bi)], ['Level', b.level === 'R' ? 'Restricted (level 2)' : (b.level === 'NS' ? 'Non-standard' : b.level)], ['Squares', String(b.squares)], ['Grid position', `Row ${row}, column ${col}`],
          ['Upkeep', bFmt(bItems(b.upkeep, it.choice)) || 'None'], ['Output', [bFmt(bItems(b.output, it.choice)), ...b.effects].filter(Boolean).join('; ') || 'None'],
          ['Special output', b.special], ['Special costs', b.specialCost], ['Billets', b.billets ? `Up to ${b.billets}` : ''], ['Toughness', b.toughness], ['Creation cost', b.creation], ['Repair cost', b.repair]]
          .filter(([, v]) => v);

        // Wear: damage this building has taken, kept with the building.
        const wid = `wear-${bs.key}-${it.uid}`;
        const wearIn = h('input', { id: wid, type: 'number', inputmode: 'numeric', min: '0', max: String(WEAR_MAX), step: '1', value: String(it.wear || 0), 'aria-describedby': `${wid}-help` });
        const wearNote = h('div', { class: 'help', id: `${wid}-help` });
        const wearErr = h('div', { class: 'err', role: 'alert' });
        const wearBox = h('div', { class: 'field bwear-field' }, h('label', { for: wid, text: 'Wear' }), wearIn, wearNote, wearErr);
        const tough = parseInt(b.toughness, 10);
        const noteWear = () => {
          wearNote.textContent = Number.isInteger(tough) && it.wear >= tough
            ? `Wear has reached this building’s Toughness of ${tough}.`
            : `The wear this building has taken, from 0 to ${WEAR_MAX}.`;
          wearBox.classList.toggle('warn', Number.isInteger(tough) && it.wear >= tough);
        };
        noteWear();
        wearIn.addEventListener('input', () => {
          const s = wearIn.value.trim();
          const n = s === '' ? 0 : (/^\d{1,3}$/.test(s) ? Number(s) : NaN);
          if (!Number.isInteger(n) || n > WEAR_MAX) {
            wearErr.textContent = `Wear must be a whole number from 0 to ${WEAR_MAX}.`; wearBox.classList.add('has-err'); return;
          }
          wearErr.textContent = ''; wearBox.classList.remove('has-err');
          it.wear = n; bSave(); paintGrid(); noteWear();
        });

        const move = h('button', { type: 'button', class: 'btn small' }, 'Move');
        const remove = h('button', { type: 'button', class: 'btn ghost small' }, icon('close'), 'Remove');
        move.addEventListener('click', () => { bs.moving = it.uid; paint(); const d = grid.querySelector('.drop'); if (d) d.focus(); });
        remove.addEventListener('click', () => {
          bs.items = bs.items.filter((x) => x.uid !== it.uid); bs.selected = null; bs.moving = null; bSave(); paint(); paintTotals();
          toast(`${bLabel(it)} removed.`);
        });
        let edit = null;
        if (b.custom) {
          edit = h('button', { type: 'button', class: 'btn ghost small' }, 'Edit');
          edit.addEventListener('click', () => customForm.open(null, null, b));
        }
        fill(panel, h('h2', { class: 'm0', text: bLabel(it) }),
          b.custom ? h('span', { class: 'tag', text: 'Non-standard CW building' }) : null,
          b.notes && !b.custom ? h('p', { class: 'req', text: b.notes }) : null,
          h('dl', { class: 'statblock' }, rows.map(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })])),
          wearBox,
          h('div', { class: 'btn-row' }, move, edit, remove),
          b.custom ? h('p', { class: 'muted', text: 'Not from the rulebook: these stats were entered by you.' }) : h('p', { class: 'muted' }, wikiLink(b.wiki, `Rulebook p. ${b.page}: ${b.label}`)));
      }

      grid.addEventListener('click', (e) => {
        const cell = e.target.closest('.bcell');
        if (!cell) return;
        if (cell.dataset.add) { addSquare(); return; }
        if (cell.classList.contains('empty')) {
          const i = Number(cell.dataset.i);
          if (bs.moving) {
            const it = bs.items.find((x) => x.uid === bs.moving);
            if (bFits(i, bDef(it.id).squares, bOcc(bs, it.uid))) {
              it.at = i; bs.selected = it.uid; bs.moving = null; bSave(); paint(); paintTotals();
              const { row, col } = rc(i);
              toast(`${bLabel(it)} moved to row ${row}, column ${col}.`);
            } else toast('Not enough room there. Pick a highlighted square.', true);
            return;
          }
          picker.open(i, bs);
          return;
        }
        const uid = Number(cell.dataset.uid);
        if (bs.moving) bs.moving = null;
        bs.selected = bs.selected === uid ? null : uid;
        paint();
        const again = grid.querySelector(`[data-uid="${uid}"]`);
        if (again) again.focus();
        if (bs.selected && window.matchMedia('(max-width: 1020px)').matches) panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
      addBtn.addEventListener('click', () => picker.open(null, bs));
      if (remBtn) remBtn.addEventListener('click', () => removeBase(bs, bi));
      return {
        bs, el, paint, grid,
        focusName() { nameIn.focus({ preventScroll: true }); },
        cancelMove() { if (bs.moving) { bs.moving = null; paint(); } },
      };
    }

    document.addEventListener('keydown', function esc(e) {
      if (!document.contains(basesWrap)) { document.removeEventListener('keydown', esc); return; }
      if (e.key === 'Escape') boards.forEach((b) => b.cancelMove());
    });
    customBtn.addEventListener('click', () => customForm.open(null, null));

    /* ---- Clear / Save / Load ---- */
    clearBtn.addEventListener('click', async () => {
      const nb = B.bases.length;
      const n = bCount();
      const nc = B.customs.size;
      const ok = await confirmBox('Clear all base data?',
        [h('p', null, 'This clears the data for ', h('strong', { text: `all ${nb === 1 ? 'of your base' : `${nb} of your bases`}` }), ' on this page:'),
          h('ul', null,
            h('li', { text: `${n} building${n === 1 ? '' : 's'}, with their wear` }),
            h('li', { text: 'city names and any added squares' }),
            nb > 1 ? h('li', { text: `the ${nb - 1} extra base${nb - 1 === 1 ? '' : 's'}` }) : null,
            h('li', { text: `${nc} non-standard CW building${nc === 1 ? '' : 's'}` })),
          h('p', null, h('strong', { text: 'This cannot be undone. ' }), 'Use “Save Base(s) Data” first if you want to keep a copy.')],
        'Clear Data');
      if (!ok) return;
      bReset(); bSave(); rebuild();
      dataStatus.className = 'status bdata-status';
      dataStatus.textContent = '';
      toast('All base data cleared.');
    });

    saveBtn.addEventListener('click', async () => {
      const data = bSerialize();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const d = new Date();
      const pad = (x) => String(x).padStart(2, '0');
      const fname = `Cities-and-Wilds-Bases-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
      try {
        if (!(await saveBlob(blob, fname))) return;
      } catch (err) { toast('Sorry, the file could not be saved.', true); return; }
      const nb = B.bases.length;
      dataStatus.className = 'status good bdata-status';
      dataStatus.textContent = `Saved ${nb} base${nb === 1 ? '' : 's'}, ${bCount()} building${bCount() === 1 ? '' : 's'} and ${B.customs.size} non-standard CW building${B.customs.size === 1 ? '' : 's'} to ${fname}.`;
    });

    loadBtn.addEventListener('click', async () => {
      const ok = await confirmBox('Load base data?',
        [h('p', null, 'Loading a file will ', h('strong', { text: 'overwrite all of the data currently on this page' }),
          ': every base, city name, building, wear value and non-standard CW building.'),
          h('p', { text: 'Nothing changes until you choose a valid save file. Use “Save Base(s) Data” first if you want to keep what is here.' })],
        'Choose a file to load');
      if (ok) fileIn.click();
    });
    fileIn.addEventListener('change', async () => {
      const f = fileIn.files && fileIn.files[0];
      fileIn.value = '';
      if (!f) return;
      const fail = (msg) => { dataStatus.className = 'status bad bdata-status'; dataStatus.textContent = msg; toast(msg, true); };
      if (f.size > SAVE_MAX_BYTES) { fail('That file is too large to be a base save file.'); return; }
      let data;
      try { data = JSON.parse(await f.text()); } catch (err) { fail('That file could not be read. Please choose a .json file saved with “Save Base(s) Data”.'); return; }
      if (!data || typeof data !== 'object' || (data.type !== undefined && data.type !== SAVE_TYPE)) { fail('That file does not contain Cities and Wilds base data.'); return; }
      const r = bRestore(data);
      if (!r.ok) { fail('That file does not contain any Cities and Wilds bases.'); return; }
      bApply(r); bSave(); rebuild();
      const nb = r.bases.length;
      const nc = r.customs.size;
      const safeName = Clean.query(f.name, 80);
      dataStatus.className = `status ${r.skipped ? 'warn' : 'good'} bdata-status`;
      dataStatus.textContent = `Loaded ${nb} base${nb === 1 ? '' : 's'}, ${r.buildings} building${r.buildings === 1 ? '' : 's'} and ${nc} non-standard CW building${nc === 1 ? '' : 's'}${safeName ? ` from ${safeName}` : ''}.`
        + (r.skipped ? ` ${r.skipped} item${r.skipped === 1 ? '' : 's'} could not be loaded and ${r.skipped === 1 ? 'was' : 'were'} skipped.` : '');
      toast(`Loaded ${nb} base${nb === 1 ? '' : 's'}.`);
      basesWrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    exportBtn.addEventListener('click', async () => {
      if (!bCount()) { toast('Add at least one building before exporting.', true); return; }
      if (basesWrap.querySelector('.bcity-field.has-err')) { toast('Please fix the highlighted city name before exporting.', true); return; }
      exportBtn.disabled = true;
      status.className = 'status'; status.textContent = 'Preparing your spreadsheet…';
      try {
        const used = new Set(B.bases.flatMap((bs) => bs.items.map((x) => x.id)));
        const res = await requestFile('api.php?export=base', {
            bases: B.bases.map((bs) => ({ name: bs.name, size: bs.size, placements: bOrdered(bs).map(({ id, at, choice, wear }) => ({ id, at, choice, wear: wear || 0 })) })),
            customs: [...used].filter((id) => B.customs.has(id)).map((id) => {
              const c = B.customs.get(id).raw;
              return { id: c.id, name: c.name, size: c.size, billets: c.billets, toughness: c.toughness, special: c.special, specialCost: c.specialCost, output: c.output, upkeep: c.upkeep, repair: c.repair };
            }),
          }, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'CW-Base.xlsx');
        if (res.ok) {
          if (!(await saveBlob(res.blob, res.name))) { status.className = 'status'; status.textContent = 'Save cancelled.'; return; }
          status.className = 'status good'; status.textContent = B.bases.length > 1 ? `Your ${B.bases.length} bases have been exported to Excel.` : 'Your base has been exported to Excel.';
        } else {
          status.className = 'status bad'; status.textContent = res.message || 'Sorry, the export failed. Please try again.';
        }
      } catch (err) {
        status.className = 'status bad'; status.textContent = DESKTOP ? 'Sorry, the spreadsheet could not be created.' : 'Could not reach the server. Please check your connection and try again.';
      } finally { exportBtn.disabled = false; }
    });

    /** Puts a building in base `bs` (or the first base with room), returning [base, index] or null. */
    function findRoom(bs, squares, at) {
      if (bs) {
        const occ = bOcc(bs);
        const i = at === null ? bFirstFit(squares, occ) : at;
        return i !== -1 && bFits(i, squares, occ) ? [bs, i] : null;
      }
      for (const b of B.bases) {
        const i = bFirstFit(squares, bOcc(b));
        if (i !== -1) return [b, i];
      }
      return null;
    }
    function afterPlace(bs, it) {
      bs.selected = it.uid; bSave(); paintAll();
      const { row, col } = rc(it.at);
      toast(`${bLabel(it)} added to ${baseTitle(bs, B.bases.indexOf(bs))} at row ${row}, column ${col}.`);
      const bd = boardOf(bs);
      const c = bd && bd.grid.querySelector(`[data-uid="${it.uid}"]`);
      if (c) c.focus();
    }

    /* ---- "Add non-standard CW Building" form ---- */
    function buildCustomForm() {
      const L = S.base.custom;
      const dlg = h('dialog', { class: 'picker cform', 'aria-labelledby': 'cf-h' });
      const title = h('h2', { id: 'cf-h', class: 'm0', text: 'Add non-standard CW Building' });
      const close = h('button', { type: 'button', class: 'icon-btn pk-x', 'aria-label': 'Close' }, icon('close'));
      const alertBox = h('div', { class: 'form-alert', role: 'alert' });
      const where = h('p', { class: 'muted pk-where' });
      const form = h('form', { class: 'cf-body', novalidate: true, autocomplete: 'off' });
      let editing = null;
      let target = null;
      let targetBase = null;
      const field = (name, label, ctl, help, req) => h('div', { class: 'field', 'data-field': name },
        h('label', { for: `cf-${name}` }, label, req ? h('span', { class: 'req-star', 'aria-hidden': 'true', text: '*' }) : null),
        ctl, help ? h('div', { class: 'help', id: `cf-${name}-help`, text: help }) : null, h('div', { class: 'err', role: 'alert' }));
      const inp = (name, attrs) => h('input', { id: `cf-${name}`, name, 'aria-describedby': `cf-${name}-help`, ...attrs });
      const fName = inp('name', { type: 'text', maxlength: String(L.maxName), required: true, 'aria-required': 'true' });
      const fSize = inp('size', { type: 'number', inputmode: 'numeric', min: '1', max: String(L.maxSize), step: '1', value: '1', required: true, 'aria-required': 'true' });
      const fBillets = inp('billets', { type: 'number', inputmode: 'numeric', min: '0', max: String(L.maxBillets), step: '1', placeholder: '0' });
      const fSpecial = inp('special', { type: 'text', maxlength: String(L.maxText) });
      const fSpecialCost = inp('specialCost', { type: 'text', maxlength: String(L.maxText) });
      const fTough = inp('toughness', { type: 'number', inputmode: 'numeric', min: '1', max: String(L.maxToughness), step: '1', required: true, 'aria-required': 'true' });

      /** A list of every resource with a numeric counter (defaults to 0). */
      function counters(key, label, help, req) {
        const inputs = new Map();
        const groups = L.resources.map((g, gi) => {
          const count = h('span', { class: 'rc-count' });
          const det = h('details', { class: 'rc-group', open: gi < 2 || null }, h('summary', null, g.group, count));
          const grid = h('div', { class: 'rgrid' }, g.items.map((r) => {
            const id = `cf-${key}-${r.replace(/[^A-Za-z0-9]+/g, '-')}`;
            const box = h('input', { id, type: 'number', inputmode: 'numeric', min: '0', max: String(L.maxQty), step: '1', value: '0', 'aria-label': `${label}: ${r}` });
            const dec = h('button', { type: 'button', class: 'rc-btn', 'aria-label': `Less ${r}`, tabindex: '-1', text: '−' });
            const inc = h('button', { type: 'button', class: 'rc-btn', 'aria-label': `More ${r}`, tabindex: '-1', text: '+' });
            const step = (d) => { const v = Math.max(0, Math.min(L.maxQty, (parseInt(box.value, 10) || 0) + d)); box.value = String(v); box.dispatchEvent(new Event('input', { bubbles: true })); };
            dec.addEventListener('click', () => step(-1));
            inc.addEventListener('click', () => step(1));
            inputs.set(r, box);
            return h('div', { class: 'rrow' }, h('label', { for: id, text: r }), h('div', { class: 'rc' }, dec, box, inc));
          }));
          const refresh = () => {
            const n = g.items.filter((r) => (parseInt(inputs.get(r).value, 10) || 0) > 0).length;
            count.textContent = n ? ` · ${n} set` : '';
            grid.querySelectorAll('.rrow').forEach((row, i) => row.classList.toggle('on', (parseInt(inputs.get(g.items[i]).value, 10) || 0) > 0));
          };
          det.addEventListener('input', refresh);
          det._refresh = refresh;
          det.append(grid);
          return det;
        });
        const el = h('fieldset', { class: 'rc-set', 'data-field': key },
          h('legend', null, label, req ? h('span', { class: 'req-star', 'aria-hidden': 'true', text: '*' }) : null),
          h('p', { class: 'help', text: help }), groups, h('div', { class: 'err', role: 'alert' }));
        return {
          el,
          get() { const o = {}; for (const [r, b] of inputs) o[r] = b.value; return o; },
          set(obj) {
            for (const [r, b] of inputs) b.value = String((obj && obj[r]) || 0);
            groups.forEach((g, gi) => { g._refresh(); if (gi >= 2) g.open = !!g.querySelector('.rrow.on'); });
          },
        };
      }
      const cOut = counters('output', 'Output', 'What the building produces each Main Turn. Leave a resource at 0 if it is not produced.');
      const cUp = counters('upkeep', 'Upkeep', 'What the building costs to run each Main Turn. Leave a resource at 0 if it is not used.');
      const cRep = counters('repair', 'Repair', 'What it costs to repair the building. Set at least one resource.', true);
      const save = h('button', { type: 'submit', class: 'btn' }, icon('plus'), 'Save and place building');
      const cancel = h('button', { type: 'button', class: 'btn ghost' }, 'Cancel');
      form.append(
        h('div', { class: 'form-grid' },
          field('name', 'Name', fName, `The name to show on your base. Up to ${L.maxName} characters.`, true),
          field('size', 'Size', fSize, `How many squares the building takes up on your base (1 to ${L.maxSize}).`, true),
          field('billets', 'Billets', fBillets, `How many troops the building can hold. Optional, up to ${L.maxBillets}.`)),
        cOut.el,
        h('div', { class: 'form-grid' }, h('div', { class: 'field full', 'data-field': 'special' },
          h('label', { for: 'cf-special', text: 'Special Output' }), fSpecial,
          h('div', { class: 'help', id: 'cf-special-help', text: `The building's special output. Optional, up to ${L.maxText} characters.` }), h('div', { class: 'err', role: 'alert' }))),
        cUp.el,
        h('div', { class: 'form-grid' }, h('div', { class: 'field full', 'data-field': 'specialCost' },
          h('label', { for: 'cf-specialCost', text: 'Special Costs' }), fSpecialCost,
          h('div', { class: 'help', id: 'cf-specialCost-help', text: `The costs for the building's special output. Optional, up to ${L.maxText} characters.` }), h('div', { class: 'err', role: 'alert' })),
          field('toughness', 'Toughness', fTough, `The building's toughness rating (1 to ${L.maxToughness}).`, true)),
        cRep.el,
        h('div', { class: 'form-actions' }, save, cancel));
      dlg.append(h('div', { class: 'pk-head' }, title, close), where, h('div', { class: 'cf-scroll' }, alertBox, form));

      function showErrs(errs) {
        form.querySelectorAll('.has-err').forEach((x) => x.classList.remove('has-err'));
        form.querySelectorAll('.err').forEach((x) => { x.textContent = ''; });
        let first = null;
        for (const [k, m] of Object.entries(errs)) {
          const box = form.querySelector(`[data-field="${k}"]`);
          if (!box) continue;
          box.classList.add('has-err');
          box.querySelector(':scope > .err').textContent = m;
          first = first || box;
        }
        const n = Object.keys(errs).length;
        alertBox.textContent = n ? `Please check ${n === 1 ? 'the highlighted field' : `the ${n} highlighted fields`}.` : '';
        alertBox.classList.toggle('show', n > 0);
        if (first) {
          first.scrollIntoView({ behavior: 'smooth', block: 'center' });
          const c = first.querySelector('input');
          if (c) c.focus({ preventScroll: true });
        }
      }
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!editing && B.customs.size >= L.maxCustom) { showErrs({ name: `You can keep up to ${L.maxCustom} non-standard buildings. Delete one first.` }); return; }
        const raw = { id: editing ? editing.id : `custom-${B.cid}`, name: fName.value, size: fSize.value, billets: fBillets.value, toughness: fTough.value,
          special: fSpecial.value, specialCost: fSpecialCost.value, output: cOut.get(), upkeep: cUp.get(), repair: cRep.get() };
        const { errors, clean } = cValidate(raw);
        if (Object.keys(errors).length) { showErrs(errors); return; }
        const def = cToDef(clean);
        if (editing) {
          // every existing placement, on every base, must still fit with the new size
          for (const bs of B.bases) {
            const mine = bs.items.filter((x) => x.id === def.id).sort((a, b) => a.at - b.at);
            const occ = new Array(bs.size).fill(null);
            for (const it of bs.items) {
              if (it.id === def.id) continue;
              for (let k = 0; k < bDef(it.id).squares; k++) occ[it.at + k] = it.uid;
            }
            for (const it of mine) {
              if (!bFits(it.at, def.squares, occ)) { showErrs({ size: `${def.label} no longer fits on ${baseTitle(bs, B.bases.indexOf(bs))} at this size. Move or remove buildings first.` }); return; }
              for (let k = 0; k < def.squares; k++) occ[it.at + k] = it.uid;
            }
          }
          B.customs.set(def.id, def); bSave(); dlg.close(); paintAll();
          toast(`${def.label} updated.`);
          return;
        }
        const room = findRoom(targetBase, def.squares, target);
        if (!room) {
          showErrs({ size: target === null
            ? `There is no room ${targetBase ? 'on this base' : 'on any of your bases'} for ${def.squares} square${def.squares > 1 ? 's' : ''} in a row.`
            : `Not enough room here: it needs ${def.squares} empty square${def.squares > 1 ? 's' : ''} in a row from the chosen square.` });
          return;
        }
        B.cid += 1;
        B.customs.set(def.id, def);
        const [bs, at] = room;
        const it = { uid: B.uid++, id: def.id, at, choice: '', wear: 0 };
        bs.items.push(it);
        dlg.close();
        afterPlace(bs, it);
      });
      form.addEventListener('input', (e) => {
        const box = e.target.closest('[data-field]');
        if (box && box.classList.contains('has-err')) { box.classList.remove('has-err'); const er = box.querySelector(':scope > .err'); if (er) er.textContent = ''; }
        if (!form.querySelector('.has-err')) alertBox.classList.remove('show');
      });
      cancel.addEventListener('click', () => dlg.close());
      close.addEventListener('click', () => dlg.close());
      return {
        el: dlg,
        /** open(square, base) to add; open(null, null, def) to edit an existing building. */
        open(i, bs, def) {
          editing = def || null;
          target = def ? null : i;
          targetBase = def ? null : (bs || null);
          showErrs({});
          form.reset();
          const c = def ? def.raw : null;
          fName.value = c ? c.name : '';
          fSize.value = String(c ? c.size : 1);
          fBillets.value = c && c.billets ? String(c.billets) : '';
          fTough.value = c ? String(c.toughness) : '';
          fSpecial.value = c ? c.special : '';
          fSpecialCost.value = c ? c.specialCost : '';
          cOut.set(c && c.output); cUp.set(c && c.upkeep); cRep.set(c && c.repair);
          title.textContent = def ? `Edit ${def.label}` : 'Add non-standard CW Building';
          save.lastChild.nodeValue = def ? 'Save changes' : 'Save and place building';
          const bName = targetBase ? baseTitle(targetBase, B.bases.indexOf(targetBase)) : '';
          if (def) where.textContent = 'Changes apply to every copy of this building, on every base.';
          else if (i === null) where.textContent = targetBase ? `It will go in the first empty space that fits on ${bName}.` : 'It will go in the first empty space that fits, starting with Base 1.';
          else { const { row, col } = rc(i); where.textContent = `Placing on ${bName} at row ${row}, column ${col}.`; }
          if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
          fName.focus();
        },
      };
    }

    function buildPicker() {
      const dlg = h('dialog', { class: 'picker', 'aria-labelledby': 'pk-h' });
      const q = h('input', { type: 'search', placeholder: 'Search buildings…', 'aria-label': 'Search buildings', maxlength: '40', autocomplete: 'off' });
      const list = h('div', { class: 'pk-list' });
      const msg = h('p', { class: 'pk-msg', role: 'alert' });
      const where = h('p', { class: 'muted pk-where' });
      const chips = h('div', { class: 'chip-filter', role: 'group', 'aria-label': 'Filter by level' },
        [['all', 'All'], ['1', 'Level 1'], ['2', 'Level 2'], ['3', 'Level 3'], ['4', 'Level 4'], ['R', 'Restricted'], ['NS', 'Non-standard']].map(([v, t], i) =>
          h('button', { type: 'button', class: 'chip' + (i ? '' : ' on'), 'data-lv': v, text: t })));
      const close = h('button', { type: 'button', class: 'icon-btn pk-x', 'aria-label': 'Close' }, icon('close'));
      dlg.append(h('div', { class: 'pk-head' }, h('h2', { id: 'pk-h', class: 'm0', text: 'Choose a building' }), close), where,
        h('div', { class: 'search-box' }, icon('search'), q), chips, msg, list);
      let target = null;
      let targetBase = null;
      let level = 'all';
      const levelName = { 1: 'Level 1', 2: 'Level 2 (needs plans)', 3: 'Level 3 (needs plans and a Golden Keystone)', 4: 'Level 4 (needs plans and a Platinum Shard)', R: 'Restricted (plans need prerequisites)' };
      function place(b, choice) {
        const room = findRoom(targetBase, b.squares, target);
        if (!room) {
          msg.textContent = target === null
            ? `There is no room left on this base for ${b.label}. It needs ${b.squares} empty square${b.squares > 1 ? 's' : ''} in a row.`
            : `Not enough room here for ${b.label}: it needs ${b.squares} empty squares in a row from this square (it can wrap onto the next row).`;
          return;
        }
        const [bs, at] = room;
        const it = { uid: B.uid++, id: b.id, at, choice: choice || '', wear: 0 };
        bs.items.push(it);
        dlg.close();
        afterPlace(bs, it);
      }
      function draw() {
        const term = Clean.query(q.value, 40).toLowerCase();
        const groups = new Map();
        for (const b of S.base.buildings) {
          if (level !== 'all' && b.level !== level) continue;
          const text = `${b.label} ${b.name} ${bFmt(b.output)} ${b.effects.join(' ')} ${b.special}`.toLowerCase();
          if (term && !text.includes(term)) continue;
          if (!groups.has(b.level)) groups.set(b.level, []);
          groups.get(b.level).push(b);
        }
        const out = [];
        if (level === 'all' || level === 'NS') {
          const addNew = h('button', { type: 'button', class: 'btn ghost small' }, icon('anvil'), 'Add non-standard CW Building');
          addNew.addEventListener('click', () => { dlg.close(); customForm.open(target, targetBase); });
          const mine = [...B.customs.values()].filter((d) => !term || d.label.toLowerCase().includes(term));
          out.push(h('h3', { text: 'Non-standard CW buildings' }),
            h('p', { class: 'muted pk-ns' }, mine.length ? 'Buildings you have defined yourself. ' : 'Buildings that are not in the rulebook, defined by you. ', addNew));
          if (mine.length) {
            out.push(h('ul', { class: 'pk-items' }, mine.map((d) => {
              const btn = h('button', { type: 'button', class: 'pk-item ns' },
                h('span', { class: 'pk-name' }, h('strong', { text: d.label }), h('span', { class: 'tag', text: 'Non-standard' }), d.squares > 1 ? h('span', { class: 'tag', text: `${d.squares} squares` }) : null),
                h('span', { class: 'pk-meta' }, h('b', { text: 'Upkeep: ' }), bFmt(d.upkeep) || 'None'),
                h('span', { class: 'pk-meta' }, h('b', { text: 'Output: ' }), bFmt(d.output) || (d.special ? `Special output only (${d.special})` : 'None')));
              btn.addEventListener('click', () => { msg.textContent = ''; place(d, ''); });
              const ed = h('button', { type: 'button', class: 'btn ghost small', text: 'Edit' });
              ed.addEventListener('click', () => { dlg.close(); customForm.open(null, null, d); });
              const del = h('button', { type: 'button', class: 'btn ghost small', text: 'Delete' });
              del.addEventListener('click', async () => {
                const n = B.bases.reduce((a, bs) => a + bs.items.filter((x) => x.id === d.id).length, 0);
                const ok = await confirmBox(`Delete ${d.label}?`,
                  [h('p', { text: n ? `It will also be removed from your bases (${n} placed).` : 'It is not placed on any of your bases.' })], 'Delete building');
                if (!ok) return;
                for (const bs of B.bases) { bs.items = bs.items.filter((x) => x.id !== d.id); bs.selected = null; bs.moving = null; }
                B.customs.delete(d.id); bSave(); paintAll(); draw();
              });
              return h('li', { class: 'pk-ns-item' }, btn, h('div', { class: 'pk-ns-tools' }, ed, del));
            })));
          }
        }
        for (const [lv, bs] of groups) {
          out.push(h('h3', { text: levelName[lv] }));
          out.push(h('ul', { class: 'pk-items' }, bs.map((b) => {
            const btn = h('button', { type: 'button', class: 'pk-item' },
              h('span', { class: 'pk-name' }, h('strong', { text: b.label }), b.squares > 1 ? h('span', { class: 'tag', text: `${b.squares} squares` }) : null),
              h('span', { class: 'pk-meta' }, h('b', { text: 'Upkeep: ' }), bFmt(b.upkeep).replace('{choice}', 'chosen') || 'None'),
              h('span', { class: 'pk-meta' }, h('b', { text: 'Output: ' }), [bFmt(b.output).replace('{choice}', 'chosen'), ...b.effects].filter(Boolean).join('; ') || (b.special ? `Special output only (${b.special})` : 'None')),
              b.billets ? h('span', { class: 'pk-meta' }, h('b', { text: 'Billets: ' }), `up to ${b.billets}`) : null);
            const li = h('li', null, btn);
            btn.addEventListener('click', () => {
              msg.textContent = '';
              if (!b.choice) { place(b, ''); return; }
              // building needs a choice (colour / object) before it can be placed
              list.querySelectorAll('.pk-choice').forEach((x) => x.remove());
              const ch = S.base.choices[b.choice];
              const sel = h('select', { 'aria-label': ch.label }, h('option', { value: '', text: `${ch.label}…` }), ch.options.map((o) => h('option', { value: o, text: o })));
              const ok = h('button', { type: 'button', class: 'btn small' }, 'Place building');
              ok.addEventListener('click', () => {
                if (!ch.options.includes(sel.value)) { msg.textContent = `Please choose a ${ch.label.toLowerCase()} first.`; sel.focus(); return; }
                place(b, sel.value);
              });
              li.append(h('div', { class: 'pk-choice' }, h('label', { text: `${b.label} needs a ${ch.label.toLowerCase()}:` }), sel, ok));
              sel.focus();
            });
            return li;
          })));
        }
        fill(list, ...(out.length ? out : [h('p', { class: 'muted', text: 'No buildings match that search.' })]));
      }
      q.addEventListener('input', debounce(draw, 120));
      chips.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-lv]');
        if (!b) return;
        level = b.dataset.lv;
        chips.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        draw();
      });
      close.addEventListener('click', () => dlg.close());
      dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
      return {
        el: dlg,
        open(i, bs) {
          target = i;
          targetBase = bs;
          msg.textContent = '';
          const bName = baseTitle(bs, B.bases.indexOf(bs));
          if (i === null) where.textContent = `Adding to ${bName}. It will go in the first empty space that fits.`;
          else { const { row, col } = rc(i); where.textContent = `Placing on ${bName} at row ${row}, column ${col}.`; }
          draw();
          if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
          q.focus();
        },
      };
    }

    swap(pageHead('base'),
      h('p', { class: 'summary', text: 'The following is a visual calculator for your Base’s upkeep and output. Please choose your buildings and add them to the template provided. The upkeep and outputs will be calculated for you. This information is not captured by the site.' }),
      h('div', { class: 'btools panel' },
        h('h2', { class: 'm0 btitle', text: 'Cities and Wilds Base' }),
        h('div', { class: 'btn-row' }, customBtn),
        h('div', { class: 'bdata' },
          h('div', { class: 'btn-row', role: 'group', 'aria-label': 'Base data' }, clearBtn, saveBtn, loadBtn),
          h('p', { class: 'muted bdata-help', text: 'Your bases are kept in this browser. Save them to a file to keep a copy or move them to another device.' }),
          dataStatus, fileIn)),
      basesWrap,
      addBaseBox,
      h('div', { class: 'btotals' }, upBox, outBox),
      included,
      h('div', { class: 'form-actions bexport' }, exportBtn, status,
        h('span', { class: 'muted', text: 'Downloads an Excel spreadsheet with every base’s grid, the building list, and upkeep and output totals.' })),
      picker.el, customForm.el);
    rebuild();
  }

  /* ------------------------------------------------------------------ *
   * 7. The Wilds — example Wilderness maps with hotspot callouts
   * ------------------------------------------------------------------ */
  const allHotspots = () => [...((S.sheet && S.sheet.hotspots) || []), ...((S.wilds && S.wilds.maps.flatMap((m) => m.hotspots)) || []), ...((S.ocean && S.ocean.maps.flatMap((m) => m.hotspots)) || [])];

  function wildsFigure(m) {
    const fig = h('figure', { class: `sheet-figure wfig wfig-${m.id}` },
      h('img', { src: m.src, width: m.w, height: m.h, loading: m.id === 'basic' ? 'eager' : 'lazy', decoding: 'async',
        alt: `${m.title}. Use the buttons on each square to see what it means.` }));
    for (const x of m.hotspots) {
      const b = h('button', { type: 'button', class: `hs nopin${x.type === 'head' ? ' head' : ''}`, 'data-id': x.id, 'data-n': x.ref,
        'aria-label': x.type === 'head' ? x.title : `${x.ref}: ${x.title}`, 'aria-expanded': 'false', 'aria-haspopup': 'dialog' });
      const [l, t, w, hh] = x.rect;
      Object.assign(b.style, { left: `${l}%`, top: `${t}%`, width: `${w}%`, height: `${hh}%` });
      b.addEventListener('mouseenter', () => { if (window.matchMedia('(hover: hover)').matches) showCallout(b, x); });
      b.addEventListener('mouseleave', () => { if (window.matchMedia('(hover: hover)').matches) scheduleHide(); });
      b.addEventListener('focus', () => showCallout(b, x));
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const justOpened = Date.now() - (b._openedAt || 0) < 400;
        if (calloutFor === b && callout && !callout.hidden && !justOpened) hideCallout(); else showCallout(b, x);
      });
      fig.append(b);
    }
    if (m.id === 'basic') {
      // The 3×3 example image has no labels, so add the column numbers and row letters around it.
      const firstRow = m.hotspots.filter((x) => x.ref[0] === 'A');
      const firstCol = m.hotspots.filter((x) => x.ref.endsWith('1') && x.ref.length === 2);
      for (const x of firstRow) {
        const lab = h('span', { class: 'wlab wcol', 'aria-hidden': 'true', text: x.ref.slice(1) });
        lab.style.left = `${x.rect[0] + x.rect[2] / 2}%`;
        fig.append(lab);
      }
      for (const x of firstCol) {
        const lab = h('span', { class: 'wlab wrow', 'aria-hidden': 'true', text: x.ref[0] });
        lab.style.top = `${x.rect[1] + x.rect[3] / 2}%`;
        fig.append(lab);
      }
    }
    return fig;
  }
  function wildsList(m) {
    return h('details', null, h('summary', { text: 'List every square' }),
      h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' },
        h('thead', null, h('tr', null, h('th', { text: 'Square' }), h('th', { text: 'What it is' }), h('th', { text: 'Example action for your turn' }))),
        h('tbody', null, m.hotspots.filter((x) => x.type !== 'head').map((x) => h('tr', null,
          h('th', null, h('a', { href: `#/wilds/${x.id}`, text: x.ref })),
          h('td', { text: x.title }),
          h('td', { text: x.turn })))))));
  }

  function renderWilds() {
    setTitle('7. The Wilds');
    const [basic, full] = S.wilds.maps;
    const sec = (id, ic, title, ...body) => h('section', { class: 'panel wsec', id, 'aria-labelledby': `${id}-h` },
      h('h2', { id: `${id}-h` }, medal(ic, 'sm'), title), ...body);
    const W = (id, t) => h('a', { href: `#/wiki/${id}`, text: t || (S.byId.get(id) || {}).title || id });
    const actions = [
      ['Forage', 'F1', 'An Empty square', 'A small amount of basic materials, such as Wood or Unworked Stone, arriving next turn. Normally an unoccupied square can only be foraged once.'],
      ['Gather', 'C1', 'A Resource square, such as Trees or Stone', 'A large amount of that square’s resource. A hidden enemy or a trap may reduce the haul. Once per square per turn.'],
      ['Attack', 'A2', 'A Monster, camp, or level of a structure', 'Your party fights it using the combat rules; your character never fights. Red squares are monsters you can see clearly.'],
      ['Investigate', 'C4', 'Any square, especially a Mystery', 'Shows whether a mystery monster is hostile, a hostile monster’s power/toughness, or how many floors a structure has. The last square you investigate becomes the centre of your map next turn (Unless of course you choose to move again as per the above).'],
      ['Chart', 'D1', 'Anything interesting you want to come back to', 'Creates a tradeable chart of that square. Use Follow later to return, or send the chart to another player. You can hold as many charts as your vision score.'],
      ['Trade', 'B1', 'A friendly monster (often a merchant)', 'Opens a Buy/Sell table on your next turn, wherever you are. Investigate a mystery monster first to find out whether it is friendly.'],
    ];
    const content = h('div', { class: 'sheet-content' },
      sec('w-getting', 'compass', 'Heading out of the city',
        h('p', null, 'When you leave the City (the ', h('strong', { text: 'Enter Wilderness' }), ' action), your next status page reveals your ', h('strong', { text: 'Wilds map' }),
          ': the area of the Wilderness around you. Maps can also be sourced in other ways, such as Following a chart, clue or rumour, or a building output that reveals an area. See ', W('vision', 'Vision'), ' and ', W('wilderness-actions', 'Wilderness Actions'), ' in the Basic Rules.'),
        h('p', null, 'The size of the map depends on your ', h('strong', { text: 'vision' }), ' attribute. Vision starts at 3, so the default map is a 3×3 grid. Vision goes up by 1 for every 5 Scouts in your party (a Pathfinder counts as two Scouts), and the ', W('arch-outlander', 'Outlander'), ' archetype adds 1. A vision 6 map is a 6×6 grid: for example, 15 Scouts in your party.'),
        h('p', null, 'Each square shows a name (such as Trees, Stone or Orc Thug (1)) and a type underneath: ', h('strong', { text: 'Resource' }), ', ', h('strong', { text: 'Monster' }), ', ', h('strong', { text: 'Mystery' }), ' or ', h('strong', { text: 'Empty' }), '. The type tells you which actions make sense there.')),
      sec('w-basic', 'tree', 'Example: a vision 3 map',
        h('p', { class: 'muted', text: 'Hover over, tap or tab to any square to see what it is and what you could do with it.' }),
        wildsFigure(basic), wildsList(basic)),
      sec('w-full', 'lens', 'Example: a much larger vision 6 map',
        h('p', null, 'With vision 6 the same Wilderness shows far more: more resources, more monsters, and ', h('strong', { text: 'mysteries' }),
          ' (squares you can only learn about by investigating). Monsters shown in red with a name and level are ones you can see clearly; “Monster / Mystery” squares hold a creature you can’t yet identify.'),
        wildsFigure(full), wildsList(full)),
      sec('w-actions', 'swords', 'Wilderness Actions on your map',
        h('p', null, 'You have six actions each turn (see ', W('playing-the-game', 'Playing the Game'), '). The last square that you move to will become the centre of your map for the next turn. In the Wilderness most of them target one square of your map. Using the vision 6 example above:'),
        h('div', { class: 'wact-grid' }, actions.map(([a, ref, target, what]) => {
          const hs = full.hotspots.find((x) => x.ref === ref);
          return h('div', { class: 'wact' },
            h('h3', null, a, ' ', h('a', { class: 'tag', href: `#/wilds/${hs.id}`, text: ref })),
            h('p', { class: 'wact-target' }, h('strong', { text: 'Use on: ' }), target),
            h('p', { text: what }),
            h('p', { class: 'wact-ex' }, h('strong', { text: 'Write: ' }), h('code', { text: `${a} ${ref} (${hs.title.replace(/ \((resource|monster|mystery)\)$/, '')})` })));
        })),
        h('h3', { text: 'Actions that don’t need a square' }),
        h('ul', null,
          h('li', null, h('strong', { text: 'Follow' }), ' a clue, rumour or chart to a new map. This ends your turn, so make it your last action.'),
          h('li', null, h('strong', { text: 'Return to City' }), ' (Enter City) takes you and your party back to your base’s city, or another city you name.')),
        h('p', { class: 'muted' }, 'Watch the monsters: entering a monster’s vision range (shown on your status page) means it attacks you in the next hostile action phase. Your wear limit is your ', W('toughness', 'toughness'), '. Full details: ', W('wilderness-actions', 'Wilderness Actions'), ' and ', W('troops-and-combat', 'Troops and Combat'), '.')),
      sec('w-referencing', 'scroll', 'Referencing a square in your turn',
        h('p', null, 'Rows are ', h('strong', { text: 'lettered' }), ' from the top (A, B, C…) and columns are ', h('strong', { text: 'numbered' }),
          ' from the left (1, 2, 3…). A square’s reference is its row letter followed by its column number, so ', h('strong', { text: 'C4' }), ' is row C, column 4: the Wishing Well on the vision 6 map.'),
        h('div', { class: 'wref' },
          h('div', { class: 'wref-demo', 'aria-hidden': 'true' },
            h('span'), ['1', '2', '3', '4'].map((n) => h('span', { class: 'wh', text: n })),
            ['A', 'B', 'C'].flatMap((r) => [h('span', { class: 'wh', text: r }), ...['1', '2', '3', '4'].map((n) => h('span', { class: `wc${r + n === 'C4' ? ' on' : ''}`, text: r + n }))])),
          h('div', null,
            h('p', null, 'On the ', h('a', { href: '#/turn', text: 'turn submission form' }), ', write one action per line with the action, the square, and (as a check) what is in it:'),
            h('pre', { class: 'wcode', text: 'Action 1: Investigate C4 (Wishing Well)\nAction 2: Gather C1 (Trees)\nAction 3: Gather B2 (Trees)\nAction 4: Forage F1\nAction 5: Attack A2 (Orc Thug (1))\nAction 6: Chart D1 (Tree Ghoul (4))' }),
            h('p', { class: 'muted', text: 'Always use the map on your latest status page. Your map moves: the last square you investigate becomes the centre of next turn’s map, and Follow takes you to a new map, so a reference like C4 can point to a different square next turn.' })))));
    const index = h('aside', { class: 'panel sheet-index', 'aria-label': 'The Wilds contents' },
      h('h2', { class: 'm0', text: 'Contents' }),
      h('ol', { class: 'windex' }, [['w-getting', 'Heading out of the city'], ['w-basic', 'Example: vision 3 map'], ['w-full', 'Example: vision 6 map'],
        ['w-actions', 'Wilderness Actions on your map'], ['w-referencing', 'Referencing a square']].map(([id, t]) => h('li', null, h('a', { href: `#/wilds/${id}`, text: t })))));
    swap(pageHead('wilds'), h('div', { class: 'sheet-layout' }, index, content));
  }
  function wildsGo(id) {
    if (/^[wo]-[a-z]+$/.test(id)) { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    showHotspot(id, true);
  }

  /* ------------------------------------------------------------------ *
   * 8. The Ocean — example Ocean map with hotspot callouts
   * ------------------------------------------------------------------ */
  function renderOcean() {
    setTitle('8. The Ocean');
    const m = S.ocean.maps[0];
    const sec = (id, ic, title, ...body) => h('section', { class: 'panel wsec', id, 'aria-labelledby': `${id}-h` },
      h('h2', { id: `${id}-h` }, medal(ic, 'sm'), title), ...body);
    const W = (id, t) => h('a', { href: `#/wiki/${id}`, text: t || (S.byId.get(id) || {}).title || id });
    const hsLink = (id, t) => h('a', { class: 'tag', href: `#/ocean/ocean-${id}`, text: t });
    const actions = [
      ['Fish', '1', 'q1', 'Any quadrant (after Raiding any hostile in it)', 'A small amount of food. Each quadrant can be fished once. Some abilities increase the catch, or fish up something more than food.', 'Fish 1'],
      ['Dredge', '3', 'q3-wreck', 'Any quadrant, best of all a shipwreck', 'Rolls on the treasure table, once per quadrant. A quadrant with a shipwreck gives five rolls instead of one.', 'Dredge 3 (Shipwreck)'],
      ['Investigate', '2', 'q2-mystery', 'A mystery, such as the body on a plank', 'Just as in the Wilds, investigating a mystery reveals more about it. It may yield a reward or be a trap, so investigate at your own risk. Raid any hostile in the quadrant first.', 'Investigate 2 (Mystery – body on a plank)'],
      ['Raid', '3', 'q3-kraken', 'A ship or monster', 'Challenges it to sea combat and gives your first six orders. It does not end your turn. You must Raid any hostile before interacting with its quadrant, but you don’t have to defeat it.', 'Raid 3 (Kraken)'],
      ['Dock', '', 'ship', 'A port (not shown on the map)', 'Sends some or all of the ship’s inventory home for 100s plus 1s per type of item, or collects goods from your base. Dock then Anchor to get a Buy/Sell table next turn. Once per turn.', 'Dock – send 5 Food and the treasure home'],
      ['Anchor', '', 'ship', 'Your ship', 'Holds your position so the map does not change next turn. You can still act on this map this turn. Ending a turn in sea combat also keeps the map.', 'Anchor'],
      ['Board', '', 'vets', 'An enemy ship you have defeated', 'Your party fights its crew with the normal combat rules, but you take no wear if your party loses. Winning brings high rewards. Or let it sink and Dredge the wreck.', 'Board 2 (defeated ship)'],
    ];
    const content = h('div', { class: 'sheet-content' },
      sec('o-boat', 'anchor', 'Getting a ship and crew',
        h('p', null, 'You can’t go to sea without a ship. Ships are built in your ', W('bases-and-buildings', 'base'), ', which must be in a ', h('strong', { text: 'coastal city' }), ' (some cities on large rivers count as coastal).'),
        h('ul', null,
          h('li', null, h('strong', { text: 'Build a ship: ' }), 'a ', W('bld-shipyard', 'Shipyard'), '’s special output makes a ', W('ship-sloop', 'Sloop'), ' (100s, 10 Timber, 5 Textiles). Upgrade it to a ', W('bld-shipyard-2', 'Shipyard 2'), ' to make a ', W('ship-schooner', 'Schooner'), '. Bigger ships are listed in the ', W('ships', 'Ships Catalogue'), '.'),
          h('li', null, h('strong', { text: 'Berth and repair it: ' }), 'you need a ', W('bld-dock', 'Dock'), ' to build and berth your ship, and its special output repairs ships. You can have only one active ship on the Ocean at a time, but can berth more with enough Docks.'),
          h('li', null, h('strong', { text: 'Raise a crew: ' }), 'every ship has a crew requirement, met by ', h('strong', { text: 'sailors' }), '. A ', W('bld-maritime-outpost', 'Maritime Outpost'), ' makes 15 Sailors at a time (100s, 15 Steel, 15 Clothing); a ', W('bld-maritime-outpost-2', 'Maritime Outpost 2'), ' makes Able Sailors. Naval troops can also be hired as sellswords from the ', W('hiring-sellswords', 'Hiring Hall'), '. Some sailors count double or more, such as a ', W('troop-midshipman', 'Midshipman'), ' (2) or a Lieutenant (4).'),
          h('li', null, h('strong', { text: 'Old CCs: ' }), 'a “Master of a Ship” Yellow Card CC can be handed in for the creation cost materials of a Schooner (', W('yellow-card-ccs', 'Appendix 1'), ').')),
        h('p', null, 'When you are ready, take the ', h('strong', { text: 'Enter Ocean' }), ' action in the City (this ends your turn). Declare what you are taking: it becomes your ', h('strong', { text: 'ship’s inventory' }),
          ', and anything you find at sea is added to it. Choose your party as in the Wilderness, within the ship’s maximum capacity and with enough sailors for its crew requirement. If your crew falls below half its requirement at sea, you return to base. Read more: ', W('ocean', 'The Ocean'), ' and ', W('ships-and-sailors', 'Ships and Sailors'), '.')),
      sec('o-map', 'ship', 'Example: your Ocean map',
        h('p', null, 'At sea your map is ', h('strong', { text: 'four quadrants' }), ', numbered 1 to 4, with your ship in the centre. Quadrant 1 is always front-left of your prow, then 2 front-right, 3 back-left and 4 back-right. The map changes automatically every turn unless you Anchor or finish your turn in sea combat.'),
        h('p', { class: 'muted', text: 'Hover over, tap or tab to any part of the map, ship or crew panel to see what it means.' }),
        wildsFigure(m), wildsList(m)),
      sec('o-actions', 'compass', 'Ocean Actions',
        h('p', null, 'You still have six actions each turn. At sea, Fish, Dredge, Investigate and Raid target a ', h('strong', { text: 'quadrant' }), '. Using the example map above:'),
        h('div', { class: 'wact-grid' }, actions.map(([a, q, hid, target, what, ex]) => h('div', { class: 'wact' },
          h('h3', null, a, ' ', q ? hsLink(hid, `Quadrant ${q}`) : hsLink(hid, 'See map')),
          h('p', { class: 'wact-target' }, h('strong', { text: 'Use on: ' }), target),
          h('p', { text: what }),
          h('p', { class: 'wact-ex' }, h('strong', { text: 'Write: ' }), h('code', { text: ex }))))),
        h('p', { class: 'muted' }, 'Full details: ', W('ocean-actions', 'Ocean Actions'), '.')),
      sec('o-combat', 'swords', 'Sea combat, wind and orders',
        h('p', null, 'When you Raid, or are attacked in the hostile action phase, you give ', h('strong', { text: 'six orders' }), ' in any combination. The enemy gives six too, and they all resolve at the same time in the next hostile action phase:'),
        h('ul', null,
          h('li', null, h('strong', { text: 'Attack [x]' }), ': if the enemy is in your combat quadrant [x], deal your weaponry’s wear to that side. A Sloop’s Ballistas cover quadrants 1 and 2.'),
          h('li', null, h('strong', { text: 'Move' }), ': move forward. ', h('strong', { text: 'Move and Escape' }), ' leaves combat if the wind is with you and the enemy is out of range.'),
          h('li', null, h('strong', { text: 'Turn to Port / Turn to Starboard' }), ': turn 90 degrees left or right.')),
        h('p', null, 'In the example, the Kraken is in quadrant 3, behind your guns. ', h('strong', { text: 'Turn to Port' }),
          ' points your prow west: the Kraken is then front-left, in your quadrant 1, where your port Ballista can hit it, and you face the way the wind blows, so it is with you for a later escape. The Kraken gives its own orders too, so it may not stay put.'),
        h('p', null, 'Your ship is defeated when two ', h('strong', { text: 'adjacent' }), ' quadrants take wear equal to their toughness; a sea monster is defeated when any two of its quadrants do. Defeat an enemy ship and you can Board it. Read more: ', W('sea-combat', 'Sea Combat and Wind'), ' and ', W('ship-weaponry', 'Ship Weaponry'), '.')),
      sec('o-turn', 'scroll', 'Writing your Ocean turn',
        h('p', null, 'Refer to a quadrant by its ', h('strong', { text: 'number' }), ' (1 to 4), and add what is in it as a check. For a Raid, list your six orders with it. On the ', h('a', { href: '#/turn', text: 'turn submission form' }), ' that might look like this:'),
        h('pre', { class: 'wcode', text: 'Action 1: Raid 3 (Kraken) – orders: Turn to Port, Attack 1, Attack 1, Attack 1, Attack 1, Attack 1\nAction 2: Dredge 3 (Shipwreck)\nAction 3: Fish 1\nAction 4: Dredge 4\nAction 5: Investigate 2 (Mystery – body on a plank)\nAction 6: Dock – send the treasure home' }),
        h('p', { class: 'muted', text: 'Always use the map on your latest status page. The quadrants change every turn unless you Anchor or finish your turn in sea combat, so “quadrant 3” can hold something different next turn.' })));
    const index = h('aside', { class: 'panel sheet-index', 'aria-label': 'The Ocean contents' },
      h('h2', { class: 'm0', text: 'Contents' }),
      h('ol', { class: 'windex' }, [['o-boat', 'Getting a ship and crew'], ['o-map', 'Example: your Ocean map'], ['o-actions', 'Ocean Actions'],
        ['o-combat', 'Sea combat, wind and orders'], ['o-turn', 'Writing your Ocean turn']].map(([id, t]) => h('li', null, h('a', { href: `#/ocean/${id}`, text: t })))));
    swap(pageHead('ocean'), h('div', { class: 'sheet-layout' }, index, content));
  }

  /* ------------------------------------------------------------------ *
   * Boot
   * ------------------------------------------------------------------ */
  function initNav() {
    const tog = document.querySelector('.nav-toggle');
    const nav = document.getElementById('site-nav');
    if (tog && nav) {
      tog.addEventListener('click', () => {
        const o = nav.classList.toggle('open');
        tog.setAttribute('aria-expanded', o ? 'true' : 'false');
      });
    }
  }
  async function boot() {
    initNav();
    try {
      await load();
    } catch (e) {
      main.replaceChildren(h('div', { class: 'panel' }, h('h1', { text: 'The scrolls could not be loaded' }),
        h('p', { text: 'Please check that the /data folder was uploaded, then reload the page.' })));
      return;
    }
    window.addEventListener('hashchange', router);
    router();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
