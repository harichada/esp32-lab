/* The Projects screen: every saved project as a tile with a picture of its circuit. A tile opens a box
 * with the project's actions. "Delete" moves a project to the Archive view, where it waits to be
 * restored or removed for good. The screen owns no data: it asks the host (app.js) to do each action
 * and repaints from the store, so saving, the read-only rules and sign-in behave as everywhere else.
 *
 * Signed in, the screen has two places: this device and the account. The account's projects get the same
 * tiles, box, ticks and archive; they come from js/projects/account.js, whose answers arrive later, so every
 * action goes through settle(), which runs the same follow-up at once (device) or when the answer is in. */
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
    unsure: 'Nothing was deleted: the archive could not be checked. Close this screen and open it again.',
    gone: 'That project is no longer there. It may have been changed in another tab.',
    full: 'Your browser storage is full, so nothing was changed. Download a project to keep it, then delete projects for good from the archive.',
    noRoom: 'No copy was made. Your account is full, or the project is too large; deleting projects for good from the archive frees room.',
    noAccount: 'No projects in your account yet. Open a project, then choose “Save current project to account” below.',
    loading: 'Loading the projects in your account…',
    unreachable: 'Your account could not be reached. Try again.',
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
  /** The ticked projects, the last one ticked (where a Shift-click range starts), and a question about them.
   * @type {string[]} */ let sel = [];
  /** @type {string | null} */ let anchor = null;
  /** @type {{ title: string, text: string, yes: string, run: () => void } | null} */ let asking = null;
  /** The button that raised the question: focus goes back to it on Cancel. @type {HTMLElement | null} */ let asker = null;
  /** Which projects are shown: the ones on this device, or the ones in the account. */
  let place = 'device';
  /** The account's lists and pictures (ProjectsAccount), made when the account is first looked at. @type {any} */ let acct = null;
  /** The sign-in the account data belongs to; a different one means different projects. */ let acctSerial = -1;
  /** Why the account list could not be loaded, and why the last account action failed. */ let listFail = '', lastFail = '';
  /** An account request is under way: nothing else is started until it answers. */ let waiting = false;
  /** Goes up whenever what is on screen stops being what a late answer was for. */ let gen = 0;
  /** What a delete would push out of a full archive, for the question about it. @type {any[]} */ let pendingDrop = [];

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
  const archiveMax = () => (root.Projects && root.Projects.ARCHIVE ? root.Projects.ARCHIVE.max : 50);

  // ---------------- data ----------------
  const net = () => (root.clAuth && root.clAuth.account) || null;
  const signedIn = () => { const n = net(); return !!(n && root.ProjectsAccount && n.signedIn()); };
  const inAccount = () => place === 'account';
  /** @returns {{ live: Row[], kept: Row[], liveN: number | null, keptN: number | null }} */
  function read() {
    if (inAccount()) {
      if (!acct) return { live: [], kept: [], liveN: null, keptN: null };
      const n = acct.counts(), known = acct.ready('live') || acct.ready('archive');
      return { live: acct.rows('live'), kept: acct.rows('archive'), liveN: known ? n.live : null, keptN: known ? n.kept : null };
    }
    let live = [], kept = [];
    try { live = host.store.snapshot(); kept = host.store.listArchived(); } catch (e) { live = []; kept = []; }
    return { live: live, kept: kept, liveN: live.length, keptN: kept.length };
  }
  /** @param {boolean} on */
  function busy(on) {
    waiting = on;
    if (dlg) { if (on) dlg.setAttribute('aria-busy', 'true'); else dlg.removeAttribute('aria-busy'); }
  }
  /** Carry on with the result of an action. A device action has answered already; an account action answers
   * later, and its answer is dropped if the screen has moved on. A failure arrives as null.
   * @param {any} result @param {(value: any) => void} then */
  function settle(result, then) {
    if (!result || typeof result.then !== 'function') { then(result); return; }
    const mine = gen;
    lastFail = '';
    busy(true);
    // An answer the screen no longer waits for touches nothing: by now `waiting` may belong to a newer request.
    result.then((/** @type {any} */ value) => { if (mine !== gen) return; busy(false); then(value); },
      (/** @type {any} */ e) => { if (mine !== gen) return; busy(false); lastFail = String((e && e.message) || ''); then(null); });
  }
  /** What to say when an action did not happen. */
  const failed = () => (inAccount() ? lastFail || TEXT.unreachable : TEXT.full);
  /** The account's side of each action, under the names the host uses for the device's. */
  const accountOps = {
    archive: (/** @type {string[]} */ ids, /** @type {boolean} */ yes) => acct.archive(ids, yes),
    restore: (/** @type {string[]} */ ids) => acct.restore(ids),
    purge: (/** @type {string[]} */ ids) => acct.purge(ids),
    copy: (/** @type {string[]} */ ids) => acct.copy(ids),
    // Opening fetches the project afresh and keeps it on this device, as opening from the account always has.
    // If the sign-in changed while it was on its way, the project is not kept: it was someone else's request.
    open: (/** @type {string} */ id) => {
      const n = net(), as = n.serial ? n.serial() : 0, mine = gen;
      return n.get(id).then((/** @type {any} */ d) => (mine === gen && as === (n.serial ? n.serial() : 0) ? host.adopt(d && d.proj) : false));
    },
    download: (/** @type {string} */ id) => acct.need(view, id).then((/** @type {any} */ p) => (p ? host.saveProjects([p]) > 0 : false)),
    // The pictures already here are the projects: zip those in the browser. Otherwise the server makes the zip.
    zip: (/** @type {string[]} */ ids) => acct.bodies(view, ids).then((/** @type {any[] | null} */ here) => (here ? host.saveProjects(here)
      : acct.zip(ids).then((/** @type {any} */ z) => (host.saveBlob(z.blob, root.ProjectsZip ? root.ProjectsZip.fileName(new Date()) : 'projects.zip') ? z.included || ids.length : 0)))),
  };
  const ops = () => (inAccount() ? accountOps : host);

  // ---------------- markup ----------------
  function shell() {
    return '<div class="pjb-box" role="dialog" aria-modal="true" aria-labelledby="pjbTitle">' +
      '<div class="pjb-head"><h2 id="pjbTitle">My projects</h2>' +
      '<button type="button" class="pjb-close" data-a="close" aria-label="Close projects"><span aria-hidden="true">×</span></button></div>' +
      '<div class="pjb-bar"><div class="pjb-views pjb-places" id="pjbPlaces" role="group" aria-label="Show projects from" hidden></div>' +
      '<div class="pjb-views" id="pjbViews" role="group" aria-label="Show"></div>' +
      '<div class="pjb-find pjb-search"><label for="pjbSearch">Search by name</label><input type="search" id="pjbSearch" autocomplete="off" spellcheck="false" enterkeyhint="search"></div>' +
      '<div class="pjb-find"><label for="pjbSort">Order</label><select id="pjbSort"><option value="recent">Last changed</option><option value="name">Name</option></select></div>' +
      '<div class="pjb-make"><button type="button" class="pjb-btn" data-a="new">New blank project</button>' +
      '<label class="pjb-btn pjb-file">Import a file<input type="file" id="projImp" accept=".json,application/json"></label></div></div>' +
      '<div class="pjb-scroll" id="pjbScroll">' +
      '<p class="pjb-status" id="pjbStatus" role="status"></p><p class="pjb-alert" id="pjbAlert" role="alert"></p>' +
      '<ul class="pjb-grid" id="pjbGrid" role="list"></ul><p class="pjb-empty" id="pjbEmpty" role="status" hidden></p>' +
      '<div class="pjb-extra" id="pjbExtra"></div><div id="authProj" class="pjb-account"></div></div>' +
      '<div class="pjb-picked" id="pjbPicked" role="group" aria-label="Selected projects" hidden><p id="pjbCount" role="status"></p><p class="pjb-alert" id="pjbBarAlert" role="alert"></p><div class="pjb-row" id="pjbBulk"></div></div></div>' +
      '<div class="pjb-veil" id="pjbVeil" hidden><div class="pjb-sheet" id="pjbSheet" role="dialog" aria-modal="true" aria-labelledby="pjbSheetTitle"></div></div>';
  }
  /** A count that is not known yet (the account has not answered) is left out. @param {number | null} live @param {number | null} kept */
  function viewsHtml(live, kept) {
    const one = (/** @type {string} */ id, /** @type {string} */ label, /** @type {number | null} */ n) =>
      '<button type="button" data-a="view" data-view="' + id + '" aria-pressed="' + (view === id) + '">' + label +
      (n == null ? '' : ' <span class="pjb-n">' + n + '</span>') + '</button>';
    return one('live', 'Projects', live) + one('archive', 'Archive', kept);
  }
  function placesHtml() {
    const one = (/** @type {string} */ id, /** @type {string} */ label) =>
      '<button type="button" data-a="place" data-place="' + id + '" aria-pressed="' + (place === id) + '">' + label + '</button>';
    return one('device', 'This device') + one('account', 'Your account');
  }
  /** @param {Row} r */
  function tileHtml(r) {
    const board = M.boardLabel(M.boardOf(r.proj));
    const current = !inAccount() && view === 'live' && host.currentId() === r.id;
    const when = view === 'archive' ? M.daysLabel(Number(r.daysLeft)) : dateText(r.updated);
    const spoken = [r.name, board, current ? 'open now' : '', when].filter(Boolean).join(', ');
    const on = sel.indexOf(r.id) !== -1;
    return '<li class="pjb-tile' + (current ? ' is-current' : '') + (on ? ' is-picked' : '') + '">' +
      '<label class="pjb-pick"><input type="checkbox" data-pick="' + esc(r.id) + '"' + (on ? ' checked' : '') + ' aria-label="' + esc('Select ' + r.name) + '"></label>' +
      '<button type="button" class="pjb-open" data-a="box" data-id="' + esc(r.id) + '" aria-haspopup="dialog" aria-label="' + esc(spoken) + '">' +
      '<span class="pjb-well" data-well="' + esc(r.id) + '"><span class="pjb-wait">Loading picture…</span></span>' +
      '<span class="pjb-name">' + esc(r.name) + '</span>' +
      '<span class="pjb-meta">' + (board ? '<span class="pjb-tag">' + esc(board) + '</span>' : '') +
      (current ? '<span class="pjb-tag pjb-now">Open now</span>' : '') + '<span class="pjb-when">' + esc(when) + '</span></span></button></li>';
  }
  /** @param {Row} r */
  function factsHtml(r) {
    const p = r.proj || {}, board = M.boardLabel(M.boardOf(p));
    // An account project's details arrive with its picture; until then only what the list knows is shown.
    const rows = (r.proj || !inAccount() ? [
      ['Board', board || 'None'],
      ['Parts', String(Array.isArray(p.parts) ? p.parts.length : 0)],
      ['Wires', String(Array.isArray(p.wires) ? p.wires.length : 0)],
    ] : []).concat([[inAccount() ? 'Saved to account' : 'Last changed', dateText(r.updated)]]);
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
      return '<p class="pjb-ask" id="pjbAsk">The archive is full. Deleting this project removes the oldest archived one for good: ' +
        esc(nameList(pendingDrop)) + '.</p>' +
        '<div class="pjb-row">' + btn('back', 'Cancel', '') + btn('delete-yes', 'Delete anyway', 'is-danger', 'pjbAsk') + '</div>';
    }
    if (view === 'archive') return '<div class="pjb-row">' + btn('restore', 'Restore', 'is-main') + btn('purge', 'Delete for good', '') + '</div>';
    // A project in the account is a saved version: it is renamed by saving it again under the new name.
    return '<div class="pjb-row">' + btn('open', 'Open project', 'is-main') + (inAccount() ? '' : btn('rename', 'Rename', '')) + btn('copy', 'Make a copy', '') +
      btn('download', 'Download', '') + btn('delete', 'Delete', '') + '</div>';
  }
  function askHtml() {
    const q = asking || { title: '', text: '', yes: '' };
    return '<div class="pjb-sheet-head"><h3 id="pjbSheetTitle">' + esc(q.title) + '</h3>' +
      '<button type="button" class="pjb-close" data-a="ask-no" aria-label="Cancel"><span aria-hidden="true">×</span></button></div>' +
      '<div class="pjb-sheet-body"><p class="pjb-ask" id="pjbAsk">' + esc(q.text) + '</p><p class="pjb-alert" id="pjbBoxAlert" role="alert"></p>' +
      '<div class="pjb-row" id="pjbActions"><button type="button" class="pjb-btn" data-a="ask-no">Cancel</button>' +
      '<button type="button" class="pjb-btn is-danger" data-a="ask-yes" aria-describedby="pjbAsk">' + esc(q.yes) + '</button></div></div>';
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
  /** Say what went wrong where the visitor is looking: in the open box, in the bar of ticked projects, or at the top. */
  function alertWith(text) {
    for (const id of ['#pjbBoxAlert', '#pjbBarAlert', '#pjbAlert']) { const old = $(id); if (old) old.textContent = ''; }
    const el = $(boxId || asking ? '#pjbBoxAlert' : sel.length ? '#pjbBarAlert' : '#pjbAlert');
    if (!el || !text) return;
    el.textContent = text;
    if (el.id === 'pjbAlert' && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }
  /** A short list of names for a question: the first few, then how many more. @param {any[]} list */
  function nameList(list) {
    const names = list.map((g) => String((g && g.name) || 'Untitled').slice(0, 60));
    return names.slice(0, 5).join(', ') + (names.length > 5 ? ' and ' + (names.length - 5) + ' more' : '');
  }
  /** What deleting these would push out of a full archive; null when that cannot be worked out. @param {string[]} ids */
  function dropsFor(ids) {
    try { return host.store.wouldDrop(ids); } catch (e) { return null; }
  }
  /** @param {Element} well @param {any} proj */
  function drawInto(well, proj) {
    const V = root.HomePreview;
    let svg = '';
    try { svg = proj && V && V.circuitSvg ? V.circuitSvg(proj) || '' : ''; } catch (e) { svg = ''; }
    well.innerHTML = svg || '<span class="pjb-wait">No picture for this circuit</span>';
  }
  /** A tile whose project has just arrived gains its board tag, in the line under the name and in its spoken name.
   * @param {Element} well @param {Row} row */
  function tagTile(well, row) {
    const board = M.boardLabel(M.boardOf(row.proj)), open = well.closest('.pjb-open'), meta = open ? open.querySelector('.pjb-meta') : null;
    if (!board || !open || !meta || meta.querySelector('.pjb-tag')) return;
    const tag = doc.createElement('span');
    tag.className = 'pjb-tag'; tag.textContent = board;
    meta.insertBefore(tag, meta.firstChild);
    const when = view === 'archive' ? M.daysLabel(Number(row.daysLeft)) : dateText(row.updated);
    open.setAttribute('aria-label', [row.name, board, when].filter(Boolean).join(', '));
  }
  /** The open box catches up with a project that has just arrived: its picture and its facts. @param {Row} row */
  function fillBox(row) {
    const big = $('#pjbBig'), facts = $('#pjbSheet .pjb-facts');
    if (big) drawInto(big, row.proj);
    if (facts) facts.outerHTML = factsHtml(row);
  }
  /** Pictures are drawn as their tiles scroll into view. */
  function watchWells() {
    if (!dlg) return;
    const wells = Array.from(dlg.querySelectorAll('[data-well]'));
    const draw = (/** @type {Element} */ w) => {
      const id = String(w.getAttribute('data-well')), row = byId.get(id);
      w.removeAttribute('data-well');
      if (!row || row.proj || !inAccount() || !acct) { drawInto(w, row ? row.proj : null); return; }
      // An account project's picture comes with its page of the list, fetched when a tile of that page is seen.
      const mine = gen, from = view;
      acct.need(from, id).then((/** @type {any} */ proj) => {
        if (mine !== gen || !w.isConnected) return;
        row.proj = proj;
        drawInto(w, proj);
        tagTile(w, row);
        if (boxId === id && !boxMode) fillBox(row);
      }, () => { if (mine === gen && w.isConnected) w.innerHTML = '<span class="pjb-wait">The picture could not be loaded</span>'; });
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
    paintPlaces();
    if (inAccount() && acct && !acct.ready(view)) { paintLoading(grid, empty, views); return; }
    const data = read();
    const all = /** @type {Row[]} */ (view === 'archive' ? data.kept : data.live);
    shown = /** @type {Row[]} */ (M.view(all, { query: query, sort: sort }));
    // The archive's "last changed" order is the order things were deleted in, newest first.
    if (view === 'archive' && sort !== 'name') shown = shown.slice().sort((a, b) => Number(b.archived) - Number(a.archived));
    byId = new Map(shown.map((r) => [r.id, r]));
    sel = M.prune(sel, shown.map((r) => r.id));
    setViews(views, data);
    if (watcher) watcher.disconnect();
    grid.innerHTML = shown.map(tileHtml).join('');
    grid.setAttribute('aria-label', view === 'archive' ? 'Archived projects' : 'Projects');
    empty.hidden = !!shown.length;
    empty.textContent = shown.length ? '' : (query.trim() ? 'No project name matches “' + query.trim() + '”.' : view === 'archive' ? TEXT.noArchive : inAccount() ? TEXT.noAccount : TEXT.none);
    const note = $('#pjbNote');
    if (note) note.hidden = view !== 'archive';
    paintPicked();
    watchWells();
  }
  /** Redraw the two view buttons (their counts change). Focus that was on one of them stays on it.
   * @param {HTMLElement} views @param {{ liveN: number | null, keptN: number | null }} data */
  function setViews(views, data) {
    const had = views.contains(doc.activeElement);
    views.innerHTML = viewsHtml(data.liveN, data.keptN);
    const now = had ? /** @type {HTMLElement | null} */ (views.querySelector('[aria-pressed="true"]')) : null;
    if (now) now.focus();
  }
  /** The place switch shows only to someone signed in; the server-copy setting belongs to this device. */
  function paintPlaces() {
    const places = $('#pjbPlaces'), srv = $('#pjbExtra .pjb-server');
    if (srv) srv.hidden = inAccount();
    if (!places) return;
    const on = signedIn();
    if (places.hidden !== !on || places.getAttribute('data-place') !== place) {
      const had = places.contains(doc.activeElement);
      places.hidden = !on;
      places.setAttribute('data-place', place);
      places.innerHTML = on ? placesHtml() : '';
      const now = had ? /** @type {HTMLElement | null} */ (places.querySelector('[aria-pressed="true"]')) : null;
      if (now) now.focus();
    }
  }
  /** The account's list for this view is not here yet: fetch it, and say so meanwhile. A failure offers another try.
   * @param {HTMLElement} grid @param {HTMLElement} empty @param {HTMLElement} views */
  function paintLoading(grid, empty, views) {
    const data = read();
    setViews(views, data);
    if (watcher) watcher.disconnect();
    shown = []; byId = new Map(); sel = [];
    grid.innerHTML = '';
    paintPicked();
    empty.hidden = false;
    const note = $('#pjbNote');
    if (note) note.hidden = true;
    if (listFail) {
      empty.textContent = listFail + ' ';
      const again = doc.createElement('button');
      again.type = 'button'; again.className = 'pjb-link'; again.setAttribute('data-a', 'reload'); again.textContent = 'Try again';
      empty.appendChild(again);
      return;
    }
    empty.textContent = TEXT.loading;
    const mine = gen, from = view;
    acct.load(from).then(() => { if (mine === gen && inAccount() && view === from) paint(); },
      (/** @type {any} */ e) => { if (mine !== gen) return; listFail = String((e && e.message) || TEXT.unreachable); if (inAccount() && view === from) paint(); });
  }
  /** Show this device's projects or the account's. @param {string} where */
  function goTo(where) {
    place = where === 'account' && signedIn() ? 'account' : 'device';
    gen++;
    busy(false);
    view = 'live'; sel = []; anchor = null; undoIds = []; listFail = ''; lastFail = '';
    const n = net();
    if (inAccount() && (!acct || acctSerial !== (n.serial ? n.serial() : 0))) {
      acct = root.ProjectsAccount.create(n);
      acctSerial = n.serial ? n.serial() : 0;
    }
    say(''); alertWith('');
    paint();
  }
  /** The bar for the ticked projects, and each tile's tick. The tiles are not redrawn. */
  function paintPicked() {
    const bar = $('#pjbPicked'), count = $('#pjbCount'), bulk = $('#pjbBulk');
    if (!dlg || !bar || !count || !bulk) return;
    for (const box of /** @type {HTMLInputElement[]} */ (Array.from(dlg.querySelectorAll('[data-pick]')))) {
      const on = sel.indexOf(String(box.getAttribute('data-pick'))) !== -1;
      box.checked = on;
      const tile = box.closest('.pjb-tile');
      if (tile) tile.classList.toggle('is-picked', on);
    }
    const was = bar.hidden;
    bar.hidden = !sel.length;
    count.textContent = sel.length ? M.countLabel(sel.length) : '';
    if (!sel.length) { bulk.innerHTML = ''; return; }
    const kind = view === 'archive' ? 'archive' : 'live';
    if (!was && bulk.getAttribute('data-kind') === kind) return;       // the buttons are already there: keep focus where it is
    const btn = (/** @type {string} */ a, /** @type {string} */ label) => '<button type="button" class="pjb-btn" data-a="' + a + '">' + label + '</button>';
    bulk.setAttribute('data-kind', kind);
    bulk.innerHTML = btn('all', 'Select all') + (kind === 'archive'
      ? btn('bulk-restore', 'Restore') + btn('bulk-purge', 'Delete for good')
      : btn('bulk-copy', 'Make copies') + btn('bulk-zip', 'Download') + btn('bulk-delete', 'Delete')) + btn('none', 'Clear selection');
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
    if (big && (row.proj || !inAccount())) drawInto(big, row.proj);
    else if (big && acct) {
      big.innerHTML = '<span class="pjb-wait">Loading picture…</span>';
      const mine = gen, id = row.id;
      acct.need(view, id).then((/** @type {any} */ proj) => {
        if (mine !== gen || boxId !== id) return;
        row.proj = proj;
        if (!boxMode) fillBox(row); else if (big.isConnected) drawInto(big, proj);
      }, () => { if (mine === gen && boxId === id && big.isConnected) drawInto(big, null); });
    }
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
    const veil = $('#pjbVeil'), sheet = $('#pjbSheet'), was = boxId, from = asking ? asker : null;
    boxId = ''; boxMode = ''; asking = null; asker = null;
    if (veil) veil.hidden = true;
    if (sheet) sheet.innerHTML = '';
    holdBack(false);
    if (from && from.isConnected && !focusId) from.focus(); else focusTile(focusId || was);
  }

  /** The test site pins a banner to the top of the window in some looks, above every layer. The screen
   * starts below it, so its title and Close button are never underneath. */
  function clearBanner() {
    if (!dlg) return;
    const banner = doc.getElementById('stageBanner');
    let top = 0;
    if (banner && root.getComputedStyle) {
      const cs = root.getComputedStyle(banner), r = banner.getBoundingClientRect();
      if (cs.position === 'fixed' && cs.display !== 'none' && r.height > 0 && r.top <= 0) top = Math.round(r.bottom);
    }
    dlg.style.top = top > 0 ? top + 'px' : '';
  }

  // ---------------- actions ----------------
  function close() {
    if (!dlg || dlg.hidden || opening) return;
    dlg.hidden = true;
    gen++;
    busy(false);
    boxId = ''; boxMode = ''; undoIds = []; sel = []; anchor = null; asking = null;
    if (watcher) watcher.disconnect();
    const grid = $('#pjbGrid'), veil = $('#pjbVeil'), sheet = $('#pjbSheet');
    if (grid) grid.innerHTML = '';
    if (veil) veil.hidden = true;
    if (sheet) sheet.innerHTML = '';
    holdBack(false);
    const back = opener;
    opener = null;
    if (back && back.isConnected && back.focus) back.focus();
    // Nothing to go back to (the opener is gone, or there never was one): the editor, not nowhere. Focus may
    // still read as a button of the screen just hidden; that counts as nowhere.
    if (!doc.activeElement || doc.activeElement === doc.body || dlg.contains(doc.activeElement)) {
      const next = /** @type {HTMLElement | null} */ (doc.querySelector('#hudModes a[aria-current]') || doc.getElementById('stage'));
      if (next && next.focus) next.focus();
    }
  }
  /** The screen closes over a project that is now open: focus goes to the editor. */
  function leave() {
    opener = null;
    close();
  }
  /** @param {string} id */
  async function openProject(id) {
    if (opening) return;
    alertWith('');
    let ok = false, why = '';
    opening = true;
    if (dlg) dlg.setAttribute('aria-busy', 'true');
    try { ok = (await ops().open(id)) === true; } catch (e) { ok = false; why = inAccount() ? String((/** @type {any} */ (e) && /** @type {any} */ (e).message) || '') : ''; }
    opening = false;
    if (dlg) dlg.removeAttribute('aria-busy');
    if (ok) leave(); else alertWith(why || TEXT.openFail);
  }
  /** Delete: the project moves to the archive and can be brought back. `yes` is the answer to "the archive is
   * full"; the account asks that by refusing the first request. @param {Row} row @param {boolean} [yes] */
  function archive(row, yes) {
    settle(ops().archive([row.id], !!yes), (out) => {
      if (!out) { alertWith(failed()); return; }
      if (out.would_drop && out.would_drop.length) { pendingDrop = out.would_drop; paintBox('drop'); return; }
      closeBox();
      paint();
      if (!out.archived.length) { say(TEXT.gone); focusTile(''); return; }
      undoIds = out.archived.slice();
      say('Moved “' + row.name + '” to the archive. It is kept for ' + days() + ' days.', true);
      focusTile('');
    });
  }
  /** Ask before something that cannot be undone. The answer starts on Cancel.
   * @param {{ title: string, text: string, yes: string, run: () => void }} q */
  function ask(q) {
    const veil = $('#pjbVeil'), sheet = $('#pjbSheet');
    if (!veil || !sheet) return;
    asker = /** @type {HTMLElement | null} */ (doc.activeElement);
    asking = q; boxId = ''; boxMode = '';
    sheet.innerHTML = askHtml();
    veil.hidden = false;
    holdBack(true);
    const no = /** @type {HTMLElement | null} */ (sheet.querySelector('#pjbActions [data-a="ask-no"]'));
    if (no) no.focus();
  }
  /** After a bulk action: nothing stays ticked, and focus has somewhere to be. @param {string} text @param {boolean} [undo] */
  function afterBulk(text, undo) {
    sel = []; anchor = null;
    closeBox();
    alertWith('');
    paint();
    say(text, undo);
    focusTile('');
  }
  const plural = (/** @type {number} */ n) => n + (n === 1 ? ' project' : ' projects');
  /** @param {string[]} ids @param {any[]} gone */
  function askDrop(ids, gone) {
    ask({ title: 'The archive is full', yes: 'Delete anyway', run: () => bulkDelete(ids, true),
      text: 'Deleting ' + plural(Math.min(ids.length, archiveMax())) + ' removes the oldest archived ones for good: ' + nameList(gone) + '.' });
  }
  /** @param {string[]} ids @param {boolean} [yes] */
  function bulkDelete(ids, yes) {
    settle(ops().archive(ids, !!yes), (out) => {
      if (!out) { alertWith(failed()); return; }
      if (out.would_drop && out.would_drop.length) { askDrop(ids, out.would_drop); return; }
      if (!out.archived.length) { afterBulk(TEXT.gone); return; }
      undoIds = out.archived.slice();
      afterBulk('Moved ' + plural(out.archived.length) + ' to the archive. They are kept for ' + days() + ' days.' +
        (out.skipped.length ? ' The archive is full, so ' + plural(out.skipped.length) + ' stayed in Projects.' : ''), true);
    });
  }
  /** @param {string} what */
  function bulkAction(what) {
    const ids = sel.slice();
    if (!ids.length) return;
    alertWith('');
    if (what === 'bulk-copy') {
      settle(ops().copy(ids), (made) => {
        if (!made) { alertWith(failed()); return; }
        if (!made.length && made.rejected) { alertWith(TEXT.noRoom); return; }
        afterBulk(made.length ? 'Made ' + (made.length === 1 ? 'a copy.' : made.length + ' copies.') +
          (made.rejected ? ' ' + plural(made.rejected) + ' could not be copied: your account is full.' : '') : TEXT.gone);
      });
    } else if (what === 'bulk-zip') {
      settle(ops().zip(ids), (n) => {
        if (!n) { alertWith((inAccount() && lastFail) || 'The selected projects could not be downloaded.'); return; }
        say(n === 1 ? 'Downloaded 1 project.' : 'Downloaded ' + n + ' projects in one zip file.');
      });
    } else if (what === 'bulk-delete') {
      // The device can tell beforehand what a full archive would lose; the account says so when asked to delete.
      const gone = inAccount() ? [] : dropsFor(ids);
      if (!gone) { alertWith(TEXT.unsure); return; }
      if (!gone.length) { bulkDelete(ids); return; }
      askDrop(ids, gone);
    } else if (what === 'bulk-restore') {
      settle(ops().restore(ids), (back) => {
        if (!back) { alertWith(failed()); return; }
        afterBulk(back.length ? 'Restored ' + plural(back.length) + '.' : TEXT.gone);
      });
    } else if (what === 'bulk-purge') {
      ask({ title: 'Delete ' + plural(ids.length) + ' for good?', yes: 'Delete for good', text: 'This cannot be undone.', run: () => {
        settle(ops().purge(ids), (gone) => {
          if (!gone) { alertWith(failed()); return; }
          afterBulk(gone.length ? 'Deleted ' + plural(gone.length) + ' for good.' : TEXT.gone);
        });
      } });
    }
  }
  /** Tick or untick one tile; with Shift, everything from the last one ticked to this one. @param {string} id @param {boolean} far */
  function pick(id, far) {
    const order = shown.map((r) => r.id);
    sel = far && anchor && sel.indexOf(anchor) !== -1 ? M.range(sel, order, anchor, id) : M.toggle(sel, id);
    anchor = sel.indexOf(id) !== -1 ? id : null;
    paintPicked();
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
    else if (what === 'download') settle(ops().download(row.id), (ok) => { if (!ok) alertWith((inAccount() && lastFail) || 'This project could not be downloaded.'); });
    else if (what === 'copy') {
      settle(ops().copy([row.id]), (made) => {
        if (!made || !made.length) { alertWith(!inAccount() ? TEXT.full : !made ? failed() : made.rejected ? TEXT.noRoom : TEXT.gone); return; }
        closeBox(); paint();
        say('Made a copy: “' + made[0].name + '”.');
        focusTile(made[0].id);
      });
    } else if (what === 'delete') {
      const gone = inAccount() ? [] : dropsFor([row.id]);
      if (!gone) alertWith(TEXT.unsure); else if (gone.length) { pendingDrop = gone; paintBox('drop'); } else archive(row);
    } else if (what === 'delete-yes') archive(row, true);
    else if (what === 'restore') {
      settle(ops().restore([row.id]), (back) => {
        if (!back) { alertWith(failed()); return; }
        closeBox(); paint();
        say(back.length ? 'Restored “' + row.name + '”. It is back in Projects.' : TEXT.gone);
        focusTile('');
      });
    } else if (what === 'purge-yes') {
      settle(ops().purge([row.id]), (gone) => {
        if (!gone) { alertWith(failed()); return; }
        closeBox(); paint();
        say(gone.length ? 'Deleted “' + row.name + '” for good.' : TEXT.gone);
        focusTile('');
      });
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
    const tick = t.closest ? /** @type {HTMLElement | null} */ (t.closest('input[data-pick]')) : null;
    if (tick) { pick(String(tick.getAttribute('data-pick')), /** @type {MouseEvent} */ (e).shiftKey); return; }
    const hit = t.closest ? /** @type {HTMLElement | null} */ (t.closest('[data-a]')) : null;
    if (!hit || !dlg || !dlg.contains(hit) || hit.closest('#authProj')) return;
    const what = String(hit.getAttribute('data-a'));
    if (what === 'close') close();
    else if (waiting) return;                       // one account request at a time; the screen can still be closed
    else if (what === 'place') {
      goTo(String(hit.getAttribute('data-place')));
      const on = $('#pjbPlaces [aria-pressed="true"]');
      if (on) on.focus();
    } else if (what === 'reload') { listFail = ''; paint(); const on = $('[data-view="' + view + '"]'); if (on) on.focus(); }
    else if (what === 'ask-no') closeBox();
    else if (/-yes$/.test(what) && /** @type {MouseEvent} */ (e).detail > 1) return;   // the second click of a double-click decides nothing
    else if (what === 'ask-yes') { if (asking) asking.run(); }
    else if (what === 'all') { sel = M.all(shown.map((r) => r.id)); anchor = null; paintPicked(); }
    else if (what === 'none') { sel = []; anchor = null; paintPicked(); focusTile(''); }
    else if (what.indexOf('bulk-') === 0) bulkAction(what);
    // While anything is ticked, a tile ticks: the box is for one project at a time.
    else if (what === 'box' && sel.length) pick(String(hit.getAttribute('data-id')), /** @type {MouseEvent} */ (e).shiftKey);
    else if (what === 'view') {
      view = hit.getAttribute('data-view') === 'archive' ? 'archive' : 'live';
      sel = []; anchor = null; listFail = '';
      say(''); alertWith(''); paint();
      const on = $('#pjbViews [data-view="' + view + '"]');
      if (on) on.focus();
    } else if (what === 'box') { boxId = String(hit.getAttribute('data-id')); alertWith(''); paintBox(''); }
    else if (what === 'new') host.newBlank(hit, leave);
    else if (what === 'undo') {
      const back = undoIds.slice();
      if (back.length) settle(ops().restore(back), (done) => {
        if (!done) { alertWith(failed()); return; }
        paint(); say(done.length ? 'Restored. It is back in Projects.' : TEXT.gone); focusTile(back[0]);
      });
    } else if (what === 'srv' || what === 'pull') serverAction(hit);
    else if (boxId) boxAction(what);
  }
  function focusables() {
    if (!dlg) return [];
    const scope = boxId || asking ? $('#pjbSheet') : dlg.querySelector('.pjb-box');
    if (!scope) return [];
    return /** @type {HTMLElement[]} */ (Array.from(scope.querySelectorAll('button, input, select, a[href], [tabindex="0"]'))).filter((n) => n.tabIndex >= 0 && n.offsetParent !== null);
  }
  /** Keys stay in the screen: Tab is trapped (in the box while it is open), Escape steps back one layer,
   * and none of it reaches the editor's shortcuts. @param {KeyboardEvent} e */
  function onKey(e) {
    if (!dlg || dlg.hidden) return;
    e.stopPropagation();
    if (opening) { if (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') e.preventDefault(); return; }
    const field = /** @type {HTMLElement | null} */ (e.target);
    if (waiting) {
      // While the account answers nothing new starts, but the keyboard can still leave: Escape closes the
      // screen, the Close button works, and Tab moves as usual.
      const onClose = !!(field && field.closest && field.closest('[data-a="close"]'));
      if (e.key === 'Escape') { e.preventDefault(); closeBox(); close(); return; }
      if ((e.key === 'Enter' || e.key === ' ') && !onClose) { e.preventDefault(); return; }
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (boxMode) boxAction('back'); else if (boxId || asking) closeBox();
      else if (field && field.id === 'pjbSearch' && query) { query = ''; /** @type {HTMLInputElement} */ (field).value = ''; paint(); }
      else if (sel.length) {
        const inBar = !!(field && field.closest && field.closest('#pjbPicked'));
        sel = []; anchor = null; alertWith(''); paintPicked();
        if (inBar) focusTile('');
      } else close();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A') && !boxId && !asking && !(field && /^(INPUT|SELECT|TEXTAREA)$/.test(field.tagName) && /** @type {any} */ (field).type !== 'checkbox')) {
      e.preventDefault();
      sel = M.all(shown.map((r) => r.id)); anchor = null; paintPicked();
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
    if (input) input.addEventListener('input', () => { if (waiting) { input.value = query; return; } query = input.value; say(''); paint(); });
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
    root.addEventListener('resize', () => { if (dlg && !dlg.hidden) clearBanner(); });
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
        view = 'live'; query = ''; boxId = ''; boxMode = ''; undoIds = []; sel = []; anchor = null; asking = null;
        place = 'device'; acct = null; listFail = ''; lastFail = ''; gen++; busy(false);
        const input = /** @type {HTMLInputElement | null} */ ($('#pjbSearch'));
        if (input) input.value = '';
        say('');
        const a = $('#pjbAlert'); if (a) a.textContent = '';
        try { host.store.purgeExpired(); } catch (e) { /* the clean-up runs again next time */ }
      }
      dlg.setAttribute('data-tone', editorTone());
      clearBanner();
      dlg.hidden = false;
      paintExtra();
      paint();
      const first = /** @type {HTMLElement | null} */ (dlg.querySelector('.pjb-open') || $('#pjbSearch'));
      if (first && !dlg.contains(doc.activeElement)) first.focus();
    },
    close: close,
    isOpen: () => !!dlg && !dlg.hidden,
    /** Sign-in changed (js/auth.js says so): the place switch follows, and nobody is left looking at an
     * account they are no longer signed in to, or at another account's projects. */
    sessionChanged() {
      if (!dlg || dlg.hidden) return;
      const n = net(), serial = n && n.serial ? n.serial() : 0;
      if (inAccount() && (!signedIn() || serial !== acctSerial)) { closeBox(); goTo(signedIn() ? 'account' : 'device'); focusTile(''); }
      else paintPlaces();
    },
    /** A project was just saved to the account: its list is read again. */
    accountChanged() {
      if (!dlg || dlg.hidden || !acct) return;
      // Not being looked at: forget it, and it is read afresh when the account is next shown.
      if (!inAccount()) { acct = null; return; }
      if (waiting) return;
      const mine = gen;
      acct.load('live', true).then(() => { if (mine === gen && inAccount() && view === 'live' && !boxId && !asking) paint(); }, () => { /* the list on screen stays */ });
    },
  };
  root.ProjectsBrowser = api;
})(typeof window !== 'undefined' ? window : globalThis);
