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
    if (q) ['gl', 'static', 'capture'].forEach(function (k) { if (q.has(k)) landingUrl.searchParams.set(k, q.get(k) || ''); });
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
  // Round 3: small corner HUD on the workbench canvas (decorative, aria-hidden).
  function wbhud() {
    var wrap = doc.getElementById('stageWrap');
    if (!wrap) return;
    var el = wrap.querySelector('.ag-wbhud');
    if (!el) {
      el = doc.createElement('div');
      el.className = 'ag-wbhud';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<i class="c c1"></i><i class="c c2"></i><i class="c c3"></i><i class="c c4"></i><span class="rd"></span>';
      wrap.appendChild(el);
    }
    var tabs = doc.querySelector('.tabs');
    if (tabs && tabs.getClientRects().length) {
      var wb = wrap.getBoundingClientRect(), tb = tabs.getBoundingClientRect();
      var over = tb.top < wb.bottom && tb.bottom > wb.top ? Math.round(wb.bottom - tb.top) : 0;
      el.style.bottom = (10 + Math.max(0, over)) + 'px';
    }
    var sel = doc.getElementById('hudBoard');
    var board = sel && sel.selectedIndex >= 0 && sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : '';
    var b = (sel && sel.value || board).toLowerCase();
    var clk = /esp32/.test(b) ? '240 MHz' : '';
    var badge = doc.getElementById('hudBadge');
    var st = badge ? (badge.textContent || '').trim() : '';
    var parts = [];
    if (board) parts.push('Board <b></b>');
    if (clk) parts.push('CLK <b>' + clk + '</b>');
    if (st) parts.push('<span class="st"></span>');
    var rd = el.querySelector('.rd');
    var html = parts.join(' &middot; ');
    if (rd.__h !== html + board + st) {
      rd.innerHTML = html;
      var bb = rd.querySelector('b'); if (bb && board) bb.textContent = board;
      var ss = rd.querySelector('.st'); if (ss) ss.textContent = st;
      rd.__h = html + board + st;
    }
  }
  function startHud() {
    if (typeof root.setInterval !== 'function' || !doc.getElementById || !doc.getElementById('stageWrap')) return;
    var t = root.setInterval(function () { try { wbhud(); } catch (e) { /* decorative only */ } }, 1000);
    if (t && typeof t.unref === 'function') t.unref();
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', function () { dark(); watch(); startHud(); });
  else { watch(); startHud(); }
  root.AfterglowSkin = { on: true, landing: function () { return landingUrl && landingUrl.href; } };
})(typeof window !== 'undefined' ? window : globalThis);
