/* Glass HUD shell (data-ui="6"): the floating top bar, the mode routes, and the board
 * explorer mount. It sits over the existing page. Every legacy element and id stays in
 * the document; the bar's buttons call the same commands the legacy toolbar calls. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const doc = /** @type {Document} */ (root.document);
  if (!doc || doc.documentElement.getAttribute('data-ui') !== '6') return;

  const TABS = [['boards', 'Boards'], ['workbench', 'Workbench'], ['learn', 'Learn'], ['quiz', root.Features && root.Features.on('assemble') ? 'Quiz & Assemble' : 'Quiz'], ['compare', 'Compare']].filter((t) => !(root.Features && root.Features.modeOff(t[0])));
  /** A menu item's drawing; decoration beside its label. @param {string} name */
  const tabIcon = (name) => (root.NavIcons ? root.NavIcons.svg(name, 'hud-tab-ic') : '');
  /** The way back to the home page, first in the menu, when the home page is on. It is a link, not a lab mode. */
  const homeTab = () => (root.Features && root.Features.on('home')
    ? '<li class="hud-tab-home"><a href="#home" data-home-tab="1">' + tabIcon('home') + '<span class="hud-tab-t">Home</span></a></li>' : '');
  const BOARD_TITLES = { esp32: 'ESP32-WROOM-32 DevKit', pico: 'RP2040 Raspberry Pi Pico' };
  /** Legacy regions that sit under the explorer and must not take focus while it covers them. */
  const COVERED = ['#top', '#main', '#legalFoot', '#benchPhone'];
  /** @type {ReturnType<typeof import('./router.js').start> | null} */
  let router = null;
  let board = /** @type {Lab.BoardId} */ ('esp32');
  let lifecycle = /** @type {Lab.EventPayloads['lifecycle']} */ ({ state: 'idle', kind: null, text: 'Idle' });

  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const bridge = () => /** @type {Lab.Bridge | null} */ (root.LabStateBridge || null);

  function availableBoards() {
    const B = root.Boards;
    const list = B && B.available ? B.available() : ['esp32'];
    return /** @type {Lab.BoardId[]} */ (list.filter((/** @type {string} */ id) => id === 'esp32' || id === 'pico'));
  }
  function initialBoard() {
    const B = root.Boards, list = availableBoards();
    let id = '';
    try { id = B && B.readStore ? String(B.readStore() || '') : ''; } catch (e) { id = ''; }
    if (!id && root.app && root.app.proj && B && B.boardKind) id = String(B.boardKind(root.app.proj));
    return /** @type {Lab.BoardId} */ (list.indexOf(/** @type {Lab.BoardId} */ (id)) >= 0 ? id : 'esp32');
  }

  function buildBar() {
    const bar = doc.createElement('div');
    bar.id = 'hudBar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Lab controls');
    bar.innerHTML =
      '<span class="hud-brand">' + (root.OSBBrand && root.OSBBrand.on ? root.OSBBrand.logo() : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2L4 14h7l-1 8 9-12h-7z" fill="currentColor"/></svg><span>Open Source Box</span>') + '</span>' +
      '<label class="hud-board"><span class="sr-only">Active board</span><select id="hudBoard"></select></label>' +
      '<nav id="hudModes" aria-label="Lab modes"><ul>' + homeTab() + TABS.map((t) =>
        '<li><a href="#' + t[0] + '" data-mode="' + t[0] + '">' + tabIcon(t[0]) + '<span class="hud-tab-t">' +
        t[1].replace(/ (&.*)$/, '<span class="hud-tab-more"> $1</span>').replace('&', '&amp;') + '</span></a></li>').join('') + '</ul></nav>' +
      '<span class="hud-spring"></span>' +
      '<button type="button" id="hudRun" class="hud-primary"><span class="hud-run-ic" aria-hidden="true">▶</span><span id="hudRunText">Run</span></button>' +
      '<span id="hudBadge" class="hud-badge" data-state="idle">Idle</span>' +
      '<button type="button" id="hudExamples" class="hud-btn">Examples</button>' +
      '<button type="button" id="hudCmdk" class="hud-btn" aria-label="Command palette" aria-keyshortcuts="Control+K"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/></svg><span class="hud-lbl" aria-hidden="true">Commands</span><kbd aria-hidden="true">Ctrl K</kbd></button>' +
      '<button type="button" id="hudTheme" class="hud-btn hud-icon" aria-label="Toggle light or dark theme"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5"/></svg></button>' +
      ((root.SupportCta && root.SupportCta.header()) || (root.Sponsor ? root.Sponsor.button() : '')) +
      '<button type="button" id="hudHelp" class="hud-btn hud-icon" aria-label="Help (opens in a new tab)" title="Help (opens in a new tab)"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1 1-1.1 1.8M12 17h.01"/></svg></button>' +
      '<button type="button" id="hudSignIn" class="hud-btn" hidden>Sign in</button>' +
      '<svg id="hudTrace" aria-hidden="true" focusable="false"><path pathLength="1"/><circle r="3.2"/></svg>';
    doc.body.insertBefore(bar, doc.body.firstChild);

    const stage = doc.createElement('section');
    stage.id = 'hudBoards';
    stage.setAttribute('aria-labelledby', 'hudBoardsTitle');
    stage.hidden = true;
    doc.body.insertBefore(stage, bar.nextSibling);
    return { bar: bar, stage: stage };
  }

  function paintBoards() {
    const sel = /** @type {HTMLSelectElement} */ (byId('hudBoard'));
    sel.textContent = '';
    for (const id of availableBoards()) {
      const opt = doc.createElement('option');
      opt.value = id; opt.textContent = BOARD_TITLES[id];
      sel.appendChild(opt);
    }
    sel.value = board;
  }
  function paintExamples() {
    const B = root.Boards;
    let n = -1;
    try { n = B && B.count && root.Examples ? B.count(board) : -1; } catch (e) { n = -1; }
    byId('hudExamples').textContent = n >= 0 ? 'Examples (' + n + ')' : 'Examples';
  }
  function paintRun() {
    const busy = lifecycle.state === 'compiling', live = lifecycle.state === 'running';
    const run = byId('hudRun'), badge = byId('hudBadge');
    run.dataset.state = lifecycle.state;
    byId('hudRunText').textContent = live || busy ? 'Stop' : 'Run';
    (/** @type {HTMLElement} */ (run.querySelector('.hud-run-ic'))).textContent = live || busy ? '■' : '▶';
    // Short enough to fit the bar. The tooltip carries the full sentence.
    const runtime = lifecycle.kind === 'qemu' ? ' · QEMU' : lifecycle.kind === 'js' ? ' · JS' : lifecycle.kind === 'rp2040' ? ' · RP2040' : '';
    const long = lifecycle.kind === 'qemu' ? 'Real firmware running in QEMU. ' : lifecycle.kind === 'js' ? 'Sketch running in the in-browser JavaScript runtime. ' : lifecycle.kind === 'rp2040' ? 'Real firmware running on the in-browser RP2040 emulator. ' : '';
    const text = live ? 'Running' + runtime : busy ? 'Compiling' : lifecycle.state === 'error' ? 'Error' : 'Idle';
    badge.dataset.state = lifecycle.state;
    badge.textContent = text;
    badge.title = long + (lifecycle.text || text);
  }
  function paintSignIn() {
    const legacy = doc.getElementById('bSignIn'), mine = byId('hudSignIn');
    mine.hidden = !legacy;
    if (legacy) mine.textContent = (legacy.textContent || '').trim() || 'Sign in';
  }

  /** @param {boolean} covered */
  function cover(covered) {
    for (const sel of COVERED) {
      const el = /** @type {any} */ (doc.querySelector(sel));
      if (!el) continue;
      el.inert = covered;
      if (covered) el.setAttribute('aria-hidden', 'true'); else el.removeAttribute('aria-hidden');
    }
  }
  function closeLearnPanel() {
    const panel = doc.getElementById('learnPanel');
    if (panel && !panel.hidden) panel.hidden = true;
  }

  // ---------------- the bar's lower edge, drawn as a board trace ----------------
  const TRACE_BASE = 11, TRACE_RISE = 6;   // px inside the 12 px strip: where the trace runs, and how far it steps up under a tab
  let traceKey = '';
  /** Route the trace under the current tab. @param {boolean} [redraw] play the routing animation (a tab was chosen) */
  function routeTrace(redraw) {
    const svg = doc.getElementById('hudTrace'), bar = doc.getElementById('hudBar');
    if (!svg || !bar) return;
    const path = /** @type {SVGPathElement} */ (svg.querySelector('path')), via = /** @type {SVGCircleElement} */ (svg.querySelector('circle'));
    const tab = doc.querySelector('#hudModes a[aria-current="page"]'), nav = doc.getElementById('hudModes');
    const b = bar.getBoundingClientRect(), w = Math.round(b.width);
    let d = 'M0,' + TRACE_BASE + 'H' + w, showVia = false, cx = 0;
    if (tab && nav) {
      const t = tab.getBoundingClientRect(), n = nav.getBoundingClientRect();
      // The step is drawn only when the tabs are the bar's bottom row and the tab is not scrolled out of its strip.
      const x1 = Math.round(Math.max(t.left, n.left) - b.left), x2 = Math.round(Math.min(t.right, n.right) - b.left);
      if (b.bottom - t.bottom <= 16 && x2 - x1 >= 24) {
        const top = TRACE_BASE - TRACE_RISE;
        d = 'M0,' + TRACE_BASE + 'H' + (x1 - TRACE_RISE) + 'L' + x1 + ',' + top + 'H' + x2 + 'L' + (x2 + TRACE_RISE) + ',' + TRACE_BASE + 'H' + w;
        showVia = true; cx = Math.round((x1 + x2) / 2);
      }
    }
    if (d === traceKey && !redraw) return;
    traceKey = d;
    path.setAttribute('d', d);
    via.style.display = showVia ? '' : 'none';
    if (showVia) { via.setAttribute('cx', String(cx)); via.setAttribute('cy', String(TRACE_BASE - TRACE_RISE)); }
    if (redraw) {
      svg.classList.remove('is-drawing');
      void svg.getBoundingClientRect();   // restart the animation
      svg.classList.add('is-drawing');
    }
  }
  function watchTrace() {
    const again = () => routeTrace(false);
    root.addEventListener('resize', again);
    const nav = doc.getElementById('hudModes'), bar = doc.getElementById('hudBar');
    if (nav) nav.addEventListener('scroll', again, { passive: true });
    // The bar's contents change width (the status badge, the sign-in button, late fonts), which moves the tabs.
    if (bar && typeof root.ResizeObserver === 'function') {
      const ro = new root.ResizeObserver(again);
      bar.querySelectorAll(':scope > :not(svg)').forEach((/** @type {Element} */ el) => ro.observe(el));
    }
    if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(again, () => {});
  }

  /** @param {string} mode */
  function applyMode(mode) {
    doc.body.dataset.hudMode = mode;
    doc.querySelectorAll('#hudModes a').forEach((a) => {
      if (a.getAttribute('data-mode') === mode) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    routeTrace(true);
    const explorer = root.HudExplorer, stage = byId('hudBoards');
    const overBoard = mode !== 'workbench';
    stage.hidden = !overBoard;
    cover(overBoard);
    try {
        // The comparison is a table over the whole stage, so the 3D board does not draw behind it.
        if (explorer) { if (overBoard && mode !== 'compare') { explorer.setBoard(board); explorer.show(); } else explorer.hide(); }
      const bench = root.HudWorkbench;
      if (bench) { if (overBoard) bench.leave(); else bench.enter(); }
    } catch (e) {
      if (root.LabDiag) root.LabDiag.log('ui', 'The board explorer could not be shown.', String(e), 'error');
    }
    closeLearnPanel();   // the legacy lesson dialog, if Lesson notes left it open
    try {
      // Every page that is being left lets go first, so the one being entered starts from a settled board.
      if (root.HudLearn && mode !== 'learn') root.HudLearn.leave();
      if (root.HudQuiz && mode !== 'quiz') root.HudQuiz.leave();
      if (root.HudCompare && mode !== 'compare') root.HudCompare.leave();
      if (root.HudLearn && mode === 'learn') root.HudLearn.enter(board);
      if (root.HudQuiz && mode === 'quiz') root.HudQuiz.enter(board);
      if (root.HudCompare && mode === 'compare') root.HudCompare.enter();
    } catch (e) {
      if (root.LabDiag) root.LabDiag.log('ui', 'The ' + mode + ' page could not be opened.', String(e), 'error');
    }
    const b = bridge();
    if (b) b.emit('route', { mode: mode });
    if (mode === 'workbench') root.dispatchEvent(new Event('resize'));   // the editor re-measures after being uncovered
  }

  /** @param {Lab.BoardId} id */
  function setBoard(id) {
    if (availableBoards().indexOf(id) < 0) return;
    board = id;
    if (root.Boards && root.Boards.remember) root.Boards.remember(id);
    (/** @type {HTMLSelectElement} */ (byId('hudBoard'))).value = id;
    paintExamples();
    if (root.HudExplorer) root.HudExplorer.setBoard(id);
    const b = bridge();
    if (b) b.emit('board', { id: id });
    const mode = router ? router.mode() : '';
    if (mode === 'learn' && root.HudLearn) root.HudLearn.setBoard(id);
    if (mode === 'quiz' && root.HudQuiz) root.HudQuiz.setBoard(id);
    if (mode === 'compare' && root.HudCompare) root.HudCompare.refresh();
  }

  function wire() {
    byId('hudBoard').addEventListener('change', (e) => setBoard(/** @type {Lab.BoardId} */ ((/** @type {HTMLSelectElement} */ (e.target)).value)));
    byId('hudRun').addEventListener('click', () => {
      const cmd = root.app && root.app.cmd;
      if (!cmd) return;
      if (lifecycle.state === 'running' || lifecycle.state === 'compiling') cmd.stop(); else cmd.run();
    });
    byId('hudExamples').addEventListener('click', () => {
      // With the Examples browser switched on, the shared dialog opens over whatever mode is showing;
      // the workbench comes forward once a circuit has been chosen.
      if (root.ExamplesBrowser && root.Features && root.Features.on('exbrowser')) {
        root.ExamplesBrowser.open({ hint: board, opened: () => { if (root.Boards && root.Boards.hideHome) root.Boards.hideHome(); if (router) router.go('workbench'); } });
        return;
      }
      if (router) router.go('workbench');
      const legacy = doc.getElementById('bExamples');
      // go() has already uncovered the workbench. The list opens after this click has finished bubbling,
      // because the legacy page closes it on any click that lands outside it.
      root.setTimeout(() => {
        // On a phone the examples are a picker in the More sheet; the desktop button is not shown there.
        if (doc.body.classList.contains('m') && root.Mobile && root.Mobile.setSheet) {
          root.Mobile.setSheet('more');
          const pick = doc.getElementById('mSelExample');
          if (pick) { if (pick.scrollIntoView) pick.scrollIntoView({ block: 'center' }); pick.focus(); }
          return;
        }
        if (legacy) legacy.click();
      }, 0);
    });
    byId('hudCmdk').addEventListener('click', () => { if (root.app && root.app.openCommandPalette) root.app.openCommandPalette(); });
    byId('hudTheme').addEventListener('click', () => { const legacy = doc.getElementById('bTheme'); if (legacy) legacy.click(); });
    byId('hudHelp').addEventListener('click', () => { const legacy = doc.getElementById('bHelp'); if (legacy) legacy.click(); else root.open('help/index.html', '_blank', 'noopener'); });
    byId('hudSignIn').addEventListener('click', () => {
      const legacy = doc.getElementById('bSignIn');
      if (!legacy) return;
      // Some browsers do not focus a button on a mouse click. The sign-in window hands the keyboard back to the
      // focused control when the legacy button is hidden, so make sure that is this one.
      byId('hudSignIn').focus();
      legacy.click();
    });
  }

  function boot() {
    if (doc.getElementById('hudBar')) return;
    const built = buildBar();
    board = initialBoard();
    paintBoards(); paintExamples(); paintRun(); paintSignIn();
    wire();
    if (root.HudExplorer) root.HudExplorer.mount(built.stage);
    if (root.HudQuiz) root.HudQuiz.mount(built.stage);
    if (root.HudLearn) root.HudLearn.mount(built.stage);
    if (root.HudCompare) root.HudCompare.mount(built.stage);
    if (root.HudWorkbench) { try { root.HudWorkbench.boot(); } catch (e) { if (root.LabDiag) root.LabDiag.log('ui', 'The workbench controls could not be set up.', String(e), 'error'); } }
    const b = bridge();
    if (b) {
      b.on('lifecycle', (ev) => { lifecycle = ev.payload; paintRun(); }, { replay: true });
      b.on('netlist', paintExamples);
    }
    // The sign-in button is added by auth.js after the session check; mirror it when it appears.
    if (typeof MutationObserver === 'function') {
      const top = doc.getElementById('top');
      if (top) new MutationObserver(paintSignIn).observe(top, { childList: true, subtree: true, characterData: true });
    }
    watchTrace();
    router = root.HudRouter.start(applyMode);
    root.HudShell = { router: router, setBoard: setBoard, board: () => board };
  }

  function whenReady() {
    if (root.app && root.app.cmd) { boot(); return; }
    // The bar's buttons call app.cmd, so the bar is not built until the app has it.
    let tries = 0;
    const timer = root.setInterval(() => {
      if (root.app && root.app.cmd) { root.clearInterval(timer); boot(); return; }
      if (++tries === 400 && root.LabDiag) root.LabDiag.log('ui', 'The lab did not finish starting, so the Glass HUD bar is not shown yet. Reload the page.', null, 'error');
    }, 25);
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', whenReady);
  else whenReady();
})(typeof window !== 'undefined' ? window : globalThis);
