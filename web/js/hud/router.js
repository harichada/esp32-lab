/* Glass HUD routes: #boards, #workbench, #learn, #quiz, #compare. The hash is the state,
 * so Back and Forward move between modes. Loaded only when data-ui="6". */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const MODES = ['boards', 'workbench', 'learn', 'quiz', 'compare'].filter((m) => !(root.Features && root.Features.modeOff(m)));
  /** Query keys that mean "open my circuit", so the visit starts in the workbench. */
  const WORK_KEYS = ['ex', 'p', 'missions'];

  /** @param {string} hash @returns {string} a known mode, or '' */
  function parse(hash) {
    const m = String(hash || '').replace(/^#/, '').trim().toLowerCase();
    return MODES.indexOf(m) >= 0 ? m : '';
  }

  /** @param {string} hash @param {string} search */
  function initialMode(hash, search) {
    const fromHash = parse(hash);
    if (fromHash) return fromHash;
    let q;
    try { q = new URLSearchParams(String(search || '')); } catch (e) { return 'boards'; }
    for (const key of WORK_KEYS) if (q.get(key)) return 'workbench';
    // With the home page on, it is the first screen; the editor waits underneath it.
    if (root.Features && root.Features.on('home')) return 'workbench';
    return 'boards';
  }

  /** @param {(mode: string, prev: string) => void} onChange */
  function start(onChange) {
    let mode = '';
    function apply(/** @type {string} */ next) {
      if (next === mode) return;
      const prev = mode;
      mode = next;
      try { onChange(mode, prev); }
      catch (e) { if (root.LabDiag) root.LabDiag.log('router', 'Switching to ' + mode + ' failed.', String(e), 'error'); }
    }
    function onHash() {
      const raw = String(root.location.hash || '').replace(/^#/, '');
      const next = parse(raw);
      if (next) apply(next);
      // Back to the address with no hash is the visit's first screen again.
      else if (!raw) apply(initialMode('', root.location.search));
      // Any other hash (the page's own #main skip link, for one) is not a route and changes nothing.
    }
    root.addEventListener('hashchange', onHash);
    apply(initialMode(root.location.hash, root.location.search));
    return {
      mode: () => mode,
      /** @param {string} next */
      go(next) {
        if (MODES.indexOf(next) < 0) return;
        apply(next);   // now, so the caller can act on the new mode; the hashchange that follows is then a no-op
        if (parse(root.location.hash) !== next) root.location.hash = '#' + next;
      },
      stop() { root.removeEventListener('hashchange', onHash); },
    };
  }

  const api = { MODES: MODES, parse: parse, initialMode: initialMode, start: start };
  root.HudRouter = api;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
