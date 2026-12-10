/* Afterglow skin loader. The server adds this file, its stylesheet and <meta name="skin" content="afterglow">
 * only when SIM_THEME=afterglow; with the flag off none of it is on the page. ?skin=off turns it off for one visit.
 * It sets data-skin="afterglow" on <html>, keeps the room dark, and while the home page is open shows the
 * Afterglow landing (afterglow/index.html: the design's page, its three.js scene, HUD and poster fallbacks)
 * over it. The landing's links call AfterglowSkin.go() to open the editor, Examples, Boards, sign-in or an
 * example. It does not touch the editor, the simulator, sign-in or saved projects. */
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

  var home = null, frame = null, held = false, holdTimer = 0;
  function homeOpen() { return !!(home && !home.hidden && home.isConnected); }
  function anyDialog() {
    var els = doc.querySelectorAll('dialog[open],[role="dialog"]:not([hidden]),[aria-modal="true"]:not([hidden])');
    for (var i = 0; i < els.length; i++) { if (els[i] !== frame && els[i].getClientRects().length) return true; }
    return false;
  }
  function makeFrame() {
    if (frame || !landingUrl) return;
    /* ?gl / ?static pass through for testing; the landing picks the poster or the scene itself. */
    if (q) ['gl', 'static', 'capture'].forEach(function (k) { if (q.has(k)) landingUrl.searchParams.set(k, q.get(k) || ''); });
    frame = doc.createElement('iframe');
    frame.className = 'ag-landing';
    frame.title = 'Open Source Box: build real circuits in your browser';
    frame.src = landingUrl.href;
    frame.hidden = true;
    doc.body.appendChild(frame);
  }
  function sync() {
    var h = doc.getElementById('home');
    if (h !== home) home = h;
    var show = homeOpen() && !held;
    if (show) makeFrame();
    if (!frame) return;
    if (show && home) {
      var z = parseInt(root.getComputedStyle(home).zIndex, 10);
      frame.style.zIndex = String((isNaN(z) ? 50 : z) + 1);
    }
    if (frame.hidden === !show) return;
    frame.hidden = !show;
    html.classList.toggle('ag-landing-open', show);
    if (show) { try { frame.contentWindow.focus(); } catch (e) { /* focus stays */ } }
  }
  function click(sel) { var el = doc.querySelector(sel); if (el) { el.click(); return true; } return false; }
  function leave() { if (!click('#home [data-home="editor"]') && root.HomeView) root.HomeView.hide(); }
  /* Hide the landing while a window the landing opened (Examples, sign-in) is up; bring it back if that
     window closes and the home page is still open. */
  function hold() {
    held = true; sync();
    if (holdTimer) clearInterval(holdTimer);
    var t = 0;
    holdTimer = setInterval(function () {
      t += 1;
      if (!homeOpen()) { clearInterval(holdTimer); holdTimer = 0; held = false; sync(); return; }
      if (t > 3 && !anyDialog()) { clearInterval(holdTimer); holdTimer = 0; held = false; sync(); }
    }, 400);
  }
  function signIn() {
    var b = Array.prototype.find.call(doc.querySelectorAll('button,a'), function (x) { return /^\s*Sign in\s*$/i.test(x.textContent) && x.offsetParent; });
    if (b) b.click();
  }
  function go(what, ex) {
    if (what === 'example' && /^[a-z0-9_-]+$/i.test(ex || '')) {
      var u = new URL(root.location.href); u.search = ''; u.searchParams.set('ex', ex); u.hash = 'workbench';
      root.location.assign(u.href); return;
    }
    if (what === 'examples') { hold(); if (!click('#home [data-home="examples"]')) leave(); return; }
    if (what === 'boards') { if (!click('#home [data-home="mode"][data-mode="boards"]')) { leave(); root.location.hash = 'boards'; } return; }
    if (what === 'signin') { leave(); setTimeout(signIn, 350); return; }
    leave();
  }
  function watch() {
    sync();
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
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', function () { dark(); watch(); });
  else watch();
  root.AfterglowSkin = { on: true, go: go, landing: function () { return frame; } };
})(typeof window !== 'undefined' ? window : globalThis);
