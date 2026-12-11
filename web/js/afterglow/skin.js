/* Afterglow skin loader. The server adds this file, its stylesheet and <meta name="skin" content="afterglow">
 * only when SIM_THEME=afterglow; with the flag off none of it is on the page. ?skin=off turns it off for one visit.
 * It sets data-skin="afterglow" on <html>, keeps the room dark, and while the home page is open shows the
 * Afterglow landing (afterglow/index.html: the design's page, its three.js scene, HUD and poster fallbacks)
 * instead. The landing's links come back to the lab's editor, Examples, Boards, sign-in or one example.
 * It does not touch the editor, the simulator, sign-in or saved projects. */
(function (root) {
  'use strict';
  var doc = root.document, html = doc && doc.documentElement;
  if (!html) return;
  var meta = doc.querySelector('meta[name="skin"]');
  var skin = meta ? String(meta.getAttribute('content') || '').trim().toLowerCase() : '';
  var q = null;
  try { q = new URLSearchParams(root.location.search); } catch (e) { q = null; }
  var asked = q ? String(q.get('skin') || '').toLowerCase() : '';
  var links = doc.querySelectorAll('link[data-skin-css]');
  if (skin !== 'afterglow' || asked === 'off' || asked === '0') {
    for (var i = 0; i < links.length; i++) links[i].parentNode.removeChild(links[i]);
    return;
  }
  html.setAttribute('data-skin', 'afterglow');
  var src = (doc.currentScript && doc.currentScript.src) || '';
  var landingUrl = src ? new URL('../../afterglow/index.html', src) : null;
  function dark() { if (html.getAttribute('data-theme') !== 'dark') html.setAttribute('data-theme', 'dark'); }
  dark();
  var tc = doc.querySelector('meta[name="theme-color"]');
  if (tc) tc.setAttribute('content', '#06080d');

  /* The landing's links come back here as #workbench, #boards, #examples, #signin or ?ex=<example>#workbench.
     #examples and #signin are not app routes: open the editor, then the Examples browser or the sign-in window. */
  var want = '';
  try {
    var hh = String(root.location.hash || '').toLowerCase();
    if (hh === '#examples' || hh === '#signin') {
      want = hh.slice(1);
      root.history.replaceState(null, '', root.location.pathname + root.location.search + '#workbench');
    }
  } catch (e) { want = ''; }
  var home = null, leaving = false;
  function homeOpen() { return !!(home && !home.hidden && home.isConnected); }
  /* While the home page would show, show the Afterglow landing instead: it is its own page (afterglow/), so it
     needs no frame (the site sends X-Frame-Options) and keeps the design's markup, CSS and scene as they are. */
  function toLanding() {
    if (leaving || !landingUrl) return;
    leaving = true;
    html.classList.add('ag-landing-open');
    if (q) ['gl', 'static', 'capture', 'brand'].forEach(function (k) { if (q.has(k)) landingUrl.searchParams.set(k, q.get(k) || ''); });
    root.location.replace(landingUrl.href);
  }
  function sync() {
    var h = doc.getElementById('home');
    if (h !== home) home = h;
    if (homeOpen() && !want) toLanding();
  }
  function click(sel) { var el = doc.querySelector(sel); if (el && el.getClientRects().length) { el.click(); return true; } return false; }
  function signIn() {
    var b = Array.prototype.find.call(doc.querySelectorAll('button,a'), function (x) { return /^\s*Sign in\s*$/i.test(x.textContent) && x.offsetParent; });
    if (b) { b.click(); return true; }
    return false;
  }
  function finish() {
    if (!want) return;
    var tries = 0;
    var t = setInterval(function () {
      tries += 1;
      var done = want === 'examples' ? (click('#hudExamples') || click('#bExamples')) : signIn();
      if (done || tries > 40) { clearInterval(t); want = ''; }
    }, 250);
  }
  function watch() {
    sync();
    finish();
    if (!root.MutationObserver) return;
    var ho = null;
    var hook = function () {
      sync();
      if (home && (!ho || ho.__el !== home)) {
        if (ho) ho.disconnect();
        ho = new root.MutationObserver(sync);
        ho.__el = home;
        ho.observe(home, { attributes: true, attributeFilter: ['hidden'] });
      }
    };
    hook();
    new root.MutationObserver(hook).observe(doc.body, { childList: true });
  }
  // Corner HUD readouts (decorative, aria-hidden), like the landing's: index / screen / view on top,
  // board, VCC, CLK, GPIO and status below. Read-only: it only reads what the page already shows.
  function hudFor(host) {
    var el = null;
    for (var i = 0; i < host.children.length; i++) if (host.children[i].classList && host.children[i].classList.contains('ag-wbhud')) el = host.children[i];
    if (!el) {
      el = doc.createElement('div');
      el.className = 'ag-wbhud';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<i class="c c1"></i><i class="c c2"></i><i class="c c3"></i><i class="c c4"></i><span class="rd"><span class="l1"></span><span class="l2"></span></span>';
      host.appendChild(el);
    }
    return el;
  }
  function setText(node, parts) {
    var key = JSON.stringify(parts);
    if (node.__k === key) return;
    node.__k = key;
    node.textContent = '';
    parts.forEach(function (p, i) {
      if (i) node.appendChild(doc.createTextNode(' \u00b7 '));
      var s = doc.createElement(p[1] ? 'b' : 'span');
      if (p[2]) s.className = p[2];
      if (p[3]) { var d = doc.createElement('i'); d.className = 'dot'; s.appendChild(d); }
      s.appendChild(doc.createTextNode(p[0]));
      node.appendChild(s);
    });
  }
  // The board a project really has, from its parts: the ESP32 if there is one, else a Pico, else none.
  // The explorer's #hudBoard is the board picked on the Boards screen, not the project's, so the workbench
  // must not read it.
  function projectBoard(proj) {
    var parts = proj && Array.isArray(proj.parts) ? proj.parts : [];
    var pico = null;
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (!p) continue;
      if (p.type === 'esp32') return { kind: 'esp32', label: 'ESP32-WROOM-32 DevKit' };
      if (p.type === 'pico' && !pico) pico = p;
    }
    if (pico) return { kind: 'pico', label: pico.props && pico.props.variant === 'picow' ? 'Raspberry Pi Pico W' : 'RP2040 Raspberry Pi Pico' };
    return null;
  }
  // The board the explorer last selected, for the Learn / Boards 3D scene only.
  function explorerBoard() {
    var sel = doc.getElementById('hudBoard');
    var label = sel && sel.selectedIndex >= 0 && sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : '';
    var v = (sel && sel.value) || label;
    return { kind: /pico/i.test(v) ? 'pico' : /esp32/i.test(v) ? 'esp32' : '', label: label };
  }
  function gpioText(kind) {
    try {
      var lab = root.app || (typeof app !== 'undefined' ? app : null);
      if (!lab || !lab.proj || !lab.sim || !lab.sim.state) return '';
      var parts = lab.proj.parts || [];
      for (var i = 0; i < parts.length; i++) if (parts[i].type === kind) {
        var st = lab.sim.state[parts[i].id], lv = st && st.pinLevel;
        if (!lv) return '';
        var hi = Object.keys(lv).filter(function (g) { return lv[g]; });
        if (!hi.length) return 'GPIO all low';
        return 'GPIO' + hi.slice(0, 2).join(' GPIO') + ' high' + (hi.length > 2 ? ' +' + (hi.length - 2) : '');
      }
    } catch (e) { /* decorative only */ }
    return '';
  }
  // Second line of the corner readout for one board: name, VCC, clock and, while running, the GPIO line.
  function hudLine2(b, st, running) {
    var l2 = [], kind = b && b.kind;
    if (b && b.label) l2.push([b.label, true]);
    l2.push(['VCC 3.3 V', false]);
    if (kind === 'esp32') l2.push(['CLK 240 MHz', false]);
    else if (kind === 'pico') l2.push(['CLK 133 MHz', false]);
    if (running && (kind === 'esp32' || kind === 'pico')) { var g = gpioText(kind); if (g) l2.push([g, true]); }
    if (st) l2.push([st, false, 'st', true]);
    return l2;
  }
  function wbhud() {
    var badge = doc.getElementById('hudBadge');
    var st = badge ? (badge.textContent || '').trim() : '';
    var running = !!(doc.body && doc.body.classList.contains('running'));
    var links = doc.querySelectorAll('#hudModes a'), idx = 0, name = '';
    for (var i = 0; i < links.length; i++) {
      var a = links[i];
      if (a.getAttribute('aria-current') === 'page' || a.getAttribute('aria-selected') === 'true' || a.classList.contains('on') || a.classList.contains('active')) {
        idx = i + 1; name = (a.textContent || '').trim();
      }
    }
    var view = doc.querySelector('#hudViewSwitch button[aria-pressed="true"]');
    var vtext = view ? (view.textContent || '').trim() : '';
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    // Workbench: the project's own board. Learn / Boards 3D: the board picked in the explorer.
    var lab = root.app || null;
    var wb2 = hudLine2(projectBoard(lab && lab.proj), st, running);
    var ex2 = hudLine2(explorerBoard(), st, running);
    var boardsEl = doc.getElementById('hudBoards');
    var learnOn = boardsEl && boardsEl.getClientRects().length && !boardsEl.hidden;
    var hosts = [];
    var wrap = doc.getElementById('stageWrap');
    if (wrap) hosts.push([wrap, vtext]);
    if (learnOn) hosts.push([boardsEl, '3D']);
    hosts.forEach(function (h) {
      var el = hudFor(h[0]);
      el.classList.toggle('is-running', running);
      var l1 = [];
      if (idx) l1.push([pad(idx) + ' / ' + pad(links.length), true]);
      if (name) l1.push([name.toUpperCase(), false]);
      if (h[1] && h[0] === wrap) l1.push([h[1], false]);
      setText(el.querySelector('.l1'), l1);
      setText(el.querySelector('.l2'), h[0] === wrap ? wb2 : ex2);
      if (h[0] === wrap) {
        var tabs = doc.querySelector('.tabs');
        if (tabs && tabs.getClientRects().length) {
          var wb = wrap.getBoundingClientRect(), tb = tabs.getBoundingClientRect();
          var over = tb.top < wb.bottom && tb.bottom > wb.top ? Math.round(wb.bottom - tb.top) : 0;
          el.style.bottom = (10 + Math.max(0, over)) + 'px';
        }
      }
    });
  }
  function startHud() {
    if (typeof root.setInterval !== 'function' || !doc.getElementById || !doc.getElementById('stageWrap')) return;
    var t = root.setInterval(function () { try { wbhud(); } catch (e) { /* decorative only */ } }, 700);
    if (t && typeof t.unref === 'function') t.unref();
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', function () { dark(); watch(); startHud(); });
  else { watch(); startHud(); }
  // Round 5: the floor dot grid for the Learn / Quiz / Boards 3D scene (its own file, loaded only with the skin).
  (function () {
    var me = doc.currentScript && doc.currentScript.src ? doc.currentScript.src : '';
    if (typeof doc.createElement !== 'function') return;
    var s = doc.createElement('script');
    s.src = me ? me.replace(/skin\.js/, 'floor.js') : 'js/afterglow/floor.js';
    s.async = false;
    var host = doc.head || doc.documentElement;
    if (!host || typeof host.appendChild !== 'function') return;
    host.appendChild(s);
  })();
  root.AfterglowSkin = { on: true, projectBoard: projectBoard, hudLine2: hudLine2, landing: function () { return landingUrl && landingUrl.href; } };
})(typeof window !== 'undefined' ? window : globalThis);
