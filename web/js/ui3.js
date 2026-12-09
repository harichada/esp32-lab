/* Studio Dark shell. Loaded only when data-ui="3". Keeps the existing control ids. */
(function () {
  const $ = (s, r) => (r || document).querySelector(s);
  const FEATURED = [
    ['blank', 'Blank', 'Start'],
    ['blink', 'Blink', 'Beginner'],
    ['button', 'Button + LED', 'Beginner'],
    ['pot', 'Pot dimmer', 'Beginner'],
    ['fade', 'LED fade', 'Intermediate'],
    ['transistor', 'Transistor', 'Intermediate'],
    ['i2c', 'I²C sensors + OLED', 'Intermediate'],
    ['remote', 'Wi-Fi/IR remote', 'Advanced'],
  ];
  const STARTER = ['esp32', 'breadboard', 'led', 'resistor', 'pushbutton', 'potentiometer', 'buzzer'];
  const requestedView = new URLSearchParams(location.search).get('view');
  let chip = 'All', prefer2d = false, forceSch = false, sawProject = false, tourOn = false, tourIndex = 0, tourLine = -1, tourNeedle = '';
  let boardForcePick = false;
  let menu = null, spark = [];

  function on() { return document.documentElement.getAttribute('data-ui') === '3'; }
  function app() { return window.app; }
  function ui3Api(extra) {
    return Object.assign({
      spacePanFocus: spacePanFocus,
      onStudioKey: onStudioKey,
      threeDAvailable: threeDAvailable,
      applyWebgl: applyWebgl,
      canvasLimits: canvasLimits,
      placeContextBox: placeContextBox,
    }, extra || {});
  }
  // Space pans only while the canvas or the page itself has focus. A focused control keeps Space.
  function interactiveTarget(el) {
    let n = el;
    while (n && n !== document.body && n !== document.documentElement) {
      const tag = String(n.tagName || '').toUpperCase();
      if (tag === 'A' || tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'SUMMARY' || tag === 'OPTION' || tag === 'LABEL') return true;
      const role = (n.getAttribute && n.getAttribute('role')) || '';
      if (/^(button|checkbox|link|menuitem|menuitemcheckbox|tab|switch|radio|option|slider|combobox)$/.test(role)) return true;
      const editable = n.getAttribute && n.getAttribute('contenteditable');
      if (editable != null && editable !== 'false') return true;
      if (n.isContentEditable) return true;
      n = n.parentElement;
    }
    return false;
  }
  function spacePanFocus(el) {
    if (!el || interactiveTarget(el)) return false;
    if (el === document || el === document.body || el === document.documentElement) return true;
    const node = el.nodeType === 1 ? el : el.parentElement;
    if (!node) return false;
    const ids = ['stage', 'stageSch', 'stageWrap'];
    for (let i = 0; i < ids.length; i++) {
      const canvas = document.getElementById(ids[i]);
      if (canvas && (node === canvas || (canvas.contains && canvas.contains(node)))) return true;
    }
    return false;
  }
  function phone() { return window.matchMedia('(max-width: 1080px)').matches; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function ic(id) { return `<svg class="ic" aria-hidden="true"><use href="#${id}"/></svg>`; }
  function click(id) { const n = document.getElementById(id); if (n) n.click(); }
  function reduced() { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }

  function boot() {
    if (!on() || document.body.dataset.ui3 === '1') return;
    if (!app() || !app().editor) return;
    document.body.dataset.ui3 = '1';
    window.UI3 = ui3Api({ on: on, openCode: (tab) => openDrawer(tab || 'code'), toggleCode: toggleCode, toggleParts: toggleParts, toggleInspector: toggleInspector, setHome: setHome });
    retireClassic();
    if (document.body.classList.contains('c-palette')) document.body.classList.add('ui3-pal-min');
    if (document.body.classList.contains('c-side')) document.body.classList.add('ui3-side-min');
    buildTop();
    buildRail();
    buildCanvas();
    buildDrawer();
    buildContext();
    buildStatus();
    buildWelcome();
    buildPhone();
    buildPaletteExtras();
    watch();
    const hasProject = !!(app().proj);
    sawProject = hasProject;
    setHome(!hasProject || !!window.__ui3NeedWelcome && !hasProject);
    if (hasProject && !requestedView) app().cmd.viewSch();
    minimapOff();
    syncAll();
  }

  function retireClassic() {
    const top = document.getElementById('top');
    const live = document.getElementById('stLive');
    if (live) document.body.appendChild(live);
    if (top) { top.setAttribute('aria-hidden', 'true'); try { top.inert = true; } catch (e) { /* older engines */ } }
  }

  function buildTop() {
    const bar = document.createElement('header');
    bar.id = 'ui3top';
    bar.innerHTML = `<div class="ui3-brand"><span class="ui3-logo" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M13 2L4 14h7l-1 8 9-12h-7z" fill="currentColor"/></svg></span><h1>Open Source Box</h1></div>
      <div class="ui3-crumb"><button type="button" id="ui3Name" aria-haspopup="menu" aria-expanded="false">No project</button><span id="ui3Save"></span></div>
      <button type="button" id="ui3Search" aria-keyshortcuts="Control+K">${ic('i-search')}<span>Search</span><kbd aria-hidden="true">Ctrl K</kbd></button>
      <button type="button" id="ui3Code" aria-pressed="false" aria-keyshortcuts="Control+J">Code</button>
      <div class="ui3-chip" id="ui3ModeDesk"><span id="ui3Board">ESP32 DevKit V1</span> <select id="ui3Mode" aria-label="Run as"></select></div>
      <div class="ui3-run"><button type="button" id="ui3Run">Run</button><button type="button" id="ui3RunMore" aria-haspopup="menu" aria-expanded="false"><span aria-hidden="true">▾</span><span class="sr-only">Run options</span></button></div>
      <span id="ui3SwitchSlot"></span>
      <button type="button" id="ui3Help" aria-haspopup="menu" aria-expanded="false"><span aria-hidden="true">?</span><span class="sr-only">Help</span></button>
      <button type="button" id="ui3Account">Sign in</button>`;
    document.body.prepend(bar);
    const mode = document.getElementById('selMode');
    const copy = $('#ui3Mode');
    if (mode && copy) {
      copy.innerHTML = mode.innerHTML;
      copy.value = mode.value;
      copy.addEventListener('change', () => { mode.value = copy.value; mode.dispatchEvent(new Event('change')); });
      mode.addEventListener('change', () => { copy.value = mode.value; });
    }
    $('#ui3Search').onclick = () => click('bCmdk');
    $('#ui3Code').onclick = () => toggleCode();
    $('#ui3Name').onclick = (e) => openMenu(e.currentTarget, crumbItems);
    $('#ui3Run').onclick = () => click(document.body.classList.contains('running') ? 'bStop' : 'bRun');
    $('#ui3RunMore').onclick = (e) => openMenu(e.currentTarget, [
      ['Restart', () => click('bRestart')],
      ['Reset', () => click('bReset')],
    ]);
    $('#ui3Help').onclick = (e) => openMenu(e.currentTarget, [
      ['Keyboard shortcuts', () => click('bKeys')],
      ['About', () => openDrawer('about')],
      ['Open-source notices', null, 'notices.html'],
    ]);
    $('#ui3Account').onclick = () => account();
    if (window.__placeUiSwitch) window.__placeUiSwitch();
  }

  function crumbItems() {
    return [
      ['Home', () => setHome(true)],
      ['New', () => blank()],
      ['Projects', () => app().cmd.projects()],
      ['Save', () => click('bSave')],
      ['Download', () => click('bDownload')],
      ['Import', () => click('fileIn')],
      ['Rename', () => rename()],
      ['Examples', () => openExamples()],
    ];
  }

  function buildRail() {
    const rail = document.createElement('nav');
    rail.id = 'ui3rail';
    rail.setAttribute('aria-label', 'Tools');
    const items = [
      ['home', 'Home', 'i-folder', () => setHome(true)],
      ['projects', 'Projects', 'i-folder', () => app().cmd.projects()],
      ['examples', 'Examples', 'i-examples', () => openExamples()],
      ['learn', 'Learn', 'i-keyboard', () => startTour()],
      ['parts', 'Parts', 'i-chip', () => toggleParts()],
      ['inspector', 'Inspector', 'i-panelR', () => toggleInspector()],
      ['code', 'Code', 'i-cmd', () => toggleCode()],
      ['bom', 'Parts list', 'i-examples', () => openDrawer('bom')],
      ['keys', 'Shortcuts', 'i-keyboard', () => click('bKeys')],
      ['settings', 'Settings', 'i-sun', (b) => openMenu(b, settingsItems)],
    ];
    rail.innerHTML = items.map(([id, label, icon]) => `<button type="button" data-rail="${id}" aria-label="${label}" title="${label}">${ic(icon)}</button>`).join('');
    document.body.appendChild(rail);
    rail.onclick = (e) => {
      const b = e.target.closest('[data-rail]'); if (!b) return;
      const item = items.find((x) => x[0] === b.dataset.rail);
      if (item) item[3](b);
    };
  }
  function settingsItems() {
    return [
      ['Theme', () => click('bTheme')],
      ['Minimap', () => click('bMap')],
      ['Tidy schematic', () => { click('bViewSch'); click('schLayTidy'); }],
      ['Breadboard arrangement', () => { click('bViewSch'); click('schLayBoard'); }],
    ];
  }
  function syncRail() {
    const parts = $('#ui3rail [data-rail="parts"]');
    if (parts) parts.setAttribute('aria-pressed', document.body.classList.contains('ui3-pal-min') ? 'false' : 'true');
    const inspector = $('#ui3rail [data-rail="inspector"]');
    if (inspector) inspector.setAttribute('aria-pressed', document.body.classList.contains('ui3-side-min') ? 'false' : 'true');
    const open = document.body.classList.contains('ui3-code') && !document.body.classList.contains('c-dock');
    const code = $('#ui3rail [data-rail="code"]');
    if (code) code.setAttribute('aria-pressed', open ? 'true' : 'false');
    const top = document.getElementById('ui3Code');
    if (top) top.setAttribute('aria-pressed', open ? 'true' : 'false');
  }

  function buildCanvas() {
    const wrap = document.getElementById('stageWrap');
    const views = document.createElement('div');
    views.id = 'ui3views';
    views.setAttribute('role', 'toolbar');
    views.setAttribute('aria-label', 'Circuit view');
    views.tabIndex = 0;
    const sch = document.getElementById('bViewSch');
    const v2 = document.getElementById('bView2d');
    const v3 = document.getElementById('bView3d');
    const lay = document.getElementById('schLayout');
    if (sch) { sch.textContent = 'Schematic'; views.appendChild(sch); }
    if (v2) { v2.textContent = 'Breadboard'; views.appendChild(v2); }
    if (v3) { const span = v3.querySelector('span'); if (span) span.textContent = '3D'; views.appendChild(v3); }
    if (lay) {
      const board = document.getElementById('schLayBoard');
      if (board) {
        board.textContent = 'Board';
        board.setAttribute('aria-label', 'Board');
        board.title = 'Arrange like the breadboard';
      }
      views.appendChild(lay);
    }
    wrap.appendChild(views);
    const tools = document.createElement('div');
    tools.id = 'ui3tools';
    tools.setAttribute('role', 'toolbar');
    tools.setAttribute('aria-label', 'Edit');
    const sel = document.createElement('button');
    sel.type = 'button'; sel.id = 'ui3Select'; sel.setAttribute('aria-label', 'Select'); sel.setAttribute('aria-pressed', 'true'); sel.innerHTML = ic('i-chip');
    sel.onclick = () => { if (app().editor.cancelWire) app().editor.cancelWire(); };
    const wire = document.createElement('button');
    wire.type = 'button'; wire.id = 'ui3Wire'; wire.setAttribute('aria-label', 'Wire'); wire.setAttribute('aria-pressed', 'false'); wire.innerHTML = ic('i-wire');
    wire.onclick = () => { const ed = app().editor; if (ed.mode && ed.mode.k === 'wire' && ed.cancelWire) ed.cancelWire(); else if (ed.setHint) ed.setHint('Click a pin, then another pin, to wire'); };
    tools.append(sel, wire);
    ['selWireColor', 'cbOrtho', 'cbFlow', 'bUndo', 'bRedo', 'bRot', 'bDel'].forEach((id) => {
      const n = document.getElementById(id);
      const host = n && (n.closest('label') || n);
      if (host) tools.appendChild(host);
    });
    wrap.appendChild(tools);
    const zoom = document.createElement('div');
    zoom.id = 'ui3zoom';
    zoom.setAttribute('role', 'toolbar');
    zoom.setAttribute('aria-label', 'Zoom');
    ['bZoomOut', 'zoomPct', 'bZoomIn', 'bFit', 'schFitAll', 'bFitPill', 'bMap'].forEach((id) => {
      const n = document.getElementById(id); if (n) zoom.appendChild(n);
    });
    wrap.appendChild(zoom);
    const badges = document.createElement('div');
    badges.id = 'ui3badges';
    badges.setAttribute('aria-hidden', 'true');
    wrap.appendChild(badges);
  }

  function buildDrawer() {
    const dock = document.getElementById('dock');
    if (!dock) return;
    dock.tabIndex = 0;
    dock.inert = true;
    const close = document.createElement('button');
    close.type = 'button'; close.id = 'ui3DockClose'; close.textContent = 'Close';
    close.setAttribute('aria-label', 'Close code');
    const tabs = document.getElementById('tabs');
    if (tabs) tabs.appendChild(close);
    close.onclick = () => setDrawer(false);
  }
  function releaseDock() {
    document.body.classList.remove('c-dock');
    try { clStorage.local.setItem('esp32lab.ui.c-dock', JSON.stringify(false)); } catch (e) { /* ignore */ }
  }
  function openDrawer(tab) {
    releaseDock();
    setDrawer(true);
    const btn = document.querySelector(`#tabs [data-tab="${tab}"]`);
    if (btn) btn.click();
    if (tab === 'scope' && app().ensureScope) app().ensureScope();
    if (phone()) document.body.classList.remove('ui3-parts', 'ui3-props', 'ui3-more');
  }
  function toggleCode() {
    if (document.body.classList.contains('ui3-code') && !document.body.classList.contains('c-dock')) setDrawer(false);
    else openDrawer('code');
  }
  function toggleParts() {
    if (phone()) {
      const on = document.body.classList.contains('ui3-parts');
      document.body.classList.remove('ui3-parts', 'ui3-props', 'ui3-more');
      closeMore();
      setDrawer(false);
      if (!on) document.body.classList.add('ui3-parts');
      syncPhone();
      return;
    }
    document.body.classList.toggle('ui3-pal-min');
    syncRail();
  }
  function toggleInspector() {
    if (phone()) {
      const on = document.body.classList.contains('ui3-props');
      document.body.classList.remove('ui3-parts', 'ui3-more');
      closeMore();
      if (on) document.body.classList.remove('ui3-props');
      else {
        document.body.classList.remove('ui3-side-min');
        setDrawer(false);
        document.body.classList.add('ui3-props');
      }
      syncPhone();
      return;
    }
    document.body.classList.toggle('ui3-side-min');
    const side = document.getElementById('side');
    if (side && !document.body.classList.contains('ui3-side-min')) side.tabIndex = 0;
    syncRail();
  }
  function setDrawer(open) {
    document.body.classList.toggle('ui3-code', open);
    const dock = document.getElementById('dock');
    if (dock) dock.inert = !open;
    syncRail();
  }

  function buildContext() {
    const bar = document.createElement('div');
    bar.id = 'ui3ctx';
    bar.hidden = true;
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Selection');
    bar.innerHTML = `<button type="button" data-act="rot">Rotate</button><button type="button" data-act="del">Delete</button><button type="button" data-act="props">Properties</button><button type="button" data-act="dup">Duplicate</button>`;
    document.getElementById('stageWrap').appendChild(bar);
    bar.onclick = (e) => {
      const b = e.target.closest('[data-act]'); if (!b || b.getAttribute('aria-disabled') === 'true') return;
      const ed = app().editor;
      if (b.dataset.act === 'rot') ed.rotateSel();
      else if (b.dataset.act === 'del') ed.deleteSel();
      else if (b.dataset.act === 'dup') ed.duplicateSel();
      else openProps();
    };
    const prev = app().editor.hooks.selected;
    app().editor.hooks.selected = (s) => { if (prev) prev(s); placeContext(s); };
  }
  function openProps() {
    document.body.classList.remove('ui3-side-min');
    if (phone()) { document.body.classList.add('ui3-props'); document.body.classList.remove('ui3-parts', 'ui3-more'); setDrawer(false); }
    const side = document.getElementById('side');
    if (side) side.tabIndex = 0;
  }
  function placeContext(sel) {
    const bar = document.getElementById('ui3ctx'); if (!bar) return;
    const sch = document.body.classList.contains('viewsch');
    bar.querySelectorAll('[data-act="rot"],[data-act="del"]').forEach((b) => {
      b.setAttribute('aria-disabled', sch ? 'true' : 'false');
      b.title = sch ? 'Switch to Breadboard to edit' : '';
    });
    if (!sel || (!sel.part && !sel.wire)) { bar.hidden = true; return; }
    bar.hidden = false;
    const dup = bar.querySelector('[data-act="dup"]');
    if (dup) dup.hidden = !sel.part;
    if (phone()) return;
    const id = sel.part;
    const el = id && (document.querySelector(`#lParts [data-id="${CSS.escape(id)}"]`) || document.querySelector(`#stageSch [data-pid="${CSS.escape(id)}"]`));
    const wrapEl = document.getElementById('stageWrap');
    const wrap = wrapEl ? wrapEl.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth || 0, height: window.innerHeight || 0 };
    const box = canvasLimits(wrap);
    const r = el ? el.getBoundingClientRect() : null;
    const bw = bar.offsetWidth || 220;
    const bh = bar.offsetHeight || 40;
    const preferLeft = r ? r.right - wrap.left + 8 : box.x0;
    const altLeft = (r ? r.left - wrap.left : preferLeft) - bw - 8;
    const preferTop = r ? r.top - wrap.top : box.y0;
    const pos = placeContextBox(preferLeft, preferTop, altLeft, bw, bh, box);
    bar.style.left = pos.left + 'px';
    bar.style.top = pos.top + 'px';
  }
  // The canvas is full-bleed under the floating inspector. The toolbar has to stay in the gap that is actually visible.
  function shownBox(el) {
    if (!el || el.hidden || typeof el.getBoundingClientRect !== 'function') return null;
    try {
      const cs = window.getComputedStyle && getComputedStyle(el);
      if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return null;
    } catch (e) { /* a missing style still has a rect */ }
    const r = el.getBoundingClientRect();
    if (!r || r.width < 2 || r.height < 2) return null;
    return r;
  }
  function canvasLimits(wrap) {
    const w = wrap || { left: 0, top: 0, width: 0, height: 0 };
    const width = w.width || Math.max(0, (w.right || 0) - (w.left || 0));
    const height = w.height || Math.max(0, (w.bottom || 0) - (w.top || 0));
    let x0 = 8, y0 = 64, x1 = width - 8, y1 = height - 8;
    const eat = (el, edge) => {
      const r = shownBox(el); if (!r) return;
      const originTop = w.top || 0, originLeft = w.left || 0;
      if (r.bottom <= originTop + 1 || r.top >= originTop + height - 1) return;
      if (r.right <= originLeft + 1 || r.left >= originLeft + width - 1) return;
      let side = edge;
      if (side === 'auto') {
        const cx = (r.left + r.right) / 2 - originLeft;
        const cy = (r.top + r.bottom) / 2 - originTop;
        if (r.width >= r.height && cy > height * 0.45) side = 'bottom';
        else if (cx > width * 0.62) side = 'right';
        else side = 'left';
      }
      if (side === 'left') x0 = Math.max(x0, r.right - originLeft + 8);
      else if (side === 'right') x1 = Math.min(x1, r.left - originLeft - 8);
      else if (side === 'top') y0 = Math.max(y0, r.bottom - originTop + 8);
      else if (side === 'bottom') y1 = Math.min(y1, r.top - originTop - 8);
    };
    eat(document.getElementById('ui3rail'), 'left');
    eat(document.getElementById('palette'), 'left');
    eat(document.getElementById('side'), 'right');
    if (document.body && document.body.classList.contains('ui3-code')) eat(document.getElementById('dock'), 'right');
    eat(document.getElementById('ui3top'), 'top');
    eat(document.getElementById('ui3tabs'), 'bottom');
    eat(document.getElementById('ui3tools'), 'auto');
    eat(document.getElementById('ui3zoom'), 'auto');
    eat(document.getElementById('ui3status'), 'auto');
    if (x1 < x0 + 48) x1 = x0 + 48;
    if (y1 < y0 + 36) y1 = y0 + 36;
    return { x0: x0, y0: y0, x1: x1, y1: y1 };
  }
  function placeContextBox(preferLeft, preferTop, altLeft, bw, bh, box) {
    let left = preferLeft, top = preferTop;
    if (left + bw > box.x1) left = altLeft;
    const maxLeft = Math.max(box.x0, box.x1 - bw);
    const maxTop = Math.max(box.y0, box.y1 - bh);
    left = Math.min(Math.max(left, box.x0), maxLeft);
    top = Math.min(Math.max(top, box.y0), maxTop);
    return { left: left, top: top };
  }

  function buildStatus() {
    const pill = document.createElement('section');
    pill.id = 'ui3status';
    pill.setAttribute('aria-label', 'Status');
    const status = document.getElementById('status');
    const dot = document.getElementById('connDot');
    const live = document.getElementById('stLive');
    if (live) pill.appendChild(live);
    if (status) pill.appendChild(status);
    if (dot) pill.appendChild(dot);
    document.body.appendChild(pill);
    const alert = document.createElement('p');
    alert.id = 'ui3alert';
    alert.hidden = true;
    alert.setAttribute('role', 'status');
    document.body.appendChild(alert);
    const peek = document.createElement('button');
    peek.type = 'button'; peek.id = 'ui3Peek'; peek.textContent = 'Serial'; peek.title = 'Open serial';
    peek.onclick = () => openDrawer('serial');
    document.body.appendChild(peek);
    const side = document.getElementById('side');
    const insp = document.getElementById('tab-insp');
    if (insp) insp.tabIndex = 0;
    document.querySelectorAll('#dock .tab').forEach((tab) => { tab.tabIndex = 0; });
    if (side && !$('#ui3check')) {
      const box = document.createElement('div');
      box.id = 'ui3check';
      box.innerHTML = '<h2>Circuit check</h2><p id="ui3checkText">No problems found.</p><canvas id="ui3spark" width="260" height="36" aria-hidden="true"></canvas>';
      side.appendChild(box);
    }
  }

  function buildWelcome() {
    const home = document.createElement('section');
    home.id = 'ui3home';
    home.tabIndex = 0;
    home.hidden = true;
    home.setAttribute('aria-label', 'Welcome');
    home.innerHTML = `<button type="button" id="ui3Classic">Classic UI</button>
      <div id="ui3Pick" class="ui3-pick" hidden></div>
      <div class="ui3-bento" id="ui3Desk">
      <div id="ui3BoardBar" class="ui3-board-bar" hidden>
        <button type="button" id="ui3Change">Change board</button>
        <button type="button" id="ui3Blank">New blank project</button>
      </div>
      <article class="ui3-card" id="ui3TourCard"><h2>Blink tour</h2>
        <p class="ui3-lede">Walk the Blink sketch on a real ESP32 DevKit. The tidy schematic stays available beside the breadboard.</p>
        <ol class="ui3-steps"><li>See the GPIO 2 wire to the LED.</li><li>Read pinMode, digitalWrite HIGH, digitalWrite LOW, and delay in the editor.</li><li>Change delay(1000) to delay(100), then run.</li></ol>
        <button type="button" id="ui3StartTour">Start the Blink tour</button></article>
      <article class="ui3-card" id="ui3PicoCard" hidden><h2>Pico Blink</h2>
        <p class="ui3-lede">Start on a Raspberry Pi Pico. The sketch blinks an LED on GP15 and the onboard LED on GP25.</p>
        <button type="button" id="ui3StartPico">Open Pico Blink</button></article>
      <article class="ui3-card" id="ui3RecentCard"><h2>Recent projects</h2><div id="ui3Recent" class="ui3-recent"></div>
        <p><button type="button" id="ui3Back" hidden>Back to circuit</button></p>
        <p class="ui3-lede">Learn &amp; help</p>
        <p><button type="button" id="ui3HomeKeys">Keyboard shortcuts</button> <a href="notices.html">Open-source notices</a></p>
        <p class="ui3-lede" id="ui3Legal">Simulator for ESP32. Not affiliated with Espressif, Arduino, or Wokwi.</p></article>
      <div id="ui3Gallery" class="ui3-gallery"></div>
      <div id="ui3AllEx" class="ui3-card ui3-more-ex"><h2>All examples</h2><div id="ui3AllList"></div></div>
    </div>`;
    document.getElementById('main').appendChild(home);
    $('#ui3Classic').onclick = () => { const sw = document.getElementById('uiSwitch'); if (sw) sw.click(); };
    $('#ui3StartTour').onclick = () => startTour();
    $('#ui3StartPico').onclick = () => openTemplate('pico-blink');
    $('#ui3Change').onclick = () => { if (window.Boards) Boards.clearBoardQuery(); boardForcePick = true; paintWelcome(); };
    $('#ui3Blank').onclick = () => {
      const kind = welcomeBoard();
      forceSch = true;
      if (window.Examples && app().importProject(Examples.newBlank(kind))) setHome(false);
    };
    $('#ui3Pick').onclick = (e) => {
      const b = e.target.closest('[data-board]');
      if (!b || !window.Boards) return;
      boardForcePick = false;
      Boards.clearBoardQuery();
      Boards.remember(b.dataset.board);
      paintWelcome();
    };
    $('#ui3Back').onclick = () => setHome(false);
    $('#ui3HomeKeys').onclick = () => click('bKeys');
    const tour = document.createElement('aside');
    tour.id = 'ui3tour';
    tour.hidden = true;
    tour.setAttribute('aria-label', 'Blink tour');
    tour.innerHTML = '<h2 id="ui3TourTitle">Blink tour</h2><p id="ui3TourStep"></p><p id="ui3TourNow" aria-live="polite"></p><div class="ui3-tour-nav"><button type="button" id="ui3TourBack">Back</button><button type="button" id="ui3TourNext">Next</button><button type="button" id="ui3TourHide">Skip</button></div>';
    document.body.appendChild(tour);
    const ring = document.createElement('div');
    ring.id = 'ui3TourRing';
    ring.hidden = true;
    ring.setAttribute('aria-hidden', 'true');
    document.body.appendChild(ring);
    $('#ui3TourBack').onclick = () => showTourStep(tourIndex - 1);
    $('#ui3TourNext').onclick = () => { if (tourIndex >= tourSteps().length - 1) stopTour(); else showTourStep(tourIndex + 1); };
    $('#ui3TourHide').onclick = () => stopTour();
  }
  function setHome(open) {
    if (open && tourOn) stopTour();
    document.body.classList.toggle('ui3-home', open);
    const home = document.getElementById('ui3home');
    if (home) home.hidden = !open;
    const back = document.getElementById('ui3Back');
    if (back) back.hidden = !(open && app().proj);
    if (open) paintWelcome();
  }
  function welcomeBoard() {
    if (!window.Boards) return 'esp32';
    return Boards.resolve(boardForcePick).board || 'esp32';
  }
  function paintWelcome() {
    const gallery = document.getElementById('ui3Gallery');
    const all = document.getElementById('ui3AllList');
    const recent = document.getElementById('ui3Recent');
    const pick = document.getElementById('ui3Pick');
    const desk = document.getElementById('ui3Desk');
    if (!gallery || !window.Examples) return;
    const choice = window.Boards ? Boards.resolve(boardForcePick) : { step: 'gallery', board: 'esp32', single: true };
    const legalText = (!choice.single && choice.board === 'pico')
      ? 'Simulator for Raspberry Pi Pico. Not affiliated with Raspberry Pi, Arduino, or Wokwi.'
      : (choice.single || choice.board === 'esp32')
        ? 'Simulator for ESP32. Not affiliated with Espressif, Arduino, or Wokwi.'
        : 'Circuit simulator. Not affiliated with Espressif, Raspberry Pi, Arduino, or Wokwi.';
    const legal = document.getElementById('ui3Legal');
    const moreLegal = document.getElementById('ui3MoreLegal');
    if (legal) legal.textContent = legalText;
    if (moreLegal) moreLegal.textContent = legalText;
    const picking = !choice.single && choice.step === 'pick';
    if (pick) {
      pick.hidden = !picking;
      if (picking) pick.innerHTML = '<h2>Pick a board</h2><p class="ui3-lede">Then you only see that board’s examples.</p><div class="ui3-pick-grid">' + Boards.cardsHtml('ui3-tile board-choice') + '</div>';
    }
    if (desk) desk.hidden = picking;
    if (picking) {
      const first = pick && pick.querySelector('button');
      if (first) first.focus();
      return;
    }
    const board = choice.board || 'esp32';
    const tourCard = document.getElementById('ui3TourCard');
    const picoCard = document.getElementById('ui3PicoCard');
    const bar = document.getElementById('ui3BoardBar');
    const more = document.getElementById('ui3AllEx');
    if (tourCard) tourCard.hidden = !choice.single && board !== 'esp32';
    if (picoCard) picoCard.hidden = choice.single || board !== 'pico';
    if (bar) bar.hidden = !!choice.single;
    if (more) more.hidden = !choice.single;
    const list = Examples.LIST || [];
    const byKey = Object.fromEntries(list.map((row) => [row[0], row[1]]));
    if (choice.single || !window.Boards) {
      gallery.innerHTML = FEATURED.filter(([k]) => byKey[k] || k === 'blank').map(([k, name, level]) =>
        `<button type="button" class="ui3-tile" data-ex="${esc(k)}"><span class="ui3-level">${esc(level)}</span><strong>${esc(byKey[k] || name)}</strong></button>`).join('');
      if (all) all.innerHTML = list.map(([k, name]) => `<button type="button" data-ex="${esc(k)}"><span>${esc(name)}</span></button>`).join('');
    } else {
      gallery.innerHTML = Boards.galleryHtml(board, 'ui3-tile');
      if (all) all.innerHTML = Boards.examplesFor(board).map((item) => `<button type="button" data-ex="${esc(item.key)}"><span>${esc(item.name)}</span></button>`).join('');
    }
    if (window.LearnHost && LearnHost.attach) LearnHost.attach(gallery, { step: 'gallery', board: board });
    gallery.onclick = (e) => { const b = e.target.closest('[data-ex]'); if (b) openTemplate(b.dataset.ex); };
    if (all) all.onclick = (e) => { const b = e.target.closest('[data-ex]'); if (b) openTemplate(b.dataset.ex); };
    if (recent && app().store && app().store.list) {
      const rows = app().store.list().slice(0, 6);
      recent.innerHTML = rows.length ? rows.map((p) => `<button type="button" data-proj="${esc(p.id)}">${esc(p.name || 'Untitled')}</button>`).join('') : '<p class="ui3-lede">No saved projects yet.</p>';
      recent.onclick = (e) => {
        const b = e.target.closest('[data-proj]'); if (!b) return;
        Promise.resolve(app().openProject(b.dataset.proj)).then((ok) => { if (ok) { forceSch = !requestedView; setHome(false); } });
      };
    }
  }
  async function openTemplate(key) {
    if (key === 'blank') {
      forceSch = true;
      const kind = welcomeBoard() === 'pico' ? 'pico' : 'esp32';
      if (window.Examples && app().importProject(Examples.newBlank(kind))) setHome(false);
      return;
    }
    if (app().ensureExamples) { try { await app().ensureExamples(); } catch (e) { /* examples.js is already on the page */ } }
    forceSch = true;
    const ok = app().cmd.loadExample ? await app().cmd.loadExample(key) : false;
    if (ok === false && !(app().proj && app().proj.example === key)) return;
    setHome(false);
  }
  function blank() {
    if (!window.Examples) return;
    app().newBlankDialog($('#ui3Name') || document.body, (kind) => {
      forceSch = true;
      if (app().importProject(Examples.newBlank(kind))) setHome(false);
    });
  }
  function tourSteps() {
    return [
      { place: 'bottom', title: 'The wire and GPIO 2', text: 'The yellow wire leaves GPIO 2 on the ESP32, goes through the resistor, and into the LED. The LED’s other leg goes to GND. The sketch has to use this same pin, or the LED will not blink.', apply: showWireStep },
      { place: 'bottom', title: 'pinMode sets the pin', text: 'This opens the sketch. setup() runs once. pinMode(LED_BUILTIN, OUTPUT) makes the pin an output so it can power the LED. On this ESP32, LED_BUILTIN is GPIO 2, the pin that yellow wire is plugged into.', apply: () => highlightCode('pinMode(LED_BUILTIN, OUTPUT)') },
      { place: 'bottom', title: 'HIGH turns the LED on', text: 'loop() repeats. digitalWrite(LED_BUILTIN, HIGH) drives GPIO 2 to about 3.3 V. Current flows out that pin, through the resistor, and the LED turns on.', apply: () => highlightCode('digitalWrite(LED_BUILTIN, HIGH)') },
      { place: 'bottom', title: 'LOW turns the LED off', text: 'digitalWrite(LED_BUILTIN, LOW) drives GPIO 2 down to 0 V. The LED turns off. HIGH is on and LOW is off.', apply: () => highlightCode('digitalWrite(LED_BUILTIN, LOW)') },
      { place: 'bottom', title: 'delay sets the speed', text: 'delay(1000) waits 1000 milliseconds, one second. The first delay holds the LED on. The second delay holds it off. That is a one-second blink.', apply: () => highlightCode('delay(1000)') },
      { place: 'bottom', title: 'Try a faster blink', text: 'Change both delay(1000) calls to delay(100). The LED then stays on for a tenth of a second and off for a tenth of a second, so it blinks much faster. The first delay is selected. Type the new number, then press Next and Run.', apply: () => highlightCode('delay(1000)', true) },
      { place: phone() ? 'top' : 'bottom', title: 'Run the sketch', text: 'Press Run and watch the LED. delay(100) blinks faster than delay(1000). Press Stop when you are done.', apply: showRunStep },
    ];
  }
  function startTour() {
    if (!window.Examples || !Examples.EX || !Examples.EX.blink) return;
    const raw = Examples.EX.blink();
    raw.name = 'Blink tour';
    delete raw.example;
    prefer2d = true;
    tourOn = true;
    tourIndex = 0;
    if (!app().importProject(raw)) { tourOn = false; return; }
    setHome(false);
    showTourStep(0);
  }
  function stopTour() {
    tourOn = false;
    tourLine = -1;
    const c = document.getElementById('ui3tour');
    if (c) c.hidden = true;
    clearLine();
    const ring = document.getElementById('ui3TourRing');
    if (ring) ring.hidden = true;
  }
  function showTourStep(i) {
    if (!tourOn) return;
    const steps = tourSteps();
    tourIndex = Math.max(0, Math.min(steps.length - 1, i));
    const step = steps[tourIndex];
    const card = document.getElementById('ui3tour');
    if (!card) return;
    card.hidden = false;
    card.classList.toggle('ui3-tour-top', step.place === 'top');
    card.dataset.step = String(tourIndex);
    const label = document.getElementById('ui3TourStep');
    if (label) label.textContent = `Step ${tourIndex + 1} of ${steps.length}. ${step.title}`;
    const body = document.getElementById('ui3TourNow');
    if (body) body.textContent = step.text;
    const back = document.getElementById('ui3TourBack');
    if (back) back.disabled = tourIndex === 0;
    const next = document.getElementById('ui3TourNext');
    if (next) next.textContent = tourIndex === steps.length - 1 ? 'Done' : 'Next';
    step.apply();
  }
  function clearLine() {
    tourLine = -1;
    const mark = document.getElementById('ui3TourLine');
    if (mark) mark.remove();
  }
  function hideRing() {
    const ring = document.getElementById('ui3TourRing');
    if (ring) ring.hidden = true;
  }
  function openTourCode() {
    document.body.classList.remove('ui3-parts', 'ui3-props', 'ui3-more');
    closeMore();
    openDrawer('code');
    hideRing();
    syncPhone();
  }
  function closeTourCode() {
    setDrawer(false);
    document.body.classList.remove('ui3-parts', 'ui3-props', 'ui3-more');
    closeMore();
    syncPhone();
  }
  function bindTourScroll() {
    const ta = document.getElementById('code');
    if (!ta || ta.dataset.tourScroll === '1') return;
    ta.dataset.tourScroll = '1';
    ta.addEventListener('scroll', () => { if (tourOn && tourLine >= 0) layoutMark(false); });
  }
  function highlightCode(needle, select) {
    openTourCode();
    const ta = document.getElementById('code');
    if (!ta) return;
    const lines = String(ta.value || '').split('\n');
    let idx = lines.findIndex((line) => line.includes(needle));
    if (idx < 0) idx = 0;
    tourLine = idx;
    tourNeedle = needle;
    const at = String(ta.value || '').indexOf(needle);
    if (select && at >= 0) ta.setSelectionRange(at, at + needle.length);
    else {
      const pos = lines.slice(0, idx).join('\n').length + (idx ? 1 : 0);
      ta.setSelectionRange(pos, pos);
    }
    bindTourScroll();
    const step = tourIndex;
    requestAnimationFrame(() => {
      if (!tourOn || tourIndex !== step) return;
      layoutMark(true);
      ta.focus();
    });
  }
  function layoutMark(doScroll) {
    const ta = document.getElementById('code');
    if (!ta || tourLine < 0) return;
    const cs = getComputedStyle(ta);
    const lh = parseFloat(cs.lineHeight) || 20;
    const pad = parseFloat(cs.paddingTop) || 0;
    if (doScroll) ta.scrollTop = Math.max(0, tourLine * lh);
    const host = ta.parentElement;
    if (!host) return;
    let mark = document.getElementById('ui3TourLine');
    if (!mark) {
      mark = document.createElement('div');
      mark.id = 'ui3TourLine';
      mark.setAttribute('aria-hidden', 'true');
      host.appendChild(mark);
    }
    mark.style.top = (pad + tourLine * lh - ta.scrollTop) + 'px';
    mark.style.height = lh + 'px';
    const lines = String(ta.value || '').split('\n');
    mark.dataset.source = lines[tourLine] || '';
    mark.dataset.needle = tourNeedle;
    mark.dataset.line = String(tourLine + 1);
  }
  function shown(el) {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const points = [[r.left + r.width / 2, r.top + r.height / 2], [r.left + Math.min(8, r.width / 2), r.top + Math.min(8, r.height / 2)]];
    return points.some(([x, y]) => {
      if (x < 1 || y < 1 || x > window.innerWidth - 1 || y > window.innerHeight - 1) return false;
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) return false;
      const hit = document.elementFromPoint(x, y);
      return !!(hit && (hit === el || el.contains(hit)));
    });
  }
  function placeRing(el, selector) {
    const ring = document.getElementById('ui3TourRing');
    if (!ring) return;
    if (!el) { ring.hidden = true; return; }
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) { ring.hidden = true; return; }
    ring.hidden = false;
    ring.dataset.target = selector;
    ring.style.left = Math.max(0, r.left - 4) + 'px';
    ring.style.top = Math.max(0, r.top - 4) + 'px';
    ring.style.width = (r.width + 8) + 'px';
    ring.style.height = (r.height + 8) + 'px';
  }
  function showWireStep() {
    closeTourCode();
    clearLine();
    if (document.body.classList.contains('viewsch') || document.body.classList.contains('view3d')) app().cmd.view2d();
    if (app().editor && app().editor.fit) app().editor.fit();
    const step = tourIndex;
    requestAnimationFrame(() => {
      if (!tourOn || tourIndex !== step) return;
      const led = document.querySelector('#lParts [data-id="LED1"]');
      const view = document.getElementById('bView2d');
      if (led && shown(led)) placeRing(led, '#lParts [data-id="LED1"]');
      else placeRing(view, '#bView2d');
    });
  }
  function showRunStep() {
    closeTourCode();
    clearLine();
    const selector = phone() ? '#ui3TabRun' : '#ui3Run';
    placeRing(document.querySelector(selector), selector);
  }

  function buildPhone() {
    const nav = document.createElement('nav');
    nav.id = 'ui3tabs';
    nav.setAttribute('aria-label', 'Workspace');
    nav.innerHTML = `<button type="button" data-phone="circuit">Circuit</button><button type="button" data-phone="parts">Parts</button><button type="button" id="ui3TabRun" data-phone="run">Run</button><button type="button" data-phone="code">Code</button><button type="button" data-phone="more" aria-haspopup="dialog" aria-expanded="false" aria-controls="ui3more">More</button>`;
    document.body.appendChild(nav);
    nav.onclick = (e) => {
      const b = e.target.closest('[data-phone]'); if (!b) return;
      const k = b.dataset.phone;
      if (k === 'run') { click(document.body.classList.contains('running') ? 'bStop' : 'bRun'); return; }
      document.body.classList.remove('ui3-parts', 'ui3-props', 'ui3-more');
      if (k === 'circuit') { setDrawer(false); syncPhone(); return; }
      if (k === 'parts') { setDrawer(false); document.body.classList.add('ui3-parts'); }
      else if (k === 'code') openDrawer('code');
      else { setDrawer(false); document.body.classList.add('ui3-more'); const m = document.getElementById('ui3more'); if (m) { m.hidden = false; m.focus(); } b.setAttribute('aria-expanded', 'true'); }
      syncPhone();
    };
    const more = document.createElement('section');
    more.id = 'ui3more';
    more.hidden = true;
    more.tabIndex = 0;
    more.setAttribute('role', 'dialog');
    more.setAttribute('aria-modal', 'true');
    more.setAttribute('aria-label', 'More');
    more.innerHTML = `<h2>Interface</h2><button type="button" data-go="classic">Classic UI</button><h2>Project</h2><p id="ui3moreProj"></p><button type="button" data-go="home">Home</button><h2>Simulation</h2><div id="ui3ModePhone"></div><button type="button" data-go="restart">Restart</button><button type="button" data-go="reset">Reset</button><button type="button" data-go="flags">Build flags</button><h2>View</h2><button type="button" data-go="sch">Schematic</button><button type="button" data-go="2d">Breadboard</button><button type="button" data-go="3d">3D</button><button type="button" data-go="tidy">Tidy layout</button><button type="button" data-go="board">Board layout</button><button type="button" data-go="props">Properties</button><button type="button" data-go="theme">Theme</button><button type="button" data-go="map">Minimap</button><button type="button" data-go="ortho">Right-angle wires</button><button type="button" data-go="flow">Animate current</button><h2>Account</h2><button type="button" data-go="account">Sign in</button><button type="button" data-go="about">About</button><button type="button" data-go="keys">Keyboard shortcuts</button><h2>Legal</h2><a href="notices.html">Open-source notices</a><p id="ui3MoreLegal">Open Source Box. Not affiliated with Espressif, Raspberry Pi, Arduino, or Wokwi.</p><button type="button" data-go="close">Close</button>`;
    document.body.appendChild(more);
    more.onclick = (e) => {
      const b = e.target.closest('[data-go]'); if (!b) return;
      if (b.hidden || b.getAttribute('aria-disabled') === 'true') return;
      const go = b.dataset.go;
      closeMore();
      if (go === 'close') return;
      if (go === 'classic') { const sw = document.getElementById('uiSwitch'); if (sw) sw.click(); return; }
      if (go === 'home') setHome(true);
      else if (go === 'restart') click('bRestart');
      else if (go === 'reset') click('bReset');
      else if (go === 'flags') { openDrawer('code'); const d = document.getElementById('codeAdvanced'); if (d) d.open = true; const inp = document.getElementById('inDefines'); if (inp) inp.focus(); }
      else if (go === 'sch') click('bViewSch');
      else if (go === '2d') click('bView2d');
      else if (go === '3d') click('bView3d');
      else if (go === 'tidy') click('schLayTidy');
      else if (go === 'board') click('schLayBoard');
      else if (go === 'props') openProps();
      else if (go === 'theme') click('bTheme');
      else if (go === 'map') click('bMap');
      else if (go === 'ortho') click('cbOrtho');
      else if (go === 'flow') click('cbFlow');
      else if (go === 'account') account();
      else if (go === 'about') openDrawer('about');
      else if (go === 'keys') click('bKeys');
    };
    applyWebgl();
    placeMode();
    window.addEventListener('resize', placeMode);
  }
  function placeMode() {
    const sel = document.getElementById('ui3Mode'); if (!sel) return;
    const label = document.getElementById('ui3Board');
    const slot = document.getElementById(phone() ? 'ui3ModePhone' : 'ui3ModeDesk');
    if (!slot) return;
    if (label && label.parentNode !== slot) slot.insertBefore(label, slot.firstChild);
    if (sel.parentNode !== slot) slot.appendChild(sel);
  }
  function closeMore() {
    document.body.classList.remove('ui3-more');
    const m = document.getElementById('ui3more'); if (m) m.hidden = true;
    const b = document.querySelector('#ui3tabs [data-phone="more"]');
    if (b) b.setAttribute('aria-expanded', 'false');
  }
  function syncPhone() {
    const sheet = document.body.classList.contains('ui3-parts') ? 'parts' : document.body.classList.contains('ui3-code') ? 'code' : document.body.classList.contains('ui3-more') ? 'more' : 'circuit';
    document.querySelectorAll('#ui3tabs [data-phone]').forEach((b) => b.classList.toggle('on', b.dataset.phone === sheet));
    const more = document.getElementById('ui3more');
    if (more) more.hidden = !document.body.classList.contains('ui3-more');
  }

  function buildPaletteExtras() {
    const pal = document.getElementById('palette'); if (!pal || $('#ui3chips')) return;
    document.querySelectorAll('.pitem').forEach((it) => { const g = it.closest('.pgrid'); if (g && !it.dataset.cat) it.dataset.cat = g.dataset.cat || ''; });
    const list = document.getElementById('palList');
    const cat = document.createElement('div'); cat.className = 'pcat'; cat.dataset.cat = 'Starter'; cat.textContent = 'Starter';
    const grid = document.createElement('div'); grid.className = 'pgrid'; grid.dataset.cat = 'Starter';
    list.prepend(grid); list.prepend(cat);
    const starter = STARTER.slice();
    if (window.PicoBoards && PicoBoards.enabled()) starter.push('pico');
    starter.forEach((t) => { const it = list.querySelector(`.pitem[data-type="${t}"]`); if (it) { it.dataset.cat = 'Starter'; grid.appendChild(it); } });
    document.querySelectorAll('.pitem').forEach((it) => {
      if (it.querySelector('.ui3-spec') || !window.Parts) return;
      const d = Parts.T[it.dataset.type]; if (!d) return;
      const s = document.createElement('small'); s.className = 'ui3-spec'; s.textContent = specOf(it.dataset.type, d);
      if (s.textContent) it.appendChild(s);
    });
    const row = document.createElement('div');
    row.id = 'ui3chips'; row.className = 'ui3-chips'; row.tabIndex = 0; row.setAttribute('role', 'toolbar'); row.setAttribute('aria-label', 'Part categories');
    const cats = [];
    pal.querySelectorAll('.pcat').forEach((c) => { if (c.dataset.cat && !cats.includes(c.dataset.cat)) cats.push(c.dataset.cat); });
    ['All', ...cats].forEach((c, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = c; b.setAttribute('aria-pressed', i ? 'false' : 'true');
      b.onclick = () => { chip = c; row.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false')); applyChip(); };
      row.appendChild(b);
    });
    const search = pal.querySelector('.pal-search');
    if (search) search.after(row);
    const input = document.getElementById('palSearch');
    if (input && !input.dataset.ui3) {
      input.dataset.ui3 = '1';
      const prev = input.oninput;
      input.oninput = (e) => { if (typeof prev === 'function') prev.call(input, e); applyChip(); };
    }
  }
  function specOf(type, d) {
    const r = d.props && d.props.r;
    if (r) { const n = Number(r); const text = n >= 1000 ? (n / 1000) + ' kΩ' : n + ' Ω'; return type === 'resistor' && n === 220 ? text + ' · ¼ W' : text; }
    if (d.props && d.props.color) return String(d.props.color);
    return d.cat || '';
  }
  function applyChip() {
    if (chip === 'All') return;
    document.querySelectorAll('.pitem').forEach((it) => { if (it.dataset.cat !== chip) it.hidden = true; });
    document.querySelectorAll('.pgrid').forEach((g) => {
      const any = [...g.children].some((c) => !c.hidden);
      g.hidden = !any;
      if (g.previousElementSibling && g.previousElementSibling.classList.contains('pcat')) g.previousElementSibling.hidden = !any;
    });
  }

  function openExamples() {
    if (!window.Examples) return;
    openMenu($('#ui3rail [data-rail="examples"]') || $('#ui3Name'), () => (Examples.LIST || []).map(([k, name]) => [name, () => openTemplate(k)]));
  }
  function openMenu(anchor, items) {
    closeMenu();
    const list = typeof items === 'function' ? items() : items;
    const box = document.createElement('div');
    box.className = 'ui3-menu';
    box.tabIndex = 0;
    box.setAttribute('role', 'menu');
    list.forEach((item) => {
      const node = item[2] ? document.createElement('a') : document.createElement('button');
      if (!item[2]) node.type = 'button';
      node.setAttribute('role', 'menuitem');
      node.textContent = item[0];
      if (item[2]) node.href = item[2];
      else node.onclick = () => { closeMenu(); item[1](); };
      box.appendChild(node);
    });
    document.body.appendChild(box);
    menu = box;
    const r = anchor.getBoundingClientRect();
    const w = box.offsetWidth, h = box.offsetHeight;
    let left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
    let top = r.bottom + 6;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
    box.style.left = left + 'px';
    box.style.top = top + 'px';
    if (anchor.setAttribute) anchor.setAttribute('aria-expanded', 'true');
    box.dataset.anchor = anchor.id || '';
    const first = box.querySelector('button,a'); if (first) first.focus();
  }
  function closeMenu() {
    if (!menu) return;
    const id = menu.dataset.anchor;
    if (id) { const a = document.getElementById(id); if (a) a.setAttribute('aria-expanded', 'false'); }
    menu.remove(); menu = null;
  }

  function account() {
    const state = window.clAuth && clAuth.getState && clAuth.getState();
    if (state && state.signed_in) { const out = document.getElementById('bSignOut'); if (out) out.click(); return; }
    if (window.clAuth && clAuth.openWindow) clAuth.openWindow({ opener: document.getElementById('ui3Account') });
    else click('bSignIn');
  }
  function rename() {
    const p = app().proj; if (!p || app().readOnly) return;
    const n = prompt('Project name', p.name || '');
    if (!n || !String(n).trim()) return;
    p.name = String(n).trim();
    const t = document.getElementById('projTitle'); if (t) t.textContent = p.name;
    app().cmd.save();
    syncId();
  }
  function minimapOff() {
    let saved = null;
    try { saved = clStorage.local.getItem('esp32lab.ui.minimap'); } catch (e) { saved = ''; }
    const mm = document.getElementById('minimap');
    if (saved == null && mm && !mm.classList.contains('off')) click('bMap');
  }

  function boardTitle(p) {
    if (!p || !p.parts) return 'ESP32 DevKit V1';
    const pico = p.parts.find((q) => q && q.type === 'pico');
    if (!pico) return 'ESP32 DevKit V1';
    return pico.props && pico.props.variant === 'picow' ? 'Pico W' : 'Raspberry Pi Pico';
  }
  function projectLabel() {
    const p = app() && app().proj;
    if (!p) return 'No project';
    const name = String(p.name || '').trim();
    if (name) return name;
    const ex = new URLSearchParams(location.search).get('ex');
    return ex || 'Untitled';
  }
  function syncId() {
    const name = document.getElementById('ui3Name');
    const save = document.getElementById('ui3Save');
    const p = app() && app().proj;
    const label = projectLabel();
    if (name) name.textContent = label;
    const board = document.getElementById('ui3Board');
    if (board) board.textContent = boardTitle(p);
    if (save) save.textContent = !p ? '' : app().readOnly ? 'Example' : app().saveState === 'unsaved' ? 'Not saved' : 'Saved locally';
    const moreName = document.getElementById('ui3moreProj');
    if (moreName && moreName.textContent !== label) moreName.textContent = label;
  }
  function webglOk() {
    try {
      const c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl')));
    } catch (e) { return false; }
  }
  // Same rule as the desktop view switch: phones and other touch-first devices stay in 2D, and so does a browser with no WebGL.
  function threeDBlocked() {
    if (document.body && document.body.classList.contains('no3d')) return true;
    const mm = (q) => !!(window.matchMedia && window.matchMedia(q).matches);
    const ua = (navigator && navigator.userAgent) || '';
    const touchUA = /Mobi|Android|iPhone|iPad|iPod/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua));
    const env = { coarse: mm('(pointer: coarse)'), fine: mm('(any-pointer: fine)'), touchUA: touchUA };
    if (window.ViewChrome && ViewChrome.blocks3d) return !!ViewChrome.blocks3d(env);
    return !!(touchUA || (env.coarse && !env.fine));
  }
  function threeDAvailable() { return webglOk() && !threeDBlocked(); }
  function applyWebgl() {
    const ok = threeDAvailable();
    const view = document.getElementById('bView3d');
    if (view) {
      view.disabled = !ok;
      view.title = ok ? '3D cinematic view (WebGL)' : webglOk() ? '3D view is desktop-only for now' : '3D needs WebGL, which this browser does not provide';
    }
    const item = document.querySelector('#ui3more [data-go="3d"]');
    if (!item) return;
    item.hidden = !ok;
    item.setAttribute('aria-disabled', ok ? 'false' : 'true');
    item.title = ok ? '3D view' : webglOk() ? '3D view is desktop-only for now' : '3D needs WebGL, which this browser does not provide';
  }
  function syncRun() {
    const busy = document.getElementById('bRun');
    const spinning = busy && busy.classList.contains('spinning');
    const onRun = document.body.classList.contains('running');
    const label = spinning ? ((busy.querySelector('span') && busy.querySelector('span').textContent) || 'Building…') : onRun ? 'Stop' : 'Run';
    ['ui3Run', 'ui3TabRun'].forEach((id) => {
      const b = document.getElementById(id); if (!b) return;
      if (b.textContent !== label) b.textContent = label;
      b.setAttribute('aria-label', label);
      b.setAttribute('aria-busy', spinning ? 'true' : 'false');
    });
    const acc = document.getElementById('ui3Account');
    const state = window.clAuth && clAuth.getState && clAuth.getState();
    if (acc && state) acc.textContent = state.signed_in ? (state.display_name || 'Account') : 'Sign in';
  }
  function syncAlerts() {
    const dot = document.getElementById('connDot');
    const alert = document.getElementById('ui3alert');
    if (!alert || !dot) return;
    const bad = dot.classList.contains('bad');
    alert.hidden = !bad;
    if (bad) {
      const title = dot.title || '';
      alert.textContent = !title || title === 'Backend connection'
        ? "Can't reach the simulator right now. Your work is saved on this device."
        : title;
    }
    const strip = document.getElementById('compileStrip');
    const err = !!(strip && !strip.hidden && strip.getBoundingClientRect().height > 2);
    alert.style.top = '';
    alert.style.bottom = '';
    alert.style.left = '';
    alert.style.right = '';
    alert.style.width = '';
    alert.style.transform = '';
    if (phone()) return;
    const views = document.getElementById('ui3views');
    let top = views && views.getBoundingClientRect().height > 2 ? views.getBoundingClientRect().bottom + 8 : 116;
    if (err) top = Math.max(top, strip.getBoundingClientRect().bottom + 8);
    if (!bad) return;
    alert.style.top = top + 'px';
    alert.style.left = '430px';
    alert.style.right = '320px';
    alert.style.width = 'auto';
    alert.style.transform = 'none';
  }
  function syncLive() {
    paintNets();
    paintBadges();
    paintCheck();
    const serial = document.getElementById('serial');
    const peek = document.getElementById('ui3Peek');
    if (serial && peek) {
      const text = (serial.textContent || '').trim().split('\n').filter(Boolean).slice(-1)[0] || 'Serial';
      peek.textContent = text.length > 42 ? text.slice(0, 42) + '…' : text;
    }
    const wiring = app().editor && app().editor.mode && app().editor.mode.k === 'wire';
    const sel = document.getElementById('ui3Select');
    const wire = document.getElementById('ui3Wire');
    if (sel) sel.setAttribute('aria-pressed', wiring ? 'false' : 'true');
    if (wire) wire.setAttribute('aria-pressed', wiring ? 'true' : 'false');
    if (tourOn && tourLine >= 0) layoutMark(false);
    if (app().editor && app().editor.sel) placeContext(app().editor.sel);
  }
  function paintNets() {
    const proj = app().proj; if (!proj) return;
    const ledNets = new Set();
    try {
      if (app().sim && app().sim.netAt && window.Parts) {
        proj.parts.forEach((p) => {
          if (p.type !== 'led' || !Parts.T.led) return;
          Parts.T.led.pins(p).forEach((pin) => {
            const w = Parts.pinWorld(p, pin);
            const n = app().sim.netAt(w.x, w.y);
            if (n != null) ledNets.add(n);
          });
        });
      }
    } catch (e) { /* the next tick retries */ }
    document.querySelectorAll('#lWires .wire').forEach((g) => {
      const w = proj.wires.find((x) => x.id === g.getAttribute('data-wid'));
      g.classList.remove('net-gnd', 'net-led', 'net-sig', 'net-pwr');
      if (!w) return;
      let cls = 'net-sig';
      if (w.color === 'black' || w.color === 'gray' || w.color === 'brown') cls = 'net-gnd';
      else if (w.color === 'red') cls = 'net-pwr';
      if (app().sim && app().sim.netAt && ledNets.size) {
        const n = app().sim.netAt(w.a.x, w.a.y);
        if (ledNets.has(n) && cls !== 'net-gnd') cls = 'net-led';
      }
      g.classList.add(cls);
    });
    const svg = document.getElementById('stageSch');
    if (!svg) return;
    let cls = 'net-sig';
    svg.querySelectorAll('.sch-hitnet, .sch-wire').forEach((el) => {
      if (el.classList.contains('sch-hitnet')) {
        const name = (el.dataset.name || '').toUpperCase();
        cls = name.includes('GND') ? 'net-gnd' : name.includes('LED') ? 'net-led' : 'net-sig';
      } else {
        el.classList.remove('net-gnd', 'net-led', 'net-sig');
        el.classList.add(cls);
      }
    });
  }
  function paintBadges() {
    const host = document.getElementById('ui3badges'); if (!host || !app().proj) return;
    const wrap = document.getElementById('stageWrap').getBoundingClientRect();
    const sch = document.body.classList.contains('viewsch');
    const rows = [];
    const push = (el, text) => {
      if (!el || !text) return;
      const r = el.getBoundingClientRect();
      if (r.width < 2) return;
      rows.push({ text, x: Math.max(4, r.right - wrap.left + 4), y: Math.max(4, r.top - wrap.top) });
    };
    app().proj.parts.forEach((p) => {
      if (p.type !== 'led' && p.type !== 'resistor' && p.type !== 'esp32') return;
      const el = sch ? document.querySelector(`#stageSch [data-pid="${CSS.escape(p.id)}"]`) : document.querySelector(`#lParts [data-id="${CSS.escape(p.id)}"]`);
      let text = '';
      if (p.type === 'resistor') text = (Number(p.props.r) || 0) + ' Ω';
      if (p.type === 'led' && app().sim) {
        const i = Math.abs((app().sim.partState(p) || {}).i || 0);
        text = i > 0.00005 && window.Parts ? Parts.fmt(i, 'A') : (p.props.color || 'LED');
      }
      if (p.type === 'esp32' && app().sim && app().sim.espRuntime) {
        try {
          const rt = app().sim.espRuntime(p);
          const pin = rt && rt.pins && rt.pins[2];
          text = pin ? ('GPIO2 · ' + (pin.out ? (pin.level ? 'HIGH' : 'LOW') : 'IN')) : 'GPIO2';
        } catch (e) { text = 'GPIO2'; }
      }
      push(el, text);
    });
    host.innerHTML = rows.slice(0, 6).map((r) => `<span class="ui3-badge" style="left:${r.x}px;top:${r.y}px">${esc(r.text)}</span>`).join('');
  }
  function paintCheck() {
    const el = document.getElementById('ui3checkText'); if (!el || !app().proj) return;
    const res = app().proj.parts.find((p) => p.type === 'resistor' && p.id === 'R1') || app().proj.parts.find((p) => p.type === 'resistor');
    const led = app().proj.parts.find((p) => p.type === 'led');
    let text = 'No problems found.';
    const warn = document.getElementById('warnList');
    if (warn && warn.textContent && warn.textContent.trim() && warn.textContent.trim() !== 'none') text = warn.textContent.trim();
    else if (res && led && app().sim) {
      const i = Math.abs((app().sim.partState(led) || {}).i || 0);
      if (i > 0.00005) {
        const ma = (i * 1000);
        text = `Current is limited by ${res.id}, ${ma.toFixed(1)} mA, ${i < 0.02 ? 'safe' : 'high — check the resistor'}.`;
        if (!reduced()) { spark.push(ma); if (spark.length > 40) spark.shift(); drawSpark(); }
      }
    }
    if (el.textContent !== text) el.textContent = text;
  }
  function drawSpark() {
    const c = document.getElementById('ui3spark'); if (!c || !spark.length) return;
    const g = c.getContext('2d'); if (!g) return;
    const w = c.width, h = c.height;
    g.clearRect(0, 0, w, h);
    g.strokeStyle = '#22d3ee'; g.lineWidth = 1.5; g.beginPath();
    const max = Math.max(8, ...spark);
    spark.forEach((v, i) => {
      const x = (i / Math.max(1, spark.length - 1)) * (w - 4) + 2;
      const y = h - 4 - (v / max) * (h - 8);
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    });
    g.stroke();
  }

  function watch() {
    new MutationObserver(syncAll).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    const dot = document.getElementById('connDot');
    if (dot) new MutationObserver(syncAlerts).observe(dot, { attributes: true });
    window.addEventListener('projectchange', () => {
      syncId();
      if (!app().proj) return;
      const arriving = prefer2d || forceSch || !sawProject;
      sawProject = true;
      if (arriving) setHome(false);
      if (prefer2d) { prefer2d = false; app().cmd.view2d(); }
      else if (forceSch) { forceSch = false; if (!requestedView) app().cmd.viewSch(); }
    });
    window.addEventListener('authchange', syncRun);
    const keys = document.getElementById('keysList');
    if (keys && !keys.querySelector('[data-ui3-key]')) {
      const row = document.createElement('div');
      row.className = 'krow';
      row.dataset.ui3Key = 'code';
      row.innerHTML = '<span>Open or close code</span><span><kbd>Ctrl J</kbd></span>';
      keys.appendChild(row);
    }
    document.addEventListener('click', (e) => {
      const c = e.target.closest && e.target.closest('[data-collapse]');
      if (!c) return;
      e.preventDefault();
      e.stopPropagation();
      const k = c.dataset.collapse;
      if (k === 'palette') {
        if (phone()) { document.body.classList.remove('ui3-parts'); syncPhone(); }
        else { document.body.classList.add('ui3-pal-min'); syncRail(); }
      } else if (k === 'side') {
        if (phone()) { document.body.classList.remove('ui3-props'); syncPhone(); }
        else { document.body.classList.add('ui3-side-min'); syncRail(); }
      } else if (k === 'dock') setDrawer(false);
    }, true);
    document.addEventListener('keydown', onStudioKey);
    document.addEventListener('keyup', (e) => {
      if (e.key !== ' ') return;
      const ed = app() && app().editor;
      if (ed) ed._spacePan = false;
    });
    document.addEventListener('pointerdown', (e) => {
      if (!menu || menu.contains(e.target)) return;
      if (e.target.closest && e.target.closest('[aria-expanded="true"]')) return;
      closeMenu();
    }, true);
    setInterval(() => { syncRun(); syncAlerts(); syncLive(); }, 400);
  }
  function syncAll() { syncId(); syncRun(); syncAlerts(); syncRail(); syncPhone(); placeMode(); applyWebgl(); }
  function onStudioKey(e) {
    if (e.key === ' ' && !e.repeat && spacePanFocus(e.target)) {
      const ed = app() && app().editor;
      if (ed) { ed._spacePan = true; e.preventDefault(); }
    }
    if (e.key !== 'Escape') return;
    if (tourOn) { stopTour(); return; }
    if (menu) { closeMenu(); return; }
    if (document.body.classList.contains('ui3-more')) { closeMore(); return; }
    if (document.body.classList.contains('ui3-code')) { setDrawer(false); return; }
    if (document.body.classList.contains('ui3-parts') || document.body.classList.contains('ui3-props')) {
      document.body.classList.remove('ui3-parts', 'ui3-props'); syncPhone();
    }
  }

  function kick() {
    if (!on() || (document.body && document.body.dataset.ui3 === '1')) return;
    if (!document.body || !app() || !app().editor) return;
    boot();
  }
  document.addEventListener('DOMContentLoaded', kick);
  window.addEventListener('load', kick);
  window.UI3 = ui3Api(window.UI3);
  kick();
  setTimeout(kick, 0);
})();
