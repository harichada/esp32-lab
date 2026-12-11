/* The home page: a welcome, one featured circuit, the boards, saved projects and three examples.
 * It lies over the editor, which keeps running underneath, so "Continue building" only uncovers it.
 * Shown when the admin's "Home page" switch is on, in the classic look and the Glass HUD.
 * Decisions live in js/home/state.js, the circuit picture in js/home/preview.js, the examples dialog in js/examples/browser.js. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const doc = root.document;
  const S = root.HomeState, V = root.HomePreview;
  if (!doc || !S || !V || !root.Features || !root.Features.on('home')) return;
  const ui = String(doc.documentElement.getAttribute('data-ui') || '');
  if (ui !== '' && ui !== '6') return;

  const COVER = ['#top', '#main', '#legalFoot', '#benchPhone', '#hudBar', '#hudBoards', '#mDial', '#boardHome'];
  const MODES = ['workbench', 'boards', 'learn', 'quiz', 'compare'];
  const BOLT = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M13 2L4 14h7l-1 8 9-12h-7z" fill="currentColor"/></svg>';
  const ARROW = ' <span aria-hidden="true">↗</span>';
  /** @type {HTMLElement | null} */ let el = null;
  let open = false, picked = '', dialogTimer = 0;
  /** @type {HTMLElement[]} */ let covered = [];
  const watcher = root.MutationObserver ? new root.MutationObserver(() => cover()) : null;

  /** @param {any} s */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
  const app = () => root.app;
  const hud = () => ui === '6';
  const picoOn = () => !!(root.Boards && root.Boards.picoEnabled && root.Boards.picoEnabled());
  /** @param {string} key */
  const blocked = (key) => !!root.Features.exampleBlocked(key);
  /** @param {string} key */
  function exampleProject(key) {
    const E = root.Examples;
    try { return E && E.EX && E.EX[key] ? E.EX[key]() : null; } catch (e) { return null; }
  }
  function currentProject() {
    const a = app();
    if (!a || !a.store) return null;
    let id = '', proj = null;
    try { id = a.store.current() || ''; proj = id ? a.store.get(id) : null; } catch (e) { proj = null; }
    if (!proj) return null;
    return { id: id, name: proj.name || '', kind: root.Boards ? root.Boards.boardKind(proj) : 'esp32', proj: proj };
  }
  function storedTheme() {
    try { const t = root.clStorage.local.getItem('esp32lab.theme'); return t === 'dark' || t === 'light' ? t : ''; } catch (e) { return ''; }
  }

  /** The circuit picture, or '' when the project cannot be drawn; one bad project must not blank the page.
   * @param {any} proj @param {{ label?: string }} [opts] */
  function picture_(proj, opts) {
    if (!proj) return '';
    try { return V.circuitSvg(proj, opts) || ''; } catch (e) { return ''; }
  }

  // ---------------- markup ----------------
  /** @param {string} name a menu item's drawing, decoration beside its label */
  const navIcon = (name) => (root.NavIcons ? root.NavIcons.svg(name, 'home-nav-ic') : '');
  /** The same menu as the editor's bar, in the same order, with Home marked as the page you are on.
   * The Glass HUD offers every lab mode; the classic look has the editor, and Learn and Compare where they exist. */
  function tabList() {
    /** @type {string[][]} */ const all = [['boards', 'Boards'], ['workbench', 'Workbench'], ['learn', 'Learn'], ['quiz', 'Quiz'], ['compare', 'Compare']];
    if (hud()) return all.filter((t) => !(root.Features.modeOff && root.Features.modeOff(t[0])));
    return all.filter((t) => t[0] === 'workbench' || (t[0] === 'learn' && canLearn()) || (t[0] === 'compare' && canCompare()));
  }
  function tabsHtml() {
    return '<ul><li class="home-tab-home"><a href="#home" data-home="top" aria-current="page">' + navIcon('home') + '<span class="home-tab-t">Home</span></a></li>' +
      tabList().map((t) => '<li><a href="#' + t[0] + '" data-home="mode" data-mode="' + t[0] + '">' + navIcon(t[0]) + '<span class="home-tab-t">' + t[1] + '</span></a></li>').join('') + '</ul>';
  }
  function barHtml() {
    return '<header class="home-bar"><a class="home-brand" href="#home" data-home="top" aria-label="Open Source Box home">' + (root.OSBBrand && root.OSBBrand.on ? root.OSBBrand.logo() : '<span class="home-logo">' + BOLT + '</span><span>Open Source Box</span>') + '</a>' +
      '<nav id="homeTabs" class="home-tabs" aria-label="Lab modes">' + tabsHtml() + '</nav><span class="home-spring"></span>' +
      '<div class="home-nav">' + (root.SupportCta ? root.SupportCta.home() : '') + '<button type="button" data-home="examples">' + navIcon('examples') + '<span>Examples</span></button>' +
      '<button type="button" data-home="projects">' + navIcon('projects') + '<span>Projects</span></button>' +
      '<div class="home-more"><button type="button" id="homeMore" aria-haspopup="true" aria-expanded="false" aria-controls="homeMoreMenu" data-home="more">' + navIcon('more') + '<span>More</span></button>' +
      '<div id="homeMoreMenu" class="home-menu" role="group" aria-label="More" hidden>' + (root.SupportCta ? root.SupportCta.menuItem('home') : '') +
      '<button type="button" data-home="search">Command search <kbd>Ctrl K</kbd></button>' +
      '<button type="button" data-home="keys">Keyboard shortcuts</button>' +
      '<button type="button" data-home="theme">Switch light / dark theme</button></div></div></div></header>';
  }
  /** @param {any} f the featured state @param {any} proj the project it shows */
  function studioHtml(f, proj) {
    const boardName = root.Boards && root.Boards.INFO[f.board] ? root.Boards.INFO[f.board].title : 'ESP32 DevKit';
    const picture = picture_(proj, { label: (f.mode === 'continue' ? f.title : boardName + ' starter circuit') });
    const fallback = !picture && root.Boards ? root.Boards.art(f.board) : '';
    const primary = f.action ? '<button type="button" class="home-primary" data-home="go">' + esc(f.action) + ARROW + '</button>' : '';
    const count = proj ? S.countLine(S.counts(proj)) : '';
    return '<section class="home-studio" aria-labelledby="homeStudioTitle"><div class="home-studio-copy">' +
      '<h2 id="homeStudioTitle">' + esc(f.title) + '</h2><p class="home-runtime">' + esc(f.runtime) + '</p><p class="home-text">' + esc(f.text) + '</p>' +
      '<div class="home-actions">' + primary + '<button type="button" class="home-secondary" data-home="blank">New blank project</button></div>' +
      '<p class="home-foot-note"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 3h11l3 3v15H5z M8 3v6h7V3 M8 21v-7h8v7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>' +
      'Examples stay intact. Your edits become a local copy.</p></div>' +
      '<figure class="home-figure"><div class="home-figure-head"><span>Circuit preview</span><span>' + esc(boardName) + '</span></div>' +
      '<div class="home-figure-art">' + (picture || fallback) + '</div>' +
      '<figcaption><span class="home-num">' + esc(count) + '</span><button type="button" class="home-link" data-home="go">Open to edit, wire &amp; run' + ARROW + '</button></figcaption></figure></section>';
  }
  /** @param {string} board the selected board */
  function shelfHtml(board) {
    const B = root.Boards;
    if (!B) return '';
    const n = (/** @type {string} */ id) => S.plural(B.count(id), 'example');
    /** @param {string} id @param {string} title @param {string} line @param {string} meta @param {string} enter @param {boolean} on */
    const card = (id, title, line, meta, enter, on) =>
      '<button type="button" class="home-card' + (on ? ' is-on' : '') + '" data-home="board" data-board="' + id + '"' + (id === 'picow' ? '' : ' aria-pressed="' + on + '"') + '>' +
      '<span class="home-card-art">' + B.art(id === 'esp32' ? 'esp32' : 'pico') + '</span><span class="home-card-copy"><strong>' + esc(title) + '</strong>' +
      '<span class="home-card-line">' + esc(line) + '</span><span class="home-card-meta">' + esc(meta) + '</span>' +
      '<span class="home-card-enter">' + esc(enter) + ' <span aria-hidden="true">→</span></span></span></button>';
    let cards = card('esp32', B.INFO.esp32.title, B.INFO.esp32.line, 'Arduino C++ · ' + n('esp32'), 'Explore this board', board === 'esp32');
    if (picoOn()) {
      cards += card('pico', B.INFO.pico.title, B.INFO.pico.line, 'Browser JavaScript · ' + n('pico'), 'Explore this board', board === 'pico') +
        card('picow', 'Raspberry Pi Pico W', 'Pico W layout. Browser simulation; radio is not emulated.', 'Browser JavaScript · ' + n('pico'), 'Start a Pico W circuit', false);
    }
    const learn = canLearn() ? '<button type="button" class="home-outline" data-home="learn">Learn this board</button>' : '';
    const compare = canCompare() ? '<button type="button" class="home-link" data-home="compare">Compare boards</button>' : '';
    return '<section class="home-shelf" aria-labelledby="homeShelfTitle"><div class="home-head"><div><h2 id="homeShelfTitle">Choose your board</h2>' +
      '<p>Your tools. Your starting point.</p></div><div class="home-head-actions">' + compare + learn + '</div></div><div class="home-cards">' + cards + '</div></section>';
  }
  function savedHtml() {
    const a = app();
    let list = [];
    try { list = a && a.store ? S.recent(a.store.list()) : []; } catch (e) { list = []; }
    if (!list.length) return '';
    const rows = list.map((p) => '<li><button type="button" class="home-row" data-home="project" data-id="' + esc(p.id) + '">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 6h7l2 2h9v11H3z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>' +
      '<span class="home-row-name">' + esc(p.name) + '</span><span class="home-row-when">' + esc(S.savedLine(p.updated)) + '</span></button></li>').join('');
    return '<section class="home-saved" aria-labelledby="homeSavedTitle"><div class="home-head"><h2 id="homeSavedTitle">Back to your ideas</h2>' +
      '<button type="button" class="home-link" data-home="projects">All projects <span aria-hidden="true">→</span></button></div><ul class="home-rows">' + rows + '</ul></section>';
  }
  /** The first sentence of an example's own notes. @param {any} proj */
  function firstLine(proj) {
    const text = String((proj && proj.notes) || '').replace(/\s+/g, ' ').trim();
    const end = text.search(/[.!?](\s|$)/);
    return end > 0 ? text.slice(0, end + 1) : text;
  }
  function sparkHtml() {
    const E = root.Examples, B = root.Boards;
    const items = S.inspiration(E && E.LIST, blocked);
    if (!items.length) return '';
    const cards = items.map((it) => {
      const proj = exampleProject(it.key);
      const level = B && proj ? B.levelOf(it.key, proj.parts) : '';
      const runtime = proj && proj.mode === 'js' ? 'JavaScript' : 'Arduino C++';
      return '<button type="button" class="home-spark" data-home="example" data-ex="' + esc(it.key) + '"><span class="home-spark-art">' + picture_(proj) + '</span>' +
        '<strong>' + esc(it.name) + '</strong><span class="home-spark-line">' + esc(firstLine(proj)) + '</span>' +
        '<span class="home-card-meta">' + esc((level ? level + ' · ' : '') + runtime) + '</span></button>';
    }).join('');
    return '<section class="home-sparks" aria-labelledby="homeSparkTitle"><div class="home-head"><div><h2 id="homeSparkTitle">A spark for your next project</h2>' +
      '<p>Start small. Follow your curiosity.</p></div><button type="button" class="home-link" data-home="examples">Explore all examples <span aria-hidden="true">→</span></button></div>' +
      '<div class="home-spark-grid">' + cards + '</div></section>';
  }
  function featuredNow() {
    const cur = currentProject();
    const f = S.featured({ picked: picked, picoOn: picoOn(), current: cur, blocked: blocked });
    const proj = f.mode === 'continue' && cur ? cur.proj : (f.starter ? exampleProject(f.starter) : null);
    return { f: f, proj: proj };
  }
  let tabsShown = '';
  function paint() {
    if (!el) return;
    const now = featuredNow();
    const main = el.querySelector('#homeMain');
    if (!main) return;
    // The menu follows the switches and the look, which are known only once the editor has loaded.
    const tabs = el.querySelector('#homeTabs'), want = tabsHtml();
    if (tabs && tabsShown !== want) { tabs.innerHTML = want; tabsShown = want; }
    main.innerHTML = '<section class="home-welcome"><div><h1 id="homeTitle" tabindex="-1">Make your next idea work.</h1>' +
      '<p>Build a circuit. Write the code. See what happens.</p></div><button type="button" class="home-quiet" data-home="editor">Open editor' + ARROW + '</button></section>' +
      studioHtml(now.f, now.proj) + shelfHtml(now.f.board) + savedHtml() + sparkHtml() +
      '<footer class="home-end"><span>Open Source Box</span><span>A little curiosity goes a long way.</span>' + (root.Sponsor ? root.Sponsor.row('home') : '') +
      '<button type="button" class="home-link" data-home="examples">Browse examples <span aria-hidden="true">→</span></button></footer>';
  }

  // ---------------- actions ----------------
  const canLearn = () => hud() ? !root.Features.modeOff('learn') && !!root.HudShell : !!root.Lessons;
  const canCompare = () => hud() ? !root.Features.modeOff('compare') && !!root.HudShell : !!root.Compare;
  /** Leave the home for the editor, or for another Glass HUD mode. @param {string} [mode] */
  function leave(mode) {
    hide();
    const target = mode || 'workbench';
    // Opening a circuit can rewrite the address. Put the home's name back on this entry first, so Back returns here.
    try {
      if (String(root.location.hash).replace(/^#/, '') !== 'home' && MODES.indexOf(String(root.location.hash).replace(/^#/, '')) < 0) {
        root.history.replaceState(root.history.state, '', root.location.pathname + root.location.search + '#home');
      }
    } catch (e) { /* Back then goes wherever the browser decides */ }
    if (hud() && root.HudShell && root.HudShell.router) root.HudShell.router.go(target);
    if (String(root.location.hash).replace(/^#/, '') !== target) root.location.hash = '#' + target;
    const next = /** @type {HTMLElement | null} */ (doc.querySelector('#hudModes a[aria-current], #bRun'));
    if (next && next.focus) next.focus();   // focus was on a button that is now hidden
  }
  /** Run something that loads a circuit; the home closes only when it did. @param {() => any} load */
  async function loadThenLeave(load) {
    let ok = false;
    try { ok = (await load()) === true; }   // false or nothing means nothing was opened (a locked example, a missing project)
    catch (e) { if (app() && app().cmd) app().cmd.toast('That could not be opened. Try again.', true); ok = false; }
    if (ok) leave();
  }
  function go() {
    const now = featuredNow(), a = app();
    if (!a) return;
    if (now.f.mode === 'continue') {
      if (a.proj && a.proj.id === now.f.project) { leave(); return; }
      loadThenLeave(() => a.openProject(now.f.project));
    } else if (now.f.starter) loadThenLeave(() => a.cmd.loadExample(now.f.starter));
    else blank(now.f.board);
  }
  /** @param {string} board esp32, pico or picow */
  function blank(board) {
    const a = app(), E = root.Examples;
    if (!a || !E) return;
    loadThenLeave(() => {
      const made = board === 'picow' ? S.asPicoW(E.newBlank('pico')) : E.newBlank(board === 'pico' ? 'pico' : 'esp32');
      return a.importProject(made);
    });
  }
  /** A legacy dialog can open another circuit; when it has, the home gets out of the way. @param {(() => void) | null} show */
  function viaDialog(show) {
    const a = app();
    if (!a) return;
    const before = a.proj;   // a newly opened circuit is a new object, whether or not it has a saved id
    if (show) show();
    let ticks = 0, closedFor = 0;   // a circuit chosen in the dialog can finish loading a moment after the dialog closes
    stopWatching();
    const timer = dialogTimer = root.setInterval(() => {
      const dlgOpen = !!doc.querySelector('#projDlg:not([hidden]), #cmdk:not([hidden])');
      const changed = !!a.proj && a.proj !== before;
      if (changed && open) leave();
      closedFor = dlgOpen ? 0 : closedFor + 1;
      if (changed || closedFor > 16 || ++ticks > 1200 || !open) { root.clearInterval(timer); if (dialogTimer === timer) dialogTimer = 0; }
    }, 250);
  }
  /** Closing the home ends any wait on a dialog, so a later visit to the home is not closed by an old one. */
  function stopWatching() { if (dialogTimer) { root.clearInterval(dialogTimer); dialogTimer = 0; } }
  /** The featured board, or the ESP32 when the Pico is switched off. */
  const shownBoard = () => { const b = featuredNow().f.board; return b === 'pico' && !picoOn() ? 'esp32' : b; };
  /** @param {string} kind learn or compare */
  function study(kind) {
    const board = shownBoard();
    if (hud()) { if (root.HudShell && root.HudShell.setBoard) root.HudShell.setBoard(board); leave(kind); return; }
    leave();
    if (kind === 'learn' && root.Lessons) root.Lessons.open(board);
    if (kind === 'compare' && root.Compare) root.Compare.open();
  }
  /** @param {boolean} [show] */
  function menu(show) {
    const m = doc.getElementById('homeMoreMenu'), b = doc.getElementById('homeMore');
    if (!m || !b) return;
    const next = show == null ? m.hidden : show;
    m.hidden = !next;
    b.setAttribute('aria-expanded', String(next));
    if (next) { const first = m.querySelector('a, button'); if (first) first.focus(); }
  }
  function tone() {
    if (!el) return;
    const stored = storedTheme();
    el.setAttribute('data-tone', stored || 'light');   // a saved choice wins; a first visit gets the ivory page
  }
  /** @param {Event} e */
  function onClick(e) {
    const t = /** @type {HTMLElement} */ (e.target);
    const hit = /** @type {HTMLElement | null} */ (t.closest ? t.closest('[data-home]') : null);
    if (!hit || !el || !el.contains(hit)) { menu(false); return; }
    const what = hit.getAttribute('data-home'), a = app();
    if (what !== 'more') menu(false);
    if (what === 'top') { e.preventDefault(); el.scrollTop = 0; const h = doc.getElementById('homeTitle'); if (h) h.focus(); return; }
    if (what === 'more') { menu(); return; }
    if (!a || !a.cmd) return;
    if (what === 'mode') {
      const m = /** @type {MouseEvent} */ (e);
      if (m.ctrlKey || m.metaKey || m.shiftKey || m.altKey) return;   // a new tab or window is the browser's to open
      e.preventDefault();
      const mode = String(hit.getAttribute('data-mode'));
      if (mode === 'learn' || mode === 'compare') study(mode); else leave(hud() ? mode : undefined);
      return;
    }
    if (what === 'editor') leave();
    else if (what === 'go') go();
    else if (what === 'blank') blank(featuredNow().f.board);
    else if (what === 'board') {
      const id = String(hit.getAttribute('data-board'));
      if (id === 'picow') { blank('picow'); return; }
      picked = id === 'pico' ? 'pico' : 'esp32';
      if (root.Boards && root.Boards.remember) root.Boards.remember(picked);
      paint();
      const again = /** @type {HTMLElement | null} */ (el.querySelector('[data-board="' + picked + '"]'));
      if (again) again.focus();
    }
    else if (what === 'project') loadThenLeave(() => a.openProject(String(hit.getAttribute('data-id'))));
    else if (what === 'example') loadThenLeave(() => a.cmd.loadExample(String(hit.getAttribute('data-ex'))));
    else if (what === 'projects') viaDialog(() => a.cmd.projects());
    else if (what === 'examples') { if (root.ExamplesBrowser) root.ExamplesBrowser.open({ hint: shownBoard(), tone: storedTheme() || 'light', opened: () => leave() }); }
    else if (what === 'search') viaDialog(() => a.openCommandPalette && a.openCommandPalette());
    else if (what === 'keys') { const k = doc.getElementById('bKeys'); if (k) k.click(); }
    else if (what === 'theme') { const b = doc.getElementById('bTheme'); if (b) b.click(); tone(); }
    else if (what === 'learn' || what === 'compare') study(what);
  }
  /** @param {KeyboardEvent} e */
  function onKey(e) {
    const m = doc.getElementById('homeMoreMenu');
    if (e.key === 'Escape' && m && !m.hidden) { menu(false); const b = doc.getElementById('homeMore'); if (b) b.focus(); e.stopPropagation(); }
  }

  // ---------------- show and hide ----------------
  function mount() {
    if (el) return;
    el = doc.createElement('div');
    el.id = 'home';
    el.hidden = true;
    el.innerHTML = barHtml() + '<main id="homeMain" aria-labelledby="homeTitle"></main>';
    doc.body.appendChild(el);
    el.addEventListener('click', onClick);
    el.addEventListener('keydown', onKey);
  }
  function show() {
    mount();
    if (!el || open) return;
    picked = '';
    tone();
    try { paint(); }
    catch (e) { if (root.LabDiag) root.LabDiag.log('home', 'The home page could not be drawn.', String(e), 'error'); return; }   // the editor stays in view
    open = true;
    covered = [];
    cover();
    doc.body.classList.add('home-open');
    el.hidden = false;
    el.scrollTop = 0;
  }
  /** Make everything under the home unreachable. The Glass HUD lifts its own covers as it starts, and builds
   * its bar late, so this runs again whenever one of them changes while the home is showing. */
  function cover() {
    if (!open) return;
    for (const sel of COVER) {
      const node = /** @type {HTMLElement | null} */ (doc.querySelector(sel));
      if (!node) continue;
      if (!node.hasAttribute('inert')) { node.setAttribute('inert', ''); if (covered.indexOf(node) < 0) covered.push(node); }
      if (watcher && !node.getAttribute('data-home-watch')) { node.setAttribute('data-home-watch', '1'); watcher.observe(node, { attributes: true, attributeFilter: ['inert'] }); }
    }
  }
  function hide() {
    if (!el || !open) return;
    open = false;
    stopWatching();
    el.hidden = true;
    doc.body.classList.remove('home-open');
    for (const node of covered) node.removeAttribute('inert');
    covered = [];
  }
  function onHash() {
    const hash = String(root.location.hash || '').replace(/^#/, '');
    if (hash === 'home') { const was = open; show(); if (!was && open) { const h = doc.getElementById('homeTitle'); if (h) h.focus(); } }
    else if (MODES.indexOf(hash) >= 0 || !hash) hide();   // Back to an address with no hash is the editor again
  }
  /** True for the first page load in this browser tab; later loads in the tab are reloads or returns. */
  function freshVisit() {
    try {
      const box = root.clStorage.session;
      if (box.getItem('esp32lab.homeSeen')) return false;
      box.setItem('esp32lab.homeSeen', '1');
      return true;
    } catch (e) { return false; }
  }
  const fresh = freshVisit();
  const landing = () => S.isLanding({ on: true, ui: ui, search: root.location.search, hash: root.location.hash, fresh: fresh });

  /** The editor's own logo becomes the way back to the home. */
  function linkBrand() {
    for (const brand of doc.querySelectorAll('#top .brand, #hudBar .hud-brand')) {
      if (brand.getAttribute('data-home-link')) continue;
      brand.setAttribute('data-home-link', '1');
      brand.setAttribute('role', 'link');
      brand.setAttribute('tabindex', '0');
      brand.setAttribute('aria-label', 'Open Source Box home');
      const goHome = () => { root.location.hash = '#home'; };
      brand.addEventListener('click', goHome);
      brand.addEventListener('keydown', (/** @type {any} */ e) => { if (e.key === 'Enter') goHome(); });
    }
  }
  /** Paint again once the app, its examples and the Glass HUD bar exist. */
  function whenReady() {
    let tries = 0;
    const timer = root.setInterval(async () => {
      const a = app();
      if (!(a && a.cmd) && ++tries < 200) return;
      root.clearInterval(timer);
      linkBrand();
      if (a && a.ensureExamples) { try { await a.ensureExamples(); } catch (e) { /* the page still shows the boards and projects */ } }
      if (root.Boards && root.Boards.tagAll) root.Boards.tagAll();
      linkBrand();
      cover();
      if (open) paint();
    }, 50);
  }

  root.addEventListener('hashchange', onHash);
  // Ctrl+K works on the home too; what the palette opens is watched the same way as the home's own buttons.
  root.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
    if (open && (e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) root.setTimeout(() => viaDialog(null), 0);
  });
  // The Glass HUD builds its bar after this script runs: cover it and link its logo when it appears.
  if (root.MutationObserver) new root.MutationObserver(() => { linkBrand(); cover(); }).observe(doc.body, { childList: true });
  if (landing()) {
    // Name this history entry, so Back from the editor returns here whatever the editor does to the address.
    try { if (String(root.location.hash) !== '#home') root.history.replaceState(root.history.state, '', root.location.pathname + root.location.search + '#home'); } catch (e) { /* the home still shows */ }
    show();
  }
  whenReady();
  root.HomeView = { show: show, hide: hide, isOpen: () => open, repaint: paint };
})(typeof window !== 'undefined' ? window : globalThis);
