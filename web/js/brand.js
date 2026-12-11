/* Open Source Box brand: "Open Corner". The server adds <meta name="brand" content="opencorner"> (lab page), this file and
 * css/brand.css only when SIM_BRAND=opencorner; with the flag off none of it is on the page. ?brand=0 (or off) turns it off for
 * one visit: the stylesheet and icons are removed and the old logo stays. On the Afterglow landing the server already wrote the
 * header; this file only runs its phone menu and marks the section in view. */
(function (root) {
  'use strict';
  var doc = root.document, html = doc && doc.documentElement;
  if (!html) return;
  var q = null;
  try { q = new URLSearchParams(root.location.search); } catch (e) { q = null; }
  var asked = q ? String(q.get('brand') || '').toLowerCase() : '';
  var landing = html.classList.contains('obx-landing');
  var meta = doc.querySelector('meta[name="brand"]');
  var want = landing ? 'opencorner' : (meta ? String(meta.getAttribute('content') || '').trim().toLowerCase() : '');
  var on = want === 'opencorner' && asked !== '0' && asked !== 'off';
  root.OSBBrand = { on: on, logo: function () { return ''; } };
  if (!on) {
    var gone = doc.querySelectorAll('link[data-brand-css],link[data-brand-icon]');
    for (var i = 0; i < gone.length; i++) gone[i].parentNode.removeChild(gone[i]);
    return;
  }
  html.setAttribute('data-brand', 'opencorner');
  var MARK = '<svg class="obx-mark" viewBox="8 8 112 112" aria-hidden="true" focusable="false">' +
    '<path d="M50 34H44A22 22 0 0 0 22 56V84A22 22 0 0 0 44 106H72A22 22 0 0 0 94 84V76" fill="none" stroke-width="16" style="stroke:var(--obx-a,#2EE6A6)"/>' +
    '<path d="M68 24H82A22 22 0 0 1 104 46V58" fill="none" stroke-width="16" style="stroke:var(--obx-b,#FFB24A)"/></svg>';
  // Small sizes: the mark and a plain "o" wordmark in live text (the custom "o" is only in the large footer lockup image).
  root.OSBBrand.logo = function () { return MARK + '<span class="obx-wm">open source box</span>'; };

  function swapClassicBar() {
    var b = doc.querySelector('#top .brand');
    if (!b || b.getAttribute('data-obx')) return;
    b.setAttribute('data-obx', '1');
    var logo = b.querySelector('.logo'), t = b.querySelector('.brand-t');
    if (logo) logo.innerHTML = MARK;
    if (t) { t.innerHTML = '<span class="obx-wm">open source box</span>'; }
    if (logo) logo.style.cssText = 'background:none;box-shadow:none;border-radius:0;width:auto;height:auto';
  }
  function initMenu() {
    var btn = doc.querySelector('.obx-menu-btn'), menu = doc.getElementById('obx-menu');
    if (!btn || !menu) return;
    function setOpen(o) {
      menu.hidden = !o;
      btn.setAttribute('aria-expanded', o ? 'true' : 'false');
      btn.setAttribute('aria-label', o ? 'Close menu' : 'Open menu');
      html.classList.toggle('obx-locked', o);
    }
    btn.addEventListener('click', function () { setOpen(menu.hidden); });
    menu.addEventListener('click', function (e) { var a = e.target && e.target.closest ? e.target.closest('a') : null; if (a) setOpen(false); });
    doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !menu.hidden) { setOpen(false); btn.focus(); } });
    root.addEventListener('resize', function () { if (!menu.hidden && root.innerWidth > 980) setOpen(false); });
    // The section in view gets aria-current on its numbered link (desktop bar and phone menu).
    var ids = ['views', 'run', 'examples', 'boards', 'faq'];
    var links = doc.querySelectorAll('.obx-nav a[href^="#"],.obx-menu a[href^="#"]');
    var cur = '';
    function sync() {
      var y = root.innerHeight * 0.4, found = '';
      for (var i = 0; i < ids.length; i++) {
        var s = doc.getElementById(ids[i]);
        if (s && s.getBoundingClientRect().top <= y) found = ids[i];
      }
      if (found === cur) return;
      cur = found;
      for (var k = 0; k < links.length; k++) {
        if (links[k].getAttribute('href') === '#' + cur) links[k].setAttribute('aria-current', 'true');
        else links[k].removeAttribute('aria-current');
      }
    }
    root.addEventListener('scroll', sync, { passive: true });
    sync();
  }
  function ready() {
    if (landing) initMenu(); else swapClassicBar();
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', ready); else ready();
})(window);
