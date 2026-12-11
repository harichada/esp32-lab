/* Feature switches in the browser. The server lists them in <meta name="features" content="key=1,key=0,...">
 * when an admin has changed one; with no tag every feature is at its default. A feature that is off puts
 * the class "nof-<key>" on <html>, which css/features.css uses to hide its controls, and scripts ask
 * Features.on(key) before offering it. The list and defaults mirror web/server/features.py (a test compares them). */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const KEYS = ['home', 'exbrowser', 'uitoggle', 'assemble', 'scope', 'net', 'bom', 'amazon', 'view3d', 'schematic', 'ex_beginner', 'ex_intermediate', 'ex_advanced', 'ex_bench', 'help', 'missions', 'lessons', 'quiz', 'compare', 'sponsor', 'supportcta', 'schedit', 'projbrowser'];
  const DEFAULT_OFF = ['assemble', 'home', 'exbrowser', 'sponsor', 'schedit', 'projbrowser'];
  const TAB_FEATURE = { scope: 'scope', logic: 'scope', net: 'net', dev: 'net', bom: 'bom' };
  const COMMAND_FEATURE = { 'Schematic view': 'schematic', '3D view': 'view3d', 'Open help': 'help' };
  const MODE_FEATURE = { learn: 'lessons', quiz: 'quiz', compare: 'compare' };
  const LEVEL_FEATURE = { Beginner: 'ex_beginner', Intermediate: 'ex_intermediate', Advanced: 'ex_advanced' };

  /** @param {string | null | undefined} content the meta tag's content @returns {Record<string, boolean>} */
  function parse(content) {
    /** @type {Record<string, boolean>} */ const out = {};
    for (const key of KEYS) out[key] = DEFAULT_OFF.indexOf(key) < 0;
    for (const pair of String(content || '').split(',')) {
      const at = pair.indexOf('=');
      if (at < 1) continue;
      const key = pair.slice(0, at).trim(), value = pair.slice(at + 1).trim();
      if (KEYS.indexOf(key) >= 0 && (value === '1' || value === '0')) out[key] = value === '1';
    }
    return out;
  }
  /** Battery and bench circuits that run without code. @param {string} key */
  const isBench = (key) => /^b_/.test(key) || key === 'ic_555blink';

  const doc = root.document;
  const meta = doc && doc.querySelector ? doc.querySelector('meta[name="features"]') : null;
  const state = parse(meta ? meta.getAttribute('content') : '');
  /** @type {Record<string, boolean>} */ const blocked = {};
  /** @type {Record<string, boolean>} */ const checked = {};
  if (doc && doc.documentElement && doc.documentElement.classList) {
    for (const key of KEYS) if (!state[key]) doc.documentElement.classList.add('nof-' + key);
  }

  const api = {
    KEYS: KEYS.slice(), DEFAULT_OFF: DEFAULT_OFF.slice(), parse: parse, isBench: isBench,
    /** @param {string} key */ on: (key) => state[key] !== false,
    all: () => Object.assign({}, state),
    /** @param {string} tab a dock tab's name */ tabOff: (tab) => !!TAB_FEATURE[tab] && !state[TAB_FEATURE[tab]],
    /** @param {string} mode a Glass HUD mode */ modeOff: (mode) => !!MODE_FEATURE[mode] && !state[MODE_FEATURE[mode]],
    /** True when an admin has switched some examples off. */
    examplesLimited: () => !(state.ex_beginner && state.ex_intermediate && state.ex_advanced && state.ex_bench),
    /** @param {string} label a command palette entry */ commandOff: (label) => !!COMMAND_FEATURE[label] && !state[COMMAND_FEATURE[label]],
    /** @param {string} key an example id */ exampleBlocked: (key) => !!blocked[key],
    /** Which switch, if any, hides this example. @param {string} key @param {string} level @param {Record<string, boolean>} [s] */
    exampleFeature(key, level, s) {
      const st = s || state;
      if (isBench(key) && !st.ex_bench) return 'ex_bench';
      const f = LEVEL_FEATURE[level];
      return f && !st[f] ? f : '';
    },
    /** Drop switched-off examples from the list every menu is built from. Safe to call again as more examples load.
     * @param {{ LIST: any[], EX: Record<string, Function> }} examples @param {(key: string, parts: any[]) => string} levelOf */
    pruneExamples(examples, levelOf) {
      if (!examples || !examples.LIST || (state.ex_beginner && state.ex_intermediate && state.ex_advanced && state.ex_bench)) return;
      for (let i = examples.LIST.length - 1; i >= 0; i--) {
        const key = String(examples.LIST[i][0]);
        if (blocked[key]) { examples.LIST.splice(i, 1); continue; }
        if (checked[key]) continue;
        checked[key] = true;
        let parts = [];
        try { const made = examples.EX[key] ? examples.EX[key]() : null; parts = (made && made.parts) || []; } catch (err) { parts = []; }
        if (api.exampleFeature(key, levelOf(key, parts))) { blocked[key] = true; examples.LIST.splice(i, 1); }
      }
    },
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Features = api;
})(typeof window !== 'undefined' ? window : globalThis);
