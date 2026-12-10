/* The Support call to action: a "Support" button in the top bar, a first entry in the menus, and a note shown
 * once after a first run. Open Source Box simulates microcontroller circuits (ESP32, Raspberry Pi Pico, more
 * boards coming) and is free; this is how visitors find the way to help keep it so.
 *
 * Shown unless the "supportcta" switch is off (SUPPORT_CTA=0 on the server, or an admin's choice). The address
 * can say ?supportcta=1 or ?supportcta=0 for that page load only. While it is off this file draws nothing.
 * The footer links belong to js/sponsor.js and its own switch. The button is Buy Me a Coffee's own yellow
 * "Buy me a coffee" picture and cup, kept in img/ on this site: no scripts or requests to other sites. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const HREF = 'https://buymeacoffee.com/opensourcebox';
  const NAME = 'Support Open Source Box';
  const BMC = 'Buy me a coffee';
  const BMC_NAME = BMC + ': support Open Source Box';   // the picture's own words come first, so a voice command finds it
  const ABOUT = NAME + ': a free simulator for microcontroller circuits (ESP32, Raspberry Pi Pico, more boards coming). Opens in a new tab.';
  const SEEN_KEY = 'esp32lab.supportNudge';
  const NUDGE_TEXT = 'Enjoying Open Source Box? Help keep it free';
  const MIN_RUN_MS = 2000;      // a run shorter than this did not show the visitor anything yet
  const WAIT_MS = 1500;         // a pause after the run ends, so the note does not land on the Stop click
  const STAY_MS = 20000;        // the note leaves by itself, unless the pointer or the keyboard is on it
  // Buy Me a Coffee's button and cup (img/). Decorative here: the link carries the name.
  const FULL = '<img class="sc-full" src="img/bmc-button.png?v=1" alt="" width="121" height="34" decoding="async">';
  const CUP = '<img class="sc-cup" src="img/bmc-cup.svg?v=1" alt="" width="14" height="20" decoding="async">';
  const LINK = ' href="' + HREF + '" target="_blank" rel="noopener noreferrer"';

  const ON = { '1': 1, 'true': 1, 'yes': 1, 'on': 1 };
  const OFF = { '0': 1, 'false': 1, 'no': 1, 'off': 1 };

  /** Is the call to action shown? The address wins, then the switch from the server; with neither it is on.
   * @param {any} [doc] @param {string} [search] the address's query; defaults to this page's */
  function enabled(doc, search) {
    let q = search;
    if (q == null) {
      try { q = (root.location && root.location.search) || ''; } catch (err) { q = ''; }
    }
    let param = '';
    try { param = String(new URLSearchParams(String(q || '')).get('supportcta') || '').trim().toLowerCase(); } catch (err) { param = ''; }
    if (ON[param]) return true;
    if (OFF[param]) return false;
    const d = doc || root.document;
    const meta = d && d.querySelector ? d.querySelector('meta[name="features"]') : null;
    const content = meta ? String(meta.getAttribute('content') || '') : '';
    return !content.split(',').some((pair) => pair.trim() === 'supportcta=0');
  }

  /** @param {string} where header, home, classic, menu, phone or toast @param {string} cls @param {string} inner @param {string} [id] */
  const anchor = (where, cls, inner, id) => '<a' + (id ? ' id="' + id + '"' : '') + ' class="' + cls + '" data-support-cta="' + where + '"' + LINK +
    ' aria-label="' + BMC_NAME + '" title="' + ABOUT + '">' + inner + '</a>';

  /** The button for the Glass HUD's top bar: the yellow "Buy me a coffee" button, or a yellow square with the cup where the bar is tight. */
  const headerHtml = () => anchor('header', 'hud-btn sc-btn sc-bmc', FULL + CUP, 'hudSupportCta');
  /** The button for the home page's bar. */
  const homeHtml = () => anchor('home', 'sc-btn sc-bmc sc-home', FULL + CUP, 'homeSupportCta');
  /** The cup for the classic header. It has no id: every id of the classic page must also exist in the Glass HUD. */
  const classicHtml = () => anchor('classic', 'sc-btn sc-bmc sc-classic', CUP);
  /** The first entry of a menu. @param {string} kind home (the home page's More menu) or phone (the More sheet) */
  function menuItemHtml(kind) {
    if (kind === 'phone') {
      return '<div class="m-grp sc-grp" data-support-cta-group="phone">' + anchor('phone', 'sc-menu sc-phone', CUP + '<span class="sc-t" aria-hidden="true">' + BMC + '</span>') + '</div>';
    }
    return anchor('menu', 'sc-menu sc-menu-home', '<span class="sc-t" aria-hidden="true">' + BMC + '</span>' + CUP);
  }
  /** The note shown once after a first run. */
  const toastHtml = () => '<span class="sc-toast-t">' + NUDGE_TEXT + ' <span aria-hidden="true">→</span></span>' +
    '<a class="sc-toast-a" data-support-cta="toast"' + LINK + ' aria-label="' + NAME + '" title="' + ABOUT + '">Support</a>' +
    '<button type="button" class="sc-toast-x" aria-label="Dismiss"><span aria-hidden="true">×</span></button>';

  /**
   * Decides when the note is shown. It is told each time a run starts or stops and shows the note once, after the
   * first run that began in this visit, lasted long enough and ended without an error — never while a run is going.
   * @param {{ seen: () => boolean, mark: () => boolean, now: () => number, later: (fn: () => void, ms: number) => any,
   *   cancel: (id: any) => void, endedWell: () => boolean, quiet: () => boolean, resumed: () => boolean,
   *   show: () => void, hide: () => void }} env
   */
  function nudge(env) {
    /** @type {number | null} */ let startedAt = null;
    /** @type {any} */ let timer = null;
    let done = false;
    try { done = !!env.seen(); } catch (err) { done = true; }   // storage that cannot be read: never ask
    function fire() {
      timer = null;
      if (done || !env.quiet()) return;
      done = true;
      let fresh = false;
      try { fresh = !env.seen() && env.mark(); } catch (err) { fresh = false; }   // written before it is drawn: at most once
      if (fresh) env.show();
    }
    return {
      /** @param {boolean} isRunning */
      running(isRunning) {
        if (isRunning) {
          if (timer != null) { env.cancel(timer); timer = null; }
          env.hide();
          startedAt = done || env.resumed() ? null : env.now();
          return;
        }
        if (done || startedAt == null) return;
        const lasted = env.now() - startedAt;
        startedAt = null;
        if (lasted < MIN_RUN_MS || !env.endedWell()) return;
        timer = env.later(fire, WAIT_MS);
      },
      isDone: () => done,
    };
  }

  // ---------------- on the page ----------------
  /** @param {any} doc */
  function watchRuns(doc) {
    const body = doc.body, win = doc.defaultView || root;
    if (!body || !win.MutationObserver) return;
    const store = () => root.clStorage && root.clStorage.local;
    /** @type {any} */ let toast = null;
    /** @type {any} */ let leave = null;
    /** @param {boolean} [refocus] put the keyboard back on Run when it was on the note (Dismiss and Escape) */
    function hide(refocus) {
      if (leave != null) { win.clearTimeout(leave); leave = null; }
      if (!toast) return;
      const had = toast.contains(doc.activeElement);
      toast.remove(); toast = null;
      if (!refocus || !had) return;
      const run = Array.from(doc.querySelectorAll('#hudRun, #bRun, #mIgnite')).find((/** @type {any} */ el) => el.getClientRects().length > 0);
      if (run) /** @type {any} */ (run).focus();
    }
    function stay() { if (leave != null) win.clearTimeout(leave); leave = win.setTimeout(() => { if (toast && (toast.matches(':hover') || toast.contains(doc.activeElement))) stay(); else hide(); }, STAY_MS); }
    function show() {
      hide();
      toast = doc.createElement('div');
      toast.className = 'toast sc-toast';
      toast.setAttribute('role', 'status');
      toast.setAttribute('data-support-cta-toast', '1');
      toast.innerHTML = toastHtml();
      toast.addEventListener('click', (/** @type {any} */ e) => {
        if (!e.target.closest) return;
        if (e.target.closest('.sc-toast-x')) hide(true);
        else if (e.target.closest('.sc-toast-a')) win.setTimeout(() => hide(), 0);   // after the link has opened its tab
      });
      toast.addEventListener('keydown', (/** @type {any} */ e) => { if (e.key === 'Escape') { e.stopPropagation(); hide(true); } });
      body.appendChild(toast);
      stay();
    }
    const watcher = nudge({
      seen: () => { const s = store(); if (!s) throw new Error('no storage'); return !!s.getItem(SEEN_KEY); },
      mark: () => { const s = store(); if (!s) return false; s.setItem(SEEN_KEY, '1'); return s.getItem(SEEN_KEY) === '1'; },
      now: () => Date.now(),
      later: (fn, ms) => win.setTimeout(fn, ms),
      cancel: (id) => win.clearTimeout(id),
      endedWell: () => { const dot = doc.getElementById('stDot'); return !(dot && dot.classList.contains('err')); },
      quiet: () => !body.classList.contains('running') && !body.classList.contains('busy') && doc.visibilityState !== 'hidden',
      resumed: () => !!(root.app && root.app.run && root.app.run.resumedFromStorage),
      show: show, hide: () => hide(),
    });
    let was = body.classList.contains('running');
    new win.MutationObserver(() => {
      const is = body.classList.contains('running');
      if (is === was) return;
      was = is;
      watcher.running(is);
    }).observe(body, { attributes: true, attributeFilter: ['class'] });
  }

  /** Put the cup in the classic header, before the connection light and so before sign-in. @param {any} doc */
  function mountClassic(doc) {
    if (doc.documentElement.getAttribute('data-ui') || doc.querySelector('[data-support-cta="classic"]')) return;
    const dot = doc.getElementById('connDot');
    if (dot && dot.insertAdjacentHTML) dot.insertAdjacentHTML('beforebegin', classicHtml());
  }

  /** @param {any} [doc] @param {string} [search] @returns {boolean} whether the call to action is shown */
  function mount(doc, search) {
    const d = doc || root.document;
    if (!d || !enabled(d, search)) return false;
    mountClassic(d);
    watchRuns(d);
    return true;
  }

  const api = {
    HREF: HREF, NAME: NAME, BMC_NAME: BMC_NAME, SEEN_KEY: SEEN_KEY, NUDGE_TEXT: NUDGE_TEXT, MIN_RUN_MS: MIN_RUN_MS, WAIT_MS: WAIT_MS,
    enabled: enabled, headerHtml: headerHtml, homeHtml: homeHtml, classicHtml: classicHtml, menuItemHtml: menuItemHtml, toastHtml: toastHtml, nudge: nudge, mount: mount,
    /** Each of these is '' while the switch is off. */
    header: () => (enabled() ? headerHtml() : ''),
    home: () => (enabled() ? homeHtml() : ''),
    /** @param {string} kind */
    menuItem: (kind) => (enabled() ? menuItemHtml(kind) : ''),
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SupportCta = api;
  const page = root.document;
  if (page && page.addEventListener) {
    if (page.readyState === 'loading') page.addEventListener('DOMContentLoaded', () => mount(page));
    else mount(page);
  }
})(typeof window !== 'undefined' ? window : globalThis);
