/* Afterglow skin loader. The server adds this file, its stylesheet and <meta name="skin" content="afterglow">
 * only when SIM_THEME=afterglow; with the flag off none of it is on the page. ?skin=off turns it off for one visit.
 * It sets data-skin="afterglow" on <html>, keeps the room dark, and on the home page puts the Afterglow
 * three.js scene behind the content. No WebGL, a software renderer, low-power hints or reduced motion get the
 * still poster instead. It does not touch the editor, the simulator, sign-in or saved projects. */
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
  var sceneUrl = src ? new URL('../../vendor/afterglow/scene.min.js', src).href : '';
  function dark() { if (html.getAttribute('data-theme') !== 'dark') html.setAttribute('data-theme', 'dark'); }
  dark();
  var tc = doc.querySelector('meta[name="theme-color"]');
  if (tc) tc.setAttribute('content', '#06080d');

  var mm = function (s) { try { return root.matchMedia(s).matches; } catch (e) { return false; } };
  var reduced = mm('(prefers-reduced-motion: reduce)');
  var mobile = mm('(max-width: 760px), (pointer: coarse)');
  function hasGL() {
    try {
      var c = doc.createElement('canvas');
      var gl = root.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'));
      if (!gl) return false;
      var ext = gl.getExtension('WEBGL_debug_renderer_info');
      var rn = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
      var lc = gl.getExtension('WEBGL_lose_context'); if (lc) lc.loseContext();
      return !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(rn);
    } catch (e) { return false; }
  }
  function lowPower() {
    var n = root.navigator || {}, c = n.connection || {};
    return !!c.saveData || (n.deviceMemory && n.deviceMemory <= 2) || (n.hardwareConcurrency && n.hardwareConcurrency <= 2);
  }
  /* ?gl forces the scene (for testing on a software renderer); ?static forces the poster. */
  function wantGL() {
    if (!sceneUrl || (q && q.has('static'))) return false;
    if (q && q.has('gl')) return true;
    return !reduced && !lowPower() && hasGL();
  }

  var home = null, stage = null, api = null, booted = false, useGL = null;
  var t0 = (root.performance && root.performance.now) ? root.performance.now() : Date.now();
  function now() { return (((root.performance && root.performance.now) ? root.performance.now() : Date.now()) - t0) / 1000; }
  function ledOn(t) { return Math.floor(t) % 2 === 0; }
  function homeOpen() { return !!(home && !home.hidden && home.isConnected); }
  function stageAt() {
    if (!home) return 0;
    var max = Math.max(1, home.scrollHeight - home.clientHeight);
    return Math.max(0, Math.min(1, home.scrollTop / max)) * 4.6;
  }
  function hudHtml() {
    return '<div class="ag-hud" aria-hidden="true"><i class="ag-c ag-c1"></i><i class="ag-c ag-c2"></i><i class="ag-c ag-c3"></i><i class="ag-c ag-c4"></i>' +
      '<div class="ag-hud-r"><span>GPIO2 <b class="ag-lv">HIGH</b></span><span>VCC <b>3.3 V</b></span><span class="ag-x">CLK <b>240 MHz</b></span></div></div>';
  }
  function build() {
    if (stage && stage.parentNode === home) return;
    /* The home page can be removed and drawn again: move the same stage (and its WebGL canvas) into it. */
    if (stage) { home.insertBefore(stage, home.firstChild); return; }
    stage = doc.createElement('div');
    stage.className = 'ag-stage';
    stage.setAttribute('aria-hidden', 'true');
    stage.innerHTML = '<div class="ag-poster"></div><canvas class="ag-gl"></canvas><div class="ag-vig"></div><div class="ag-grain"></div>' + hudHtml();
    home.insertBefore(stage, home.firstChild);
    if (useGL === null) useGL = wantGL();
    html.classList.add(useGL ? 'ag-gl-on' : 'ag-static');
  }
  var lv = null, lastOn = null;
  function hudTick() {
    if (!stage) return;
    lv = lv || stage.querySelector('.ag-lv');
    var on = ledOn(now());
    if (on !== lastOn && lv) { lv.textContent = on ? 'HIGH' : 'LOW'; stage.classList.toggle('ag-on', on); lastOn = on; }
  }
  var hudTimer = 0;
  function boot() {
    if (booted || !useGL) return;
    booted = true;
    import(sceneUrl).then(function (m) {
      var cv = stage.querySelector('.ag-gl');
      api = m.start({
        canvas: cv, mobile: mobile, capture: false, getStage: stageAt,
        ledOn: function () { return ledOn(now()); },
        isVisible: homeOpen, onFrame: null, panels: null,
        onSlow: function () { html.classList.remove('ag-ready', 'ag-gl-on'); html.classList.add('ag-static'); setTimeout(function () { if (api) { api.pause(); cv.style.display = 'none'; } }, 1500); }
      });
      root.requestAnimationFrame(function () { html.classList.add('ag-ready'); });
      if (!homeOpen() && api) api.pause();
    }).catch(function () { html.classList.remove('ag-gl-on'); html.classList.add('ag-static'); });
  }
  function sync() {
    var h = doc.getElementById('home');
    if (h !== home) home = h;
    if (!home) {
      if (api) api.pause();
      if (hudTimer) { clearInterval(hudTimer); hudTimer = 0; }
      return;
    }
    build();
    if (homeOpen()) {
      if (useGL) { if (!booted) (root.requestIdleCallback || function (f) { return setTimeout(f, 300); })(boot, { timeout: 1200 }); else if (api) api.play(); }
      if (!hudTimer && !reduced) hudTimer = setInterval(hudTick, 250);
      hudTick();
    } else {
      if (api) api.pause();
      if (hudTimer) { clearInterval(hudTimer); hudTimer = 0; }
    }
  }
  function watch() {
    sync();
    if (!root.MutationObserver) return;
    var mo = new root.MutationObserver(function () { sync(); });
    mo.observe(doc.body, { childList: true });
    var ho = null;
    var hook = function () {
      if (home && (!ho || ho.__el !== home)) {
        if (ho) ho.disconnect();
        ho = new root.MutationObserver(function () { sync(); });
        ho.__el = home;
        ho.observe(home, { attributes: true, attributeFilter: ['hidden'] });
      }
    };
    hook();
    new root.MutationObserver(hook).observe(doc.body, { childList: true });
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', function () { dark(); watch(); });
  else watch();
  root.AfterglowSkin = { on: true, wantGL: function () { return useGL; } };
})(typeof window !== 'undefined' ? window : globalThis);
