/* Glass HUD workbench (#workbench): one canvas with four views, a floating toolbar, parts and
 * Inspector flyouts, and the instrument dock as a drawer. It rearranges the legacy page with
 * CSS and a few added controls. No legacy element is removed or renamed, and every action
 * goes through the legacy control or command it stands for. Desktop only: on a phone the
 * legacy phone layout is left as it is. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const doc = /** @type {Document} */ (root.document);
  const VIEWS = [['2d', '2D'], ['sch', 'Sch'], ['3d', '3D'], ['bb', 'Breadboard']];
  /** A picture and a tip for each view. The pictures show only where a look asks for icon-only tools
   * (css/afterglow/compact.css); the words stay in the button as its name. */
  /** @type {Record<string, string[]>} */
  const VIEW_ART = {
    '2d': ['2D view', '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 12h16M12 4v16"/>'],
    sch: ['Schematic view', '<path d="M2 12h4l1.5-4 3 8 3-8 3 8 1.5-4h4"/>'],
    '3d': ['3D view', '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>'],
    bb: ['Breadboard view', '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10v1M11 10v1M15 10v1M7 13.5v1M11 13.5v1M15 13.5v1"/>'],
  };
  const ICO = '<svg class="hud-ico" viewBox="0 0 24 24" aria-hidden="true">';
  /** Dock tabs in the order the drawer shows them. "logic" is the analyzer inside the Scope tab. */
  const TAB_ORDER = ['code', 'serial', 'scope', 'logic', 'net', 'dev', 'bom', 'build', 'warn', 'about'];

  let view = '2d', dock = 'closed', built = false, quiet = false, serialMuted = false, warnSig = '', missionSig = '', missionTimer = 0, wasPhone = false;
  /** The legacy order of the tab buttons, put back whenever the page is in its phone layout. @type {Element[]} */
  let legacyTabs = [];
  /** @type {Record<string, Element>} */
  let tabByName = {};
  /** @type {(() => void)[]} */ const offs = [];

  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const bridge = () => /** @type {Lab.Bridge | null} */ (root.LabStateBridge || null);
  const phone = () => doc.body.classList.contains('m');
  const click = (/** @type {string} */ id) => { const el = doc.getElementById(id); if (el) { quiet = true; try { el.click(); } finally { quiet = false; } } };

  // ---------------- views ----------------
  function paintView() {
    doc.body.dataset.hudView = view;
    doc.querySelectorAll('#hudViewSwitch [data-hview]').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-hview') === view)));
  }
  /** @param {string} next one of 2d, sch, 3d, bb */
  function setView(next) {
    if (!VIEWS.some((v) => v[0] === next) || phone()) return;
    const bench = root.HudBench3D;
    if (next !== '3d' && bench) bench.hide();
    view = next;
    if (next === '2d') click('bView2d');
    else if (next === 'sch') { click('bViewSch'); click('schLayTidy'); }
    else if (next === 'bb') { click('bViewSch'); click('schLayBoard'); }
    else {
      click('bView2d');   // the 2D editor stays the model's owner underneath the 3D canvas
      if (bench) {
        bench.show().then((/** @type {boolean} */ ok) => {
          if (ok || view !== '3d') return;
          // No WebGL2: say so, and leave the person on a view that works.
          if (root.app && root.app.cmd && root.app.cmd.toast) root.app.cmd.toast('3D is not available in this browser. Showing the 2D view.');
          setView('2d');
        });
      }
    }
    paintView();
  }
  /** The schematic can also be left from the legacy chip or a shortcut. Follow it. */
  function followLegacyView() {
    if (view === '3d') return;
    const sch = doc.body.classList.contains('viewsch');
    const board = doc.getElementById('schLayBoard');
    const next = !sch ? '2d' : (board && board.getAttribute('aria-pressed') === 'true' ? 'bb' : 'sch');
    if (next !== view) { view = next; paintView(); }
  }

  // ---------------- flyouts ----------------
  /** @param {'pal' | 'insp'} which @param {boolean} open */
  function flyout(which, open) {
    const key = which === 'pal' ? 'hudPal' : 'hudInsp';
    if (open) doc.body.dataset[key] = 'open'; else delete doc.body.dataset[key];
    const btn = doc.getElementById(which === 'pal' ? 'hudPartsBtn' : 'hudInspBtn');
    if (btn) btn.setAttribute('aria-expanded', String(open));
    if (which === 'pal' && open) { const s = /** @type {HTMLInputElement | null} */ (doc.getElementById('palSearch')); if (s) s.focus(); }
  }
  const isOpen = (/** @type {'pal' | 'insp'} */ which) => doc.body.dataset[which === 'pal' ? 'hudPal' : 'hudInsp'] === 'open';

  // ---------------- instrument dock ----------------
  /** @param {'closed' | 'peek' | 'open'} next */
  function setDock(next) {
    dock = next;
    doc.body.dataset.hudDock = next;
    const t = doc.getElementById('hudDockToggle');
    if (t) { t.setAttribute('aria-expanded', String(next !== 'closed')); t.setAttribute('aria-label', next === 'closed' ? 'Open the instrument dock' : 'Close the instrument dock'); }
    const r = doc.getElementById('dockResizer');
    if (r) r.setAttribute('aria-hidden', String(next !== 'open'));
    if (next === 'closed') paintLogic(false);
  }
  function paintLogic(/** @type {boolean} */ on) {
    const b = doc.getElementById('hudTabLogic');
    if (b) b.classList.toggle('on', on);
    doc.body.classList.toggle('hud-logic', on);
  }
  /** Open the drawer on a tab. @param {string} name a legacy tab name, or "logic" @param {'open' | 'peek'} [how] */
  function openTab(name, how) {
    if (root.Features && root.Features.tabOff(name)) return;   // an admin switched this panel off
    if (name === 'logic') {
      openTab('scope', how);
      const I = root.Instruments;
      if (I && !I.la) { const b = /** @type {HTMLElement | null} */ (doc.querySelector('#tab-scope [data-a="la"]')); if (b) b.click(); }
      const la = doc.getElementById('instLa');
      if (la && la.scrollIntoView) la.scrollIntoView({ block: 'nearest' });
      paintLogic(true);
      return;
    }
    if (TAB_ORDER.indexOf(name) < 0) return;   // only the drawer's own tab names reach the selector below
    const btn = /** @type {HTMLElement | null} */ (doc.querySelector('#tabs [data-tab="' + name + '"]'));
    if (!btn || btn.style.display === 'none') return;
    quiet = true;
    try { btn.click(); } finally { quiet = false; }
    paintLogic(false);
    setDock(how || 'open');
  }
  function buildDock() {
    const tabs = byId('tabs');
    if (!tabs || doc.getElementById('hudDockToggle')) return;
    tabs.setAttribute('aria-label', 'Instruments');
    const logic = doc.createElement('button');
    logic.type = 'button'; logic.id = 'hudTabLogic'; logic.textContent = 'Logic';
    const warn = doc.createElement('button');
    warn.type = 'button'; warn.dataset.tab = 'warn'; warn.id = 'hudTabWarn'; warn.textContent = 'Warnings'; warn.style.display = 'none';
    const panel = doc.createElement('div');
    panel.className = 'tab'; panel.id = 'tab-warn';
    panel.innerHTML = '<ul id="hudWarnList" class="hud-warn-list"></ul>';
    byId('dock').appendChild(panel);
    const toggle = doc.createElement('button');
    toggle.type = 'button'; toggle.id = 'hudDockToggle'; toggle.className = 'hud-dock-toggle';
    toggle.setAttribute('aria-controls', 'dock');
    toggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>';
    legacyTabs = Array.from(tabs.querySelectorAll('[data-tab]'));
    tabByName = { logic: logic, warn: warn };
    legacyTabs.forEach((b) => { tabByName[String(b.getAttribute('data-tab'))] = b; });
    tabs.appendChild(toggle);
    orderTabs();

    tabs.addEventListener('click', (e) => {
      const t = /** @type {HTMLElement} */ (e.target);
      if (quiet || phone() || !t.closest) return;
      if (t.closest('#hudDockToggle')) { if (dock === 'closed') setDock('open'); else userClose(); return; }
      if (t.closest('#hudTabLogic')) { if (dock === 'open' && doc.body.classList.contains('hud-logic')) userClose(); else openTab('logic'); return; }
      const tab = /** @type {HTMLElement | null} */ (t.closest('[data-tab]'));
      if (!tab) return;
      // A second click on the tab that is already showing closes the drawer.
      if (dock === 'open' && tab.classList.contains('on') && !doc.body.classList.contains('hud-logic') && tab.dataset.wasOn === '1') { userClose(); return; }
      paintLogic(false);
      setDock('open');
    }, false);
    // Capture phase runs before the legacy handler changes the selected tab, so "was it already showing" is known.
    tabs.addEventListener('click', (e) => {
      const tab = /** @type {HTMLElement | null} */ ((/** @type {HTMLElement} */ (e.target)).closest ? (/** @type {HTMLElement} */ (e.target)).closest('[data-tab]') : null);
      tabs.querySelectorAll('[data-tab]').forEach((b) => { (/** @type {HTMLElement} */ (b)).dataset.wasOn = b === tab && b.classList.contains('on') ? '1' : '0'; });
    }, true);

    const resizer = doc.getElementById('dockResizer');
    if (resizer) {
      resizer.tabIndex = 0;
      resizer.setAttribute('role', 'separator');
      resizer.setAttribute('aria-orientation', 'horizontal');
      resizer.setAttribute('aria-label', 'Resize the instrument dock. Up and Down arrows change its height.');
      resizer.setAttribute('aria-valuemin', '160');
      const tell = () => {
        const centre = byId('center').getBoundingClientRect().height;
        resizer.setAttribute('aria-valuemax', String(Math.max(160, Math.round(centre - 140))));
        const now = Math.round(byId('dock').getBoundingClientRect().height);
        resizer.setAttribute('aria-valuenow', String(now));
        // Everything that floats above the drawer (flyouts, the environment panel, the mission stepper) keeps clear of it.
        doc.documentElement.style.setProperty('--hud-dock-now', now + 'px');
      };
      tell();
      if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(tell); ro.observe(byId('dock')); offs.push(() => ro.disconnect()); }
      resizer.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        const centre = byId('center').getBoundingClientRect().height, now = byId('dock').getBoundingClientRect().height;
        const next = Math.max(160, Math.min(centre - 140, now + (e.key === 'ArrowUp' ? 32 : -32)));
        doc.documentElement.style.setProperty('--dockH', next + 'px');
        e.preventDefault();
      });
    }
    setDock('closed');
  }
  /** The drawer's tab order on a desktop; the legacy order, with no added tabs, on a phone. They stay inside #tabs with their ids and handlers. */
  function orderTabs() {
    const tabs = doc.getElementById('tabs');
    if (!tabs || !legacyTabs.length) return;
    const spacer = tabs.querySelector('.tabs-sp'), isPhone = phone();
    wasPhone = isPhone;
    if (isPhone) {
      for (const b of legacyTabs) tabs.insertBefore(b, spacer);
      for (const name of ['logic', 'warn']) if (tabByName[name].parentNode === tabs) tabs.removeChild(tabByName[name]);
      if (root.HudBench3D && view === '3d') { root.HudBench3D.hide(); view = '2d'; paintView(); }
      return;
    }
    for (const name of TAB_ORDER) if (tabByName[name]) tabs.insertBefore(tabByName[name], spacer);
  }
  /** The person closed the drawer: more serial output in this run must not lift it again. */
  function userClose() { serialMuted = true; setDock('closed'); }

  function paintWarnings(/** @type {{ partId: string | null, text: string }[]} */ items) {
    const btn = doc.getElementById('hudTabWarn'), list = doc.getElementById('hudWarnList');
    if (!btn || !list) return;
    btn.textContent = 'Warnings (' + items.length + ')';
    btn.style.display = items.length ? '' : 'none';   // on a phone the button is not in the tab row at all
    list.textContent = '';
    for (const w of items) {
      const li = doc.createElement('li');
      li.textContent = (w.partId ? w.partId + ': ' : '') + w.text;
      list.appendChild(li);
    }
    const sig = items.map((w) => (w.partId || '') + '|' + w.text).join('\n');
    const fresh = sig !== warnSig && items.length > 0;
    warnSig = sig;
    if (!items.length && btn.classList.contains('on')) openTab('code', dock === 'closed' ? 'peek' : /** @type {'open' | 'peek'} */ (dock));
    if (!items.length && dock === 'peek') setDock('closed');
    // A new solver warning lifts the drawer far enough to read it. It never covers an open drawer's tab.
    if (fresh && dock === 'closed' && !phone() && doc.body.dataset.hudMode === 'workbench') openTab('warn', 'peek');
  }

  // ---------------- missions ----------------
  function watchMission() {
    const a = root.app, b = bridge(), adapter = root.LabAdapter;
    if (!b || !adapter || !adapter.mission) return;
    const panel = doc.getElementById('missionsPanel');
    const id = a && a.proj && a.proj.mission ? String(a.proj.mission) : null;
    const cur = panel ? panel.querySelector('#missionsSteps [aria-current="step"] strong') : null;
    const step = id && cur ? String(cur.textContent || '').trim() : null;
    const sig = String(id) + '|' + String(step);
    if (sig !== missionSig) { missionSig = sig; adapter.mission(id, step); }
  }

  // ---------------- build ----------------
  function buildToolbar() {
    const tools = /** @type {HTMLElement | null} */ (doc.querySelector('.canvas-tools'));
    if (!tools || doc.getElementById('hudViewSwitch')) return;
    tools.setAttribute('role', 'toolbar');
    tools.setAttribute('aria-label', 'Circuit tools');
    const parts = doc.createElement('button');
    parts.type = 'button'; parts.id = 'hudPartsBtn'; parts.className = 'hud-tool';
    parts.setAttribute('aria-expanded', 'false'); parts.setAttribute('aria-controls', 'palette');
    parts.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/></svg><span>Search parts</span>';
    const insp = doc.createElement('button');
    insp.type = 'button'; insp.id = 'hudInspBtn'; insp.className = 'hud-tool';
    insp.setAttribute('aria-expanded', 'false'); insp.setAttribute('aria-controls', 'side');
    insp.innerHTML = ICO + '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg><span>Inspector</span>';
    insp.title = 'Inspector';
    parts.title = 'Search parts';
    const sw = doc.createElement('div');
    sw.id = 'hudViewSwitch'; sw.setAttribute('role', 'group'); sw.setAttribute('aria-label', 'Circuit view');
    sw.innerHTML = VIEWS.map((v) => '<button type="button" data-hview="' + v[0] + '" aria-pressed="false" title="' + VIEW_ART[v[0]][0] + '">' +
      ICO + VIEW_ART[v[0]][1] + '</svg><span>' + v[1] + '</span></button>').join('');
    tools.insertBefore(parts, tools.firstChild);
    tools.appendChild(sw);
    tools.appendChild(insp);
    parts.addEventListener('click', () => flyout('pal', !isOpen('pal')));
    insp.addEventListener('click', () => flyout('insp', !isOpen('insp')));
    sw.addEventListener('click', (e) => {
      const b = /** @type {HTMLElement | null} */ ((/** @type {HTMLElement} */ (e.target)).closest('[data-hview]'));
      if (b) setView(String(b.getAttribute('data-hview')));
    });
  }

  // ---------------- where the tools live ----------------
  /** A look can ask for the canvas tools in the project row by setting --hud-tools-place:row on <body>
   * (css/afterglow/compact.css). They go there only while they fit: if the row would overflow, or squeeze the
   * project name, they stay on the canvas. A marker keeps their place in the canvas for the way back. */
  /** @type {Comment | null} */
  let toolsHome = null;
  /** @type {MutationObserver | null} */
  let toolsWatch = null;
  let toolsQueued = 0;
  function rowFits(/** @type {HTMLElement} */ top) {
    if (top.scrollWidth > top.clientWidth + 1) return false;
    const name = doc.getElementById('projTitle');
    return !name || name.scrollWidth <= name.clientWidth + 1 || name.clientWidth >= 120;
  }
  function placeTools() {
    toolsQueued = 0;
    const tools = /** @type {HTMLElement | null} */ (doc.querySelector('.canvas-tools')), top = doc.getElementById('top');
    if (!tools || !top || !root.getComputedStyle) return;
    const want = !phone() && root.getComputedStyle(doc.body).getPropertyValue('--hud-tools-place').trim() === 'row';
    const inRow = tools.parentNode === top;
    if (!want && !inRow) return;
    const held = doc.activeElement && tools.contains(doc.activeElement) ? /** @type {HTMLElement} */ (doc.activeElement) : null;
    const toCanvas = () => { if (toolsHome && toolsHome.parentNode) toolsHome.parentNode.insertBefore(tools, toolsHome.nextSibling); };
    if (want) {
      if (!inRow) {
        if (!toolsHome) toolsHome = doc.createComment('canvas-tools');
        if (!toolsHome.parentNode && tools.parentNode) tools.parentNode.insertBefore(toolsHome, tools);
        const crumb = top.querySelector('.crumb');
        top.insertBefore(tools, crumb ? crumb.nextSibling : top.firstChild);
      }
      if (!rowFits(top)) toCanvas();
    } else toCanvas();
    if (held && doc.activeElement !== held) held.focus();
    if (toolsWatch) toolsWatch.takeRecords();
  }
  function queueTools() {
    if (toolsQueued) return;
    toolsQueued = root.requestAnimationFrame ? root.requestAnimationFrame(placeTools) : root.setTimeout(placeTools, 16);
  }
  function watchTools() {
    placeTools();
    root.addEventListener('resize', queueTools);
    if (typeof MutationObserver !== 'function') return;
    // The row's own contents change its fit (a longer project name, a chip, Sign out); so does the mode.
    toolsWatch = new MutationObserver(queueTools);
    const top = doc.getElementById('top');
    if (top) toolsWatch.observe(top, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class', 'style'] });
    toolsWatch.observe(doc.body, { attributes: true, attributeFilter: ['class', 'data-hud-mode'] });
    if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(queueTools);
  }

  function boot() {
    if (built) return;
    built = true;
    buildToolbar();
    buildDock();
    const stage = doc.getElementById('stageWrap');
    if (stage && root.HudBench3D) root.HudBench3D.mount(stage);
    if (stage && root.HudStimulus) root.HudStimulus.mount(stage);
    paintView();
    watchTools();

    // The legacy collapse and reopen buttons would store "collapsed" for every interface. Here they only move the flyouts.
    doc.addEventListener('click', (e) => {
      if (phone() || doc.documentElement.getAttribute('data-ui') !== '6') return;
      const t = /** @type {HTMLElement} */ (e.target);
      const c = t.closest ? /** @type {HTMLElement | null} */ (t.closest('[data-collapse],[data-reopen]')) : null;
      if (!c) return;
      const which = c.dataset.collapse || c.dataset.reopen;
      e.stopPropagation(); e.preventDefault();
      if (which === 'palette') flyout('pal', !!c.dataset.reopen);
      else if (which === 'side') flyout('insp', !!c.dataset.reopen);
      else if (which === 'dock') { if (c.dataset.reopen) setDock('open'); else userClose(); }
    }, true);
    doc.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || phone()) return;
      const t = /** @type {HTMLElement} */ (e.target);
      if (isOpen('pal') && t && t.closest && t.closest('#palette')) { flyout('pal', false); byId('hudPartsBtn').focus(); e.stopPropagation(); }
    }, true);

    // In the HUD, "3D view" means the HUD's 3D view, whoever asks for it.
    const cmd = root.app && root.app.cmd;
    // On a phone the legacy commands run untouched.
    if (cmd) { const v3 = cmd.view3d, v2 = cmd.view2d, vs = cmd.viewSch; cmd.view3d = () => { if (phone()) v3(); else setView('3d'); }; cmd.view2d = () => { if (view === '3d' && !phone()) setView('2d'); else v2(); }; cmd.viewSch = () => { if (view === '3d' && !phone()) setView('sch'); else vs(); }; }
    if (typeof MutationObserver === 'function') {
      const mo = new MutationObserver(() => { if (phone() !== wasPhone) orderTabs(); followLegacyView(); });
      mo.observe(doc.body, { attributes: true, attributeFilter: ['class'] });
      offs.push(() => mo.disconnect());
    }

    const b = bridge();
    if (b) {
      offs.push(b.on('selection', (ev) => { if (!phone()) flyout('insp', !!(ev.payload.partId || ev.payload.wireId)); }));
      offs.push(b.on('warnings', (ev) => paintWarnings(ev.payload.items), { replay: true }));
      offs.push(b.on('serial', () => {
        if (dock === 'closed' && !serialMuted && !phone() && doc.body.dataset.hudMode === 'workbench') openTab('serial', 'peek');
      }));
      offs.push(b.on('lifecycle', (ev) => { if (ev.payload.state === 'compiling' || ev.payload.state === 'running') serialMuted = false; }));
    }
    if (root.Missions && root.Missions.mount) { try { root.Missions.mount(); } catch (e) { /* the panel is optional */ } }
    missionTimer = root.setInterval(watchMission, 500);
  }

  const api = {
    boot: boot, setView: setView, view: () => view, openTab: openTab, setDock: setDock,
    state: () => ({ view: view, dock: dock, palette: isOpen('pal'), inspector: isOpen('insp'), logic: doc.body.classList.contains('hud-logic') }),
    /** Leaving the workbench stops its 3D view. */
    leave() { if (root.HudBench3D && view === '3d') root.HudBench3D.hide(); },
    enter() { if (root.HudBench3D && view === '3d') root.HudBench3D.show(); },
    dispose() { for (const off of offs.splice(0)) off(); if (missionTimer) root.clearInterval(missionTimer); },
    VIEWS: VIEWS.map((v) => v[0]), TAB_ORDER: TAB_ORDER,
  };
  root.HudWorkbench = api;
})(typeof window !== 'undefined' ? window : globalThis);
