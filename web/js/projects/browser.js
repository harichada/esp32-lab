/* The Projects screen: every saved project as a tile with a picture of its circuit. A tile opens a box
 * with the project's actions. "Delete" moves a project to the Archive view, where it waits to be
 * restored or removed for good. The screen owns no data: it asks the host (app.js) to do each action
 * and repaints from the store, so saving, the read-only rules and sign-in behave as everywhere else. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const doc = root.document;
  const M = root.ProjectsModel;
  if (!doc || !M) return;

  /** Layers that open on top of the screen and own the focus while they do. */
  const ABOVE = '#newBlankDlg, #authDlg, .auth-dlg, .toast, #storageFull';
  const TEXT = {
    none: 'No projects yet. Start a blank one, or open an example and edit it: your changes are saved here as your own copy.',
    noArchive: 'The archive is empty. Projects you delete wait here before they are removed for good.',
    openFail: 'Could not open this project. Your current circuit is unchanged; try again.',
    gone: 'That project is no longer there. It may have been changed in another tab.',
    full: 'Your browser storage is full, so nothing was changed. Download a project to keep it, then delete projects for good from the archive.',
  };

  /** @typedef {{ id: string, name: string, updated: number, proj: any, from?: string, archived?: number, daysLeft?: number }} Row */
  /** @type {HTMLElement | null} */ let dlg = null;
  /** @type {HTMLElement | null} */ let opener = null;
  /** @type {any} */ let host = null;
  /** @type {any} */ let watcher = null;
  /** @type {Map<string, Row>} */ let byId = new Map();
  /** @type {Row[]} */ let shown = [];
  let view = 'live', query = '', sort = 'recent';
  /** The project whose box is open, and what the box is asking. */
  let boxId = '', boxMode = '';
  /** What the last delete moved to the archive, for Undo. @type {string[]} */ let undoIds = [];
  let opening = false;
  /** Where the last press began. @type {EventTarget | null} */ let pressedOn = null;

  /** @param {any} s */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
  /** @param {string} sel */
  const $ = (sel) => /** @type {HTMLElement | null} */ (dlg ? dlg.querySelector(sel) : null);
  const editorTone = () => (doc.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
  /** @param {number} ms */
  function dateText(ms) {
    if (!ms) return '';
    try { return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return ''; }
  }
  const days = () => (root.Projects && root.Projects.ARCHIVE ? root.Projects.ARCHIVE.days : 30);

  // ---------------- data ----------------
  /** @returns {{ live: Row[], kept: Row[] }} */
  function read() {
    let live = [], kept = [];
    try { live = host.store.snapshot(); kept = host.store.listArchived(); } catch (e) { live = []; kept = []; }
    return { live: live, kept: kept };
  }

  // ---------------- markup ----------------
  function shell() {
    return '<div class="pjb-box" role="dialog" aria-modal="true" aria-labelledby="pjbTitle">' +
      '<div class="pjb-head"><h2 id="pjbTitle">My projects</h2>' +
      '<button type="button" class="pjb-close" data-a="close" aria-label="Close projects"><span aria-hidden="true">×</span></button></div>' +
      '<div class="pjb-bar"><div class="pjb-views" id="pjbViews" role="group" aria-label="Show"></div>' +
      '<div class="pjb-find pjb-search"><label for="pjbSearch">Search by name</label><input type="search" id="pjbSearch" autocomplete="off" spellcheck="false" enterkeyhint="search"></div>' +
      '<div class="pjb-find"><label for="pjbSort">Order</label><select id="pjbSort"><option value="recent">Last changed</option><option value="name">Name</option></select></div>' +
      '<div class="pjb-make"><button type="button" class="pjb-btn" data-a="new">New blank project</button>' +
      '<label class="pjb-btn pjb-file">Import a file<input type="file" id="projImp" accept=".json,application/json"></label></div></div>' +
      '<div class="pjb-scroll" id="pjbScroll">' +
      '<p class="pjb-status" id="pjbStatus" role="status"></p><p class="pjb-alert" id="pjbAlert" role="alert"></p>' +
      '<ul class="pjb-grid" id="pjbGrid" role="list"></ul><p class="pjb-empty" id="pjbEmpty" hidden></p>' +
      '<div class="pjb-extra" id="pjbExtra"></div><div id="authProj" class="pjb-account"></div></div></div>' +
      '<div class="pjb-veil" id="pjbVeil" hidden><div class="pjb-sheet" id="pjbSheet" role="dialog" aria-modal="true" aria-labelledby="pjbSheetTitle"></div></div>';
  }
  /** @param {number} live @param {number} kept */
  function viewsHtml(live, kept) {
    const one = (/** @type {string} */ id, /** @type {string} */ label, /** @type {number} */ n) =>
      '<button type="button" data-a="view" data-view="' + id + '" aria-pressed="' + (view === id) + '">' + label + ' <span class="pjb-n">' + n + '</span></button>';
    return one('live', 'Projects', live) + one('archive', 'Archive', kept);
  }
  /** @param {Row} r */
  function tileHtml(r) {
    const board = M.boardLabel(M.boardOf(r.proj));
    const current = view === 'live' && host.currentId() === r.id;
    const when = view === 'archive' ? M.daysLabel(Number(r.daysLeft)) : dateText(r.updated);
    const spoken = [r.name, board, current ? 'open now' : '', when].filter(Boolean).join(', ');
    return '<li class="pjb-tile' + (current ? ' is-current' : '') + '">' +
      '<button type="button" class="pjb-open" data-a="box" data-id="' + esc(r.id) + '" aria-haspopup="dialog" aria-label="' + esc(spoken) + '">' +
      '<span class="pjb-well" data-well="' + esc(r.id) + '"><span class="pjb-wait">Loading picture…</span></span>' +
      '<span class="pjb-name">' + esc(r.name) + '</span>' +
      '<span class="pjb-meta">' + (board ? '<span class="pjb-tag">' + esc(board) + '</span>' : '') +
      (current ? '<span class="pjb-tag pjb-now">Open now</span>' : '') + '<span class="pjb-when">' + esc(when) + '</span></span></button></li>';
  }
  /** @param {Row} r */
  function factsHtml(r) {
    const p = r.proj || {}, board = M.boardLabel(M.boardOf(p));
    const rows = [
      ['Board', board || 'None'],
      ['Parts', String(Array.isArray(p.parts) ? p.parts.length : 0)],
      ['Wires', String(Array.isArray(p.wires) ? p.wires.length : 0)],
      ['Last changed', dateText(r.updated)],
    ];
    if (view === 'archive') rows.push(['Archive', M.daysLabel(Number(r.daysLeft))]);
    return '<dl class="pjb-facts">' + rows.filter((x) => x[1]).map((x) => '<div><dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd></div>').join('') + '</dl>';
  }
  /** @param {Row} r */
  function actionsHtml(r) {
    const btn = (/** @type {string} */ a, /** @type {string} */ label, /** @type {string} */ cls, /** @type {string} */ about) =>
      '<button type="button" class="pjb-btn ' + (cls || '') + '" data-a="' + a + '"' + (about ? ' aria-describedby="' + about + '"' : '') + '>' + label + '</button>';
    if (boxMode === 'rename') {
      return '<form class="pjb-form" id="pjbRename"><label for="pjbName">Project name</label>' +
        '<input type="text" id="pjbName" maxlength="80" autocomplete="off" value="' + esc(r.name) + '">' +
        '<div class="pjb-row">' + '<button type="submit" class="pjb-btn is-main">Save name</button>' + btn('back', 'Cancel', '') + '</div></form>';
    }
    if (boxMode === 'purge') {
      return '<p class="pjb-ask" id="pjbAsk">Delete this project for good? This cannot be undone.</p>' +
        '<div class="pjb-row">' + btn('back', 'Keep it', '') + btn('purge-yes', 'Delete for good', 'is-danger', 'pjbAsk') + '</div>';
    }
    if (boxMode === 'drop') {
      let gone = [];
      try { gone = host.store.wouldDrop([r.id]); } catch (e) { gone = []; }
      return '<p class="pjb-ask" id="pjbAsk">The archive is full. Deleting this project removes the oldest archived one for good: ' +
        esc(gone.map((/** @type {any} */ g) => g.name || 'Untitled').join(', ')) + '.</p>' +
        '<div class="pjb-row">' + btn('back', 'Cancel', '') + btn('delete-yes', 'Delete anyway', 'is-danger', 'pjbAsk') + '</div>';
    }
    if (view === 'archive') return '<div class="pjb-row">' + btn('restore', 'Restore', 'is-main') + btn('purge', 'Delete for good', '') + '</div>';
    return '<div class="pjb-row">' + btn('open', 'Open project', 'is-main') + btn('rename', 'Rename', '') + btn('copy', 'Make a copy', '') +
      btn('download', 'Download', '') + btn('delete', 'Delete', '') + '</div>';
  }
  /** @param {Row} r */
  function sheetHtml(r) {
    return '<div class="pjb-sheet-head"><h3 id="pjbSheetTitle">' + esc(r.name) + '</h3>' +
      '<button type="button" class="pjb-close" data-a="box-close" aria-label="Close project actions"><span aria-hidden="true">×</span></button></div>' +
      '<div class="pjb-sheet-body"><div class="pjb-well pjb-big" id="pjbBig"></div>' + factsHtml(r) +
      '<p class="pjb-alert" id="pjbBoxAlert" role="alert"></p><div id="pjbActions">' + actionsHtml(r) + '</div></div>';
  }

  // ---------------- painting ----------------
  /** @param {string} text @param {boolean} [undo] */
  function say(text, undo) {
    const el = $('#pjbStatus');
    if (!el) return;
    el.textContent = text;
    if (undo && text) {
      const b = doc.createElement('button');
      b.type = 'button'; b.className = 'pjb-link'; b.setAttribute('data-a', 'undo'); b.textContent = 'Undo';
      el.appendChild(doc.createTextNode(' '));
      el.appendChild(b);
    } else undoIds = [];
  }
  /** @param {string} text */
  function alertWith(text) { const el = $(boxId ? '#pjbBoxAlert' : '#pjbAlert'); if (el) el.textContent = text; }
  /** @param {Element} well @param {any} proj */
  function drawInto(well, proj) {
    const V = root.HomePreview;
    let svg = '';
    try { svg = proj && V && V.circuitSvg ? V.circuitSvg(proj) || '' : ''; } catch (e) { svg = ''; }
    well.innerHTML = svg || '<span class="pjb-wait">No picture for this circuit</span>';
  }
  /** Pictures are drawn as their tiles scroll into view. */
  function watchWells() {
    if (!dlg) return;
    const wells = Array.from(dlg.querySelectorAll('[data-well]'));
    const draw = (/** @type {Element} */ w) => {
      const row = byId.get(String(w.getAttribute('data-well')));
      w.removeAttribute('data-well');
      drawInto(w, row ? row.proj : null);
    };
    if (!root.IntersectionObserver) { wells.forEach(draw); return; }
    if (!watcher) {
      watcher = new root.IntersectionObserver((/** @type {any[]} */ seen) => {
        for (const s of seen) if (s.isIntersecting) { watcher.unobserve(s.target); draw(s.target); }
      }, { root: $('#pjbScroll'), rootMargin: '300px 0px' });
    }
    wells.forEach((w) => watcher.observe(w));
  }
  function paint() {
    const grid = $('#pjbGrid'), empty = $('#pjbEmpty'), views = $('#pjbViews');
    if (!grid || !empty || !views) return;
    const data = read();
    const all = /** @type {Row[]} */ (view === 'archive' ? data.kept : data.live);
    shown = /** @type {Row[]} */ (M.view(all, { query: query, sort: sort }));
    // The archive's "last changed" order is the order things were deleted in, newest first.
    if (view === 'archive' && sort !== 'name') shown = shown.slice().sort((a, b) => Number(b.archived) - Number(a.archived));
    byId = new Map(shown.map((r) => [r.id, r]));
    views.innerHTML = viewsHtml(data.live.length, data.kept.length);
    if (watcher) watcher.disconnect();
    grid.innerHTML = shown.map(tileHtml).join('');
    grid.setAttribute('aria-label', view === 'archive' ? 'Archived projects' : 'Projects');
    empty.hidden = !!shown.length;
    empty.textContent = shown.length ? '' : (query.trim() ? 'No project name matches “' + query.trim() + '”.' : view === 'archive' ? TEXT.noArchive : TEXT.none);
    const note = $('#pjbNote');
    if (note) note.hidden = view !== 'archive';
    watchWells();
  }
  function paintExtra() {
    const extra = $('#pjbExtra');
    if (!extra) return;
    const srv = host.serverAllowed()
      ? '<section class="pjb-server" aria-labelledby="pjbSrvTitle"><h3 id="pjbSrvTitle">Server copy</h3>' +
        '<label class="pjb-check"><input type="checkbox" id="cbSrv"' + (host.store.serverSync ? ' checked' : '') + '> Also keep a copy of each project on the simulator server</label>' +
        '<button type="button" class="pjb-btn" data-a="srv" id="bFromServer">Show projects on the server</button><div id="srvList"></div></section>'
      : '';
    extra.innerHTML = '<p class="pjb-note" id="pjbNote" hidden>Archived projects are removed for good after ' + days() + ' days. The archive holds ' +
      (root.Projects && root.Projects.ARCHIVE ? root.Projects.ARCHIVE.max : 50) + ' projects.</p>' + srv;
    if (root.clAuth && root.clAuth.fillProjects) { try { root.clAuth.fillProjects(dlg); } catch (e) { /* the device projects still show */ } }
  }
  /** The screen behind the box is out of reach while the box is open. @param {boolean} on */
  function holdBack(on) {
    const back = /** @type {any} */ (dlg ? dlg.querySelector('.pjb-box') : null);
    if (back) back.inert = on;
  }
  /** Draw the box. `mode` is what it asks ('' for the actions); `focusOn` names the action to focus,
   * otherwise the first one. A question starts on its safe answer. @param {string} [mode] @param {string} [focusOn] */
  function paintBox(mode, focusOn) {
    const veil = $('#pjbVeil'), sheet = $('#pjbSheet'), row = byId.get(boxId);
    if (!veil || !sheet) return;
    if (!row) { boxId = ''; boxMode = ''; veil.hidden = true; sheet.innerHTML = ''; holdBack(false); return; }
    boxMode = mode || '';
    sheet.innerHTML = sheetHtml(row);
    veil.hidden = false;
    holdBack(true);
    const big = $('#pjbBig');
    if (big) drawInto(big, row.proj);
    const first = /** @type {HTMLElement | null} */ (boxMode === 'rename' ? $('#pjbName')
      : (focusOn && sheet.querySelector('#pjbActions [data-a="' + focusOn + '"]')) || sheet.querySelector('#pjbActions button'));
    if (first) { first.focus(); if (boxMode === 'rename') /** @type {HTMLInputElement} */ (first).select(); }
  }
  /** @param {string} id */
  function focusTile(id) {
    if (!dlg) return;
    const tiles = /** @type {HTMLElement[]} */ (Array.from(dlg.querySelectorAll('.pjb-open')));
    const hit = tiles.find((t) => t.getAttribute('data-id') === id) || tiles[0] || $('#pjbSearch');
    if (hit) hit.focus();
  }
  /** @param {string} [focusId] */
  function closeBox(focusId) {
    const veil = $('#pjbVeil'), sheet = $('#pjbSheet'), was = boxId;
    boxId = ''; boxMode = '';
    if (veil) veil.hidden = true;
    if (sheet) sheet.innerHTML = '';
    holdBack(false);
    focusTile(focusId || was);
  }

  // ---------------- actions ----------------
  function close() {
    if (!dlg || dlg.hidden || opening) return;
    dlg.hidden = true;
    boxId = ''; boxMode = ''; undoIds = [];
    if (watcher) watcher.disconnect();
    const grid = $('#pjbGrid'), veil = $('#pjbVeil'), sheet = $('#pjbSheet');
    if (grid) grid.innerHTML = '';
    if (veil) veil.hidden = true;
    if (sheet) sheet.innerHTML = '';
    holdBack(false);
    const back = opener;
    opener = null;
    if (back && back.isConnected && back.focus) back.focus();
  }
  /** The screen closes over a project that is now open: focus goes to the editor. */
  function leave() {
    opener = null;
    close();
    if (!doc.activeElement || doc.activeElement === doc.body) {
      const next = /** @type {HTMLElement | null} */ (doc.querySelector('#hudModes a[aria-current]') || doc.getElementById('stage'));
      if (next && next.focus) next.focus();
    }
  }
  /** @param {string} id */
  async function openProject(id) {
    if (opening) return;
    alertWith('');
    let ok = false;
    opening = true;
    if (dlg) dlg.setAttribute('aria-busy', 'true');
    try { ok = (await host.open(id)) === true; } catch (e) { ok = false; }
    opening = false;
    if (dlg) dlg.removeAttribute('aria-busy');
    if (ok) leave(); else alertWith(TEXT.openFail);
  }
  /** Delete: the project moves to the archive and can be brought back. @param {Row} row */
  function archive(row) {
    const out = host.archive([row.id]);
    if (!out) { alertWith(TEXT.full); return; }
    closeBox();
    paint();
    if (!out.archived.length) { say(TEXT.gone); focusTile(''); return; }
    undoIds = out.archived.slice();
    say('Moved “' + row.name + '” to the archive. It is kept for ' + days() + ' days.', true);
    focusTile('');
  }
  /** @param {string} what */
  function boxAction(what) {
    const row = byId.get(boxId);
    if (!row) return;
    if (what === 'box-close') closeBox();
    else if (what === 'back') paintBox('', boxMode === 'purge' ? 'purge' : boxMode === 'drop' ? 'delete' : boxMode === 'rename' ? 'rename' : '');
    else if (what === 'open') openProject(row.id);
    else if (what === 'rename') paintBox('rename');
    else if (what === 'purge') paintBox('purge');
    else if (what === 'download') { if (!host.download(row.id)) alertWith('This project could not be downloaded.'); }
    else if (what === 'copy') {
      const made = host.copy([row.id]);
      if (!made || !made.length) { alertWith(TEXT.full); return; }
      closeBox(); paint();
      say('Made a copy: “' + made[0].name + '”.');
      focusTile(made[0].id);
    } else if (what === 'delete') {
      let gone = [];
      try { gone = host.store.wouldDrop([row.id]); } catch (e) { gone = []; }
      if (gone.length) paintBox('drop'); else archive(row);
    } else if (what === 'delete-yes') archive(row);
    else if (what === 'restore') {
      const back = host.restore([row.id]);
      if (!back) { alertWith(TEXT.full); return; }
      closeBox(); paint();
      say(back.length ? 'Restored “' + row.name + '”. It is back in Projects.' : TEXT.gone);
      focusTile('');
    } else if (what === 'purge-yes') {
      const gone = host.purge([row.id]);
      if (!gone) { alertWith(TEXT.full); return; }
      closeBox(); paint();
      say(gone.length ? 'Deleted “' + row.name + '” for good.' : TEXT.gone);
      focusTile('');
    }
  }
  /** @param {Event} e */
  function onSubmit(e) {
    const form = /** @type {HTMLElement} */ (e.target);
    if (!form || form.id !== 'pjbRename') return;
    e.preventDefault();
    const row = byId.get(boxId), input = /** @type {HTMLInputElement | null} */ ($('#pjbName'));
    if (!row || !input) return;
    const name = input.value.trim();
    if (!name) { alertWith('Type a name for the project.'); input.focus(); return; }
    if (name !== row.name && !host.rename(row.id, name)) { alertWith(TEXT.full); return; }
    const id = row.id;
    closeBox(); paint();
    say('Renamed to “' + name.slice(0, 80) + '”.');
    focusTile(id);
  }
  /** @param {HTMLElement} hit */
  async function serverAction(hit) {
    const list = $('#srvList');
    if (hit.getAttribute('data-a') === 'srv') {
      if (!list) return;
      try {
        const found = await host.listServer();
        list.innerHTML = (Array.isArray(found) && found.length)
          ? '<ul class="pjb-srv">' + found.map((/** @type {any} */ x) => '<li><span>' + esc(x.name) + '</span><button type="button" class="pjb-btn" data-a="pull" data-sid="' + esc(x.id) + '">Open</button></li>').join('') + '</ul>'
          : '<p class="pjb-muted">There are no projects on the server.</p>';
      } catch (e) { alertWith('The list of projects on the server could not be loaded.'); }
      return;
    }
    let ok = false;
    try { ok = (await host.pullServer(String(hit.getAttribute('data-sid')))) === true; } catch (e) { ok = false; }
    if (ok) leave();
  }
  /** @param {Event} e */
  function onClick(e) {
    const t = /** @type {HTMLElement} */ (e.target);
    if (t === dlg) { close(); return; }
    if (t.id === 'pjbVeil') { if (pressedOn === t) closeBox(); return; }
    const hit = t.closest ? /** @type {HTMLElement | null} */ (t.closest('[data-a]')) : null;
    if (!hit || !dlg || !dlg.contains(hit) || hit.closest('#authProj')) return;
    const what = String(hit.getAttribute('data-a'));
    if (what === 'close') close();
    else if (what === 'view') {
      view = hit.getAttribute('data-view') === 'archive' ? 'archive' : 'live';
      say(''); alertWith(''); paint();
      const on = $('[data-view="' + view + '"]');
      if (on) on.focus();
    } else if (what === 'box') { boxId = String(hit.getAttribute('data-id')); alertWith(''); paintBox(''); }
    else if (what === 'new') host.newBlank(hit, leave);
    else if (what === 'undo') {
      const back = undoIds.slice(), done = back.length ? host.restore(back) : null;
      if (done) { paint(); say(done.length ? 'Restored. It is back in Projects.' : TEXT.gone); focusTile(back[0]); }
    } else if (what === 'srv' || what === 'pull') serverAction(hit);
    else if (boxId) boxAction(what);
  }
  function focusables() {
    if (!dlg) return [];
    const scope = boxId ? $('#pjbSheet') : dlg.querySelector('.pjb-box');
    if (!scope) return [];
    return /** @type {HTMLElement[]} */ (Array.from(scope.querySelectorAll('button, input, select, a[href], [tabindex="0"]'))).filter((n) => n.tabIndex >= 0 && n.offsetParent !== null);
  }
  /** Keys stay in the screen: Tab is trapped (in the box while it is open), Escape steps back one layer,
   * and none of it reaches the editor's shortcuts. @param {KeyboardEvent} e */
  function onKey(e) {
    if (!dlg || dlg.hidden) return;
    e.stopPropagation();
    if (opening) { if (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') e.preventDefault(); return; }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (boxMode) boxAction('back'); else if (boxId) closeBox(); else close();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = focusables();
    if (!items.length) { e.preventDefault(); return; }
    const first = items[0], last = items[items.length - 1], at = /** @type {HTMLElement | null} */ (doc.activeElement);
    const inside = !!at && items.indexOf(at) !== -1;
    if (e.shiftKey && (at === first || !inside)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (at === last || !inside)) { e.preventDefault(); first.focus(); }
  }
  function mount() {
    if (dlg) return;
    dlg = doc.createElement('div');
    dlg.id = 'projDlg';                         // the id sign-in and the older window use for "the projects window"
    dlg.className = 'pjb';
    dlg.hidden = true;
    dlg.innerHTML = shell();
    doc.body.appendChild(dlg);
    dlg.addEventListener('mousedown', (e) => { pressedOn = e.target; });   // a drag that ends on the backdrop is not a click on it
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('keydown', onKey);
    dlg.addEventListener('submit', onSubmit);
    const input = /** @type {HTMLInputElement | null} */ ($('#pjbSearch'));
    if (input) input.addEventListener('input', () => { query = input.value; say(''); paint(); });
    dlg.addEventListener('change', (e) => {
      const t = /** @type {HTMLInputElement} */ (e.target);
      if (t.id === 'pjbSort') { sort = t.value === 'name' ? 'name' : 'recent'; paint(); }
      else if (t.id === 'cbSrv') host.setServerCopy(t.checked);
      else if (t.id === 'projImp') { const f = t.files && t.files[0]; t.value = ''; if (f) host.importFile(f, leave); }
    });
    // Focus cannot settle on the page behind the screen.
    doc.addEventListener('focusin', (/** @type {FocusEvent} */ e) => {
      const t = /** @type {HTMLElement | null} */ (e.target);
      if (!dlg || dlg.hidden || !t || dlg.contains(t) || (t.closest && t.closest(ABOVE))) return;
      const first = focusables()[0];
      if (first) first.focus();
    });
    // Focus left on the page itself (a layer above closed): Tab comes back in and Escape still steps back.
    doc.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
      if (!dlg || dlg.hidden || (doc.activeElement && doc.activeElement !== doc.body)) return;
      if (doc.querySelector('#newBlankDlg:not([hidden]), #authDlg:not([hidden]), #storageFull:not([hidden])')) return;
      if (e.key !== 'Tab' && e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') { onKey(e); return; }
      const items = focusables();
      if (items.length) (e.shiftKey ? items[items.length - 1] : items[0]).focus();
    }, true);
    root.addEventListener('popstate', () => close());
  }

  const api = {
    /** Open the screen. `h` is the host: the store and the actions app.js performs for it.
     * @param {any} h */
    open(h) {
      if (!h || !h.store) return;
      host = h;
      mount();
      if (!dlg) return;
      if (!dlg.hidden) { if (!dlg.contains(doc.activeElement)) { const f = focusables()[0]; if (f) f.focus(); } return; }
      {
        opener = /** @type {HTMLElement | null} */ (doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null);
        view = 'live'; query = ''; boxId = ''; boxMode = ''; undoIds = [];
        const input = /** @type {HTMLInputElement | null} */ ($('#pjbSearch'));
        if (input) input.value = '';
        say('');
        const a = $('#pjbAlert'); if (a) a.textContent = '';
        try { host.store.purgeExpired(); } catch (e) { /* the clean-up runs again next time */ }
      }
      dlg.setAttribute('data-tone', editorTone());
      dlg.hidden = false;
      paintExtra();
      paint();
      const first = /** @type {HTMLElement | null} */ (dlg.querySelector('.pjb-open') || $('#pjbSearch'));
      if (first && !dlg.contains(doc.activeElement)) first.focus();
    },
    close: close,
    isOpen: () => !!dlg && !dlg.hidden,
  };
  root.ProjectsBrowser = api;
})(typeof window !== 'undefined' ? window : globalThis);
