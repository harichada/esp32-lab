/* The Examples dialog: one browser for every example, used by the home page, the header button and the
 * start screen. It lists, filters and previews; opening a circuit goes through app.cmd.loadExample, so
 * read-only-then-copy, the guest allow-list and sign-in behave exactly as they do everywhere else. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const doc = root.document;
  const M = root.ExamplesModel;
  if (!doc || !M) return;

  const BOARD_KEY = 'esp32lab.exBoard';
  const BLANK = 'blank';
  /** Layers that open on top of the dialog and own the focus while they do: sign-in, other modals, toasts. */
  const ABOVE = '#authDlg, .auth-dlg, .toast';
  const LOAD_FAIL = 'Examples could not be loaded. Close this window and try again.';
  const OPEN_FAIL = 'Could not open this example. Your current circuit is unchanged; try again.';
  const EMPTY = 'No examples match. Try another search, experience level, or board.';

  /** @typedef {ReturnType<typeof M.row>} Row */
  /** @type {HTMLElement | null} */ let dlg = null;
  /** @type {HTMLElement | null} */ let opener = null;
  /** @type {{ board?: string, hint?: string, tone?: string, opened?: (key: string) => void }} */ let opts = {};
  /** Boards whose "Blank" row is made here because the example list has none for them. @type {Set<string>} */ const madeBlank = new Set();
  /** @type {Row[]} */ let rows = [];
  /** @type {Map<string, any>} */ const projects = new Map();
  /** @type {any} */ let watcher = null;
  /** Each board's rows, built once per load of the list. @type {Map<string, Row[]>} */ const byBoard = new Map();
  /** Each board's drawing for its card. @type {Map<string, string>} */ const arts = new Map();
  let board = 'esp32', level = 'all', query = '', busy = false, token = 0;
  /** True while a chosen circuit is loading: it cannot be cancelled, so the dialog waits for it. */ let opening = false;

  /** @param {any} s */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
  /** @param {string} sel */
  const $ = (sel) => /** @type {HTMLElement | null} */ (dlg ? dlg.querySelector(sel) : null);
  const box = () => (root.clStorage && root.clStorage.local ? root.clStorage.local : null);
  /** @param {string} key */
  function stored(key) { try { const b = box(); return b ? String(b.getItem(key) || '') : ''; } catch (e) { return ''; } }
  /** @param {string} key @param {string} value */
  function remember(key, value) { try { const b = box(); if (b) b.setItem(key, value); } catch (e) { /* the choice is a convenience */ } }
  const boards = () => { const B = root.Boards; try { return (B && B.available && B.available()) || ['esp32']; } catch (e) { return ['esp32']; } };
  /** @param {string} id */
  const boardTitle = (id) => { const B = root.Boards; return (B && B.INFO && B.INFO[id] && B.INFO[id].title) || id; };
  /** The editor is dark unless its theme is set to light. */
  const editorTone = () => (doc.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
  /** @param {string} key */
  const locked = (key) => !!(root.GuestParts && root.GuestParts.exampleLocked && root.GuestParts.exampleLocked(key));

  /** The example's project, built once per opening of the dialog; null when it cannot be built. @param {string} key */
  function projectOf(key) {
    if (projects.has(key)) return projects.get(key);
    let proj = null;
    try { const EX = root.Examples && root.Examples.EX; proj = EX && Object.prototype.hasOwnProperty.call(EX, key) ? EX[key]() : null; } catch (e) { proj = null; }
    projects.set(key, proj);
    return proj;
  }
  /** A blank project for a board that has no "Blank" entry in the example list. @param {string} id */
  function blankOf(id) {
    const at = BLANK + '@' + id;
    if (projects.has(at)) return projects.get(at);
    let proj = null;
    try { proj = root.Examples && root.Examples.newBlank ? root.Examples.newBlank(id) : null; } catch (e) { proj = null; }
    projects.set(at, proj);
    return proj;
  }
  /** Every example of one board in level order, then the board's "Blank" row (level "Start"). @param {string} id @returns {Row[]} */
  function rowsFor(id) {
    const B = root.Boards;
    /** @type {any[]} */ let groups = [];
    try { groups = (B && B.grouped && B.grouped(id)) || []; } catch (e) { groups = []; }
    /** @type {Row[]} */ const out = [], start = [];
    for (const g of groups) {
      const into = g.level === M.START ? start : out;
      if (g.level !== M.START && M.LEVELS.indexOf(g.level) < 1) continue;
      for (const it of g.items) into.push(M.row({ key: it.key, name: it.name, level: g.level }, projectOf(it.key), locked(it.key)));
    }
    madeBlank.delete(id);
    if (!start.length) {
      const proj = blankOf(id);
      if (proj) { madeBlank.add(id); start.push(M.row({ key: BLANK, name: 'Blank', level: M.START }, proj, false)); }
    }
    return out.concat(start);
  }
  /** @param {string} id @returns {Row[]} */
  function cached(id) {
    let list = byBoard.get(id);
    if (!list) { list = busy ? [] : rowsFor(id); if (!busy) byBoard.set(id, list); }
    return list;
  }
  /** The project a row previews. @param {string} key */
  const previewOf = (key) => (key === BLANK && madeBlank.has(board) ? blankOf(board) : projectOf(key));

  // ---------------- markup ----------------
  function shell() {
    return '<div class="exb-box" role="dialog" aria-modal="true" aria-labelledby="exbTitle" aria-describedby="exbIntro">' +
      '<div class="exb-head"><h2 id="exbTitle">Examples</h2>' +
      '<button type="button" class="exb-close" data-exb="close" aria-label="Close examples"><span aria-hidden="true">×</span></button></div>' +
      '<div class="exb-scroll" id="exbScroll">' +
      '<p class="exb-intro" id="exbIntro">Open a circuit to explore it. Editing makes your own copy.</p>' +
      '<p class="exb-pick" id="exbPick">Choose your board</p>' +
      '<div class="exb-tabs" id="exbTabs" role="tablist" aria-label="Example boards"></div>' +
      '<div class="exb-search"><label for="exbSearch">Search examples</label>' +
      '<input type="search" id="exbSearch" placeholder="Circuit name or component" autocomplete="off" spellcheck="false" enterkeyhint="search"></div>' +
      '<p class="exb-status" id="exbStatus" role="status"></p><p class="exb-alert" id="exbAlert" role="alert"></p>' +
      '<div class="exb-tools"><p class="exb-board" id="exbBoard"></p>' +
      '<div class="exb-levels" id="exbLevels" role="group" aria-label="Experience level"></div>' +
      '<p class="exb-count" id="exbCount" aria-live="polite"></p></div>' +
      '<div class="exb-panel" id="exbPanel" role="tabpanel" tabindex="-1">' +
      '<table class="exb-table"><thead><tr><th scope="col">Circuit preview</th><th scope="col">Example</th><th scope="col">Level</th></tr></thead>' +
      '<tbody id="exbRows"></tbody></table>' +
      '<p class="exb-empty" id="exbEmpty" role="status" hidden></p></div></div></div>';
  }
  /** The home's board drawing, made once per load of the list; nothing when it cannot be drawn. @param {string} id */
  function artOf(id) {
    let svg = arts.get(id);
    if (svg === undefined) {
      const B = root.Boards;
      try { svg = String((B && B.art && B.art(id)) || ''); } catch (e) { svg = ''; }
      arts.set(id, svg);
    }
    return svg;
  }
  /** One card per board: its drawing, its name, and how its examples run and how many there are. */
  function tabsHtml() {
    return boards().map((/** @type {string} */ id) => {
      const on = id === board, list = cached(id), runs = busy ? '' : M.boardRuntime(list);
      const meta = busy ? '' : (runs ? '<span class="exb-card-run">' + esc(runs) + ' · </span>' : '') + '<span class="exb-n">' + esc(M.examplesLine(list.length)) + '</span>';
      return '<button type="button" class="exb-card" role="tab" id="exbTab-' + esc(id) + '" data-exb="board" data-board="' + esc(id) + '" aria-selected="' + on + '" aria-controls="exbPanel" tabindex="' + (on ? '0' : '-1') + '">' +
        '<span class="exb-card-art" aria-hidden="true">' + artOf(id) + '</span>' +
        '<span class="exb-card-copy"><strong>' + esc(boardTitle(id)) + '</strong><span class="exb-card-meta">' + meta + '</span></span></button>';
    }).join('');
  }
  function levelsHtml() {
    return M.LEVELS.map((/** @type {string} */ l) =>
      '<button type="button" data-exb="level" data-level="' + esc(l) + '" aria-pressed="' + (l === level) + '">' + esc(M.levelLabel(l)) + '</button>').join('');
  }
  /** @param {Row} r */
  function rowHtml(r) {
    const verb = r.locked ? 'Sign in to open' : 'Open circuit';
    return '<tr data-key="' + esc(r.key) + '"><td class="exb-cell-pic">' +
      '<button type="button" class="exb-open" data-exb="open" data-key="' + esc(r.key) + '" aria-label="' + esc(verb + ': ' + r.name) + '">' +
      '<span class="exb-well" data-well="' + esc(r.key) + '"><span class="exb-wait">Loading preview…</span></span>' +
      '<span class="exb-go">' + verb + ' <span aria-hidden="true">→</span></span></button></td>' +
      '<td class="exb-cell-text"><strong class="exb-name">' + esc(r.name) + '</strong>' +
      (r.notes ? '<p class="exb-notes">' + esc(r.notes) + '</p>' : '') +
      (r.runtime ? '<p class="exb-meta">' + esc(r.runtime) + '</p>' : '') +
      (r.counts ? '<p class="exb-meta">' + esc(r.counts) + '</p>' : '') + '</td>' +
      '<td class="exb-cell-level"><span class="exb-tag">' + esc(r.level) + '</span>' +
      (r.locked ? '<span class="exb-lock">Sign in required</span>' : '') + '</td></tr>';
  }

  // ---------------- painting ----------------
  /** @param {string} text */
  function say(text) { const el = $('#exbStatus'); if (el) el.textContent = text; }
  /** @param {string} text */
  function alertWith(text) { const el = $('#exbAlert'); if (el) el.textContent = text; }
  function paintLevels() {
    const levels = $('#exbLevels');
    if (levels) levels.innerHTML = levelsHtml();
  }
  /** The board cards, the board's name in the sticky bar, and the level filters. */
  function paintTools() {
    const tabs = $('#exbTabs'), panel = $('#exbPanel'), name = $('#exbBoard');
    if (tabs) tabs.innerHTML = tabsHtml();
    if (name) name.textContent = boardTitle(board);
    if (panel) panel.setAttribute('aria-labelledby', 'exbTab-' + board);
    paintLevels();
  }
  function paintRows() {
    const body = $('#exbRows'), empty = $('#exbEmpty'), count = $('#exbCount'), table = $('.exb-table');
    if (!body || !empty || !count || !table) return;
    const shown = M.filter(rows, { query: query, level: level });
    if (watcher) watcher.disconnect();
    body.innerHTML = shown.map(rowHtml).join('');
    table.hidden = !shown.length;
    empty.hidden = !!shown.length || busy;
    empty.textContent = shown.length || busy ? '' : EMPTY;
    count.textContent = busy ? '' : M.countLine(shown.length, rows.length);
    watchWells();
  }
  /** Draw the real circuit into one well. Nothing else is ever shown in its place. @param {Element} well */
  function drawWell(well) {
    const key = String(well.getAttribute('data-well'));
    const proj = previewOf(key), V = root.HomePreview;
    let svg = '';
    try { svg = proj && V && V.circuitSvg ? V.circuitSvg(proj) || '' : ''; } catch (e) { svg = ''; }
    well.removeAttribute('data-well');
    well.innerHTML = svg || '<span class="exb-wait">Circuit preview unavailable</span>';
  }
  /** Previews are drawn as their rows scroll into view. */
  function watchWells() {
    if (!dlg) return;
    const wells = Array.from(dlg.querySelectorAll('[data-well]'));
    if (!root.IntersectionObserver) { wells.forEach(drawWell); return; }
    if (!watcher) {
      watcher = new root.IntersectionObserver((/** @type {any[]} */ seen) => {
        for (const s of seen) if (s.isIntersecting) { watcher.unobserve(s.target); drawWell(s.target); }
      }, { root: $('#exbScroll'), rootMargin: '300px 0px' });
    }
    wells.forEach((w) => watcher.observe(w));
  }
  /** @param {string} id @param {boolean} [focusTab] */
  function showBoard(id, focusTab) {
    board = M.pickBoard(boards(), id, board);
    remember(BOARD_KEY, board);
    rows = cached(board);
    paintTools();
    paintRows();
    const scroll = $('#exbScroll');
    if (scroll) scroll.scrollTop = 0;
    if (focusTab) { const tab = $('#exbTab-' + board); if (tab) tab.focus(); }
  }

  // ---------------- actions ----------------
  function close() {
    if (!dlg || dlg.hidden || opening) return;
    token++;
    dlg.hidden = true;
    doc.body.classList.remove('exb-open-now');
    if (watcher) watcher.disconnect();
    const body = $('#exbRows');
    if (body) body.innerHTML = '';
    const back = opener;
    opener = null;
    if (back && back.isConnected && back.focus) back.focus();
  }
  /** @param {string} key */
  async function openExample(key) {
    const cmd = root.app && root.app.cmd;
    if (!cmd || !cmd.loadExample || !dlg || dlg.hidden) return;
    if (opening) return;                        // one circuit at a time
    alertWith('');
    const wasLocked = locked(key), done = opts.opened;
    let ok = false;
    opening = true;
    dlg.setAttribute('aria-busy', 'true');
    try {
      // A board with no "Blank" example of its own starts a blank project for that board instead.
      // importProject answers at once, or with a promise while a board's module is still loading.
      ok = (await (key === BLANK && madeBlank.has(board) ? root.app.importProject(root.Examples.newBlank(board)) : cmd.loadExample(key))) === true;
    } catch (e) { ok = false; }
    opening = false;
    if (dlg) dlg.removeAttribute('aria-busy');
    if (ok) {
      opener = null;                            // the control that opened the dialog is about to be covered or gone
      close();
      if (done) { try { done(key); } catch (e) { /* the circuit is open; the caller's tidy-up is optional */ } }
      // Focus was in the dialog, which is now hidden: put it on the editor unless the caller already moved it.
      if (!doc.activeElement || doc.activeElement === doc.body) {
        const next = /** @type {HTMLElement | null} */ (doc.querySelector('#hudModes a[aria-current]') || doc.getElementById('stage'));
        if (next && next.focus) next.focus();
      }
      return;
    }
    if (!wasLocked) alertWith(OPEN_FAIL);       // a locked example opened sign-in instead: that is not a failure
  }
  /** @param {Event} e */
  function onClick(e) {
    const t = /** @type {HTMLElement} */ (e.target);
    if (t === dlg) { close(); return; }
    const hit = t.closest ? /** @type {HTMLElement | null} */ (t.closest('[data-exb]')) : null;
    if (!hit) return;
    const what = hit.getAttribute('data-exb');
    if (what === 'close') close();
    else if (what === 'board') showBoard(String(hit.getAttribute('data-board')), true);
    else if (what === 'level') {
      level = String(hit.getAttribute('data-level'));
      paintLevels(); paintRows();          // the board cards are untouched by a level change
      const on = $('[data-level="' + level + '"]');
      if (on) on.focus();
    } else if (what === 'open') openExample(String(hit.getAttribute('data-key')));
  }
  function focusables() {
    if (!dlg) return [];
    return /** @type {HTMLElement[]} */ (Array.from(dlg.querySelectorAll('button, input, [tabindex="0"]'))).filter((n) => n.tabIndex >= 0 && n.offsetParent !== null);
  }
  /** Keys stay in the dialog: Tab is trapped, Escape closes, arrows move between board cards,
   * and none of it reaches the editor's shortcuts. @param {KeyboardEvent} e */
  function onKey(e) {
    if (!dlg || dlg.hidden) return;
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    const t = /** @type {HTMLElement} */ (e.target);
    if (opening) { if (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ') e.preventDefault(); return; }
    if (t && t.getAttribute && t.getAttribute('role') === 'tab') {
      const next = M.nextTab(boards(), board, e.key);
      if (next) { e.preventDefault(); if (next !== board) showBoard(next, true); return; }
    }
    if (e.key !== 'Tab') return;
    const items = focusables();
    if (!items.length) { e.preventDefault(); return; }
    const first = items[0], last = items[items.length - 1], at = doc.activeElement;
    if (e.shiftKey && (at === first || !dlg.contains(at))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (at === last || !dlg.contains(at))) { e.preventDefault(); first.focus(); }
  }
  function mount() {
    if (dlg) return;
    dlg = doc.createElement('div');
    dlg.id = 'exBrowser';
    dlg.hidden = true;
    dlg.innerHTML = shell();
    doc.body.appendChild(dlg);
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('keydown', onKey);
    const input = /** @type {HTMLInputElement | null} */ ($('#exbSearch'));
    if (input) input.addEventListener('input', () => { query = input.value; alertWith(''); paintRows(); });
    // Focus cannot settle on the page behind the dialog (a click on the dialog's own text leaves it on the body).
    doc.addEventListener('focusin', (/** @type {FocusEvent} */ e) => {
      const t = /** @type {HTMLElement | null} */ (e.target);
      if (!dlg || dlg.hidden || !t || dlg.contains(t) || (t.closest && t.closest(ABOVE))) return;
      const first = focusables()[0];
      if (first) first.focus();
    });
    doc.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
      if (!dlg || dlg.hidden || e.key !== 'Tab' || (doc.activeElement && doc.activeElement !== doc.body)) return;
      const items = focusables();
      if (!items.length) return;
      e.preventDefault();
      (e.shiftKey ? items[items.length - 1] : items[0]).focus();
    }, true);
    // Back or Forward while the dialog is open changes what is behind it: the dialog gets out of the way.
    root.addEventListener('popstate', () => close());
  }
  /** Addon examples (the Pico's) load on demand; the list waits for them. */
  async function load() {
    const mine = token;
    busy = true;
    say('Loading examples…');
    paintRows();
    let failed = false;
    try { if (root.app && root.app.ensureExamples) await root.app.ensureExamples(); } catch (e) { failed = true; }
    if (mine !== token || !dlg || dlg.hidden) return;
    busy = false;
    projects.clear();
    byBoard.clear();
    arts.clear();                               // a board's own drawing may only now be loaded
    if (root.Boards && root.Boards.tagAll) { try { root.Boards.tagAll(); } catch (e) { failed = true; } }
    say(failed ? LOAD_FAIL : '');
    if (failed) { rows = []; paintTools(); const c = $('#exbCount'); if (c) c.textContent = ''; return; }
    showBoard(board);
  }

  const api = {
    /** Open the dialog. `board` names the tab to show; `hint` is used only when no tab was chosen before;
     * `opened` runs after an example has loaded.
     * `tone` is the theme of the surface it opens over ('light' or 'dark'); without it the editor's theme is used.
     * @param {{ board?: string, hint?: string, tone?: string, opened?: (key: string) => void }} [o] */
    open(o) {
      mount();
      if (!dlg) return;
      if (!dlg.hidden) return;
      opts = o || {};
      token++;
      opener = /** @type {HTMLElement | null} */ (doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null);
      projects.clear();
      // An explicit board (the start screen's) wins; otherwise the tab chosen last time; otherwise the caller's hint.
      board = M.pickBoard(boards(), String(opts.board || stored(BOARD_KEY) || ''), String(opts.hint || (root.Boards && root.Boards.readStore ? root.Boards.readStore() || '' : '')));
      level = 'all'; query = ''; rows = []; byBoard.clear(); busy = true;
      dlg.setAttribute('data-tone', opts.tone === 'light' || opts.tone === 'dark' ? opts.tone : editorTone());
      const input = /** @type {HTMLInputElement | null} */ ($('#exbSearch'));
      if (input) input.value = '';
      alertWith('');
      paintTools();
      dlg.hidden = false;
      doc.body.classList.add('exb-open-now');
      if (input) input.focus();
      load();
    },
    close: close,
    isOpen: () => !!dlg && !dlg.hidden,
  };
  root.ExamplesBrowser = api;
})(typeof window !== 'undefined' ? window : globalThis);
