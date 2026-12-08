/* Home page decisions, kept free of the DOM so they can be tested on their own:
 * when the home is the landing view, what the featured studio offers, and what the lists show. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  /** Query keys that mean "open this circuit", so the visit goes straight to the editor.
   * ?p= is not one of them: the editor writes it into the address for the visitor's own project,
   * so nearly every returning visitor has it, and the home offers that project as "Continue building". */
  const WORK_KEYS = ['ex', 'missions'];
  const LOOKS = ['', '6'];                       // classic and the Glass HUD; the preview looks keep their own start
  const NOT_PARTS = ['breadboard', 'label', 'ground', 'vcc33', 'vcc5'];
  const INSPIRATION = ['blink', 'weather', 'simon'];
  const RECENT = 3;
  const COPY = {
    esp32: {
      title: 'It starts with a little light.', runtime: 'ESP32 DevKit · Arduino C++', starter: 'blink', action: 'Start with Blink',
      text: 'An LED, a resistor, and a few connections. Open the starter circuit, change the code, and make it your own.',
    },
    pico: {
      title: 'A small circuit. A bright beginning.', runtime: 'Raspberry Pi Pico · JavaScript', starter: 'pico-blink', action: 'Start with Pico Blink',
      text: 'An LED, a resistor, and a few connections. Open the starter circuit, change the code, and make it your own.',
    },
  };
  const CONTINUE_TEXT = 'Your circuit, just as you left it. Keep building, or try a fresh idea.';

  /** Is the home the first thing this page load shows?
   * `fresh` is true for the first page load of a browser tab. The editor leaves "#workbench" in the address,
   * so a bookmark or a reopened tab usually carries it: a fresh visit still lands on the home, while a reload
   * in the middle of work stays in the editor. Links to another mode (#learn, #boards, ...) are always honoured.
   * @param {{ on: boolean, ui: string, search: string, hash: string, fresh?: boolean }} o */
  function isLanding(o) {
    if (!o || !o.on || LOOKS.indexOf(String(o.ui || '')) < 0) return false;
    const hash = String(o.hash || '').replace(/^#/, '');
    if (hash === 'home') return true;
    if (hash && !(hash === 'workbench' && o.fresh)) return false;
    let q;
    try { q = new URLSearchParams(String(o.search || '')); } catch (e) { return true; }
    for (const key of WORK_KEYS) if (q.get(key)) return false;
    return true;
  }

  /** What the featured studio offers.
   * @param {{ picked?: string, picoOn?: boolean, current?: { id: string, name: string, kind: string } | null, blocked?: (key: string) => boolean }} o */
  function featured(o) {
    const opts = o || {};
    const cur = opts.current && opts.current.id ? opts.current : null;
    if (cur && !opts.picked) {
      const kind = cur.kind === 'pico' ? 'pico' : 'esp32';
      return { mode: 'continue', board: kind, title: String(cur.name || 'Your project'), runtime: COPY[kind].runtime, text: CONTINUE_TEXT, action: 'Continue building', starter: '', project: cur.id };
    }
    const board = opts.picked === 'pico' && opts.picoOn ? 'pico' : 'esp32';
    const copy = COPY[board];
    const off = !!(opts.blocked && opts.blocked(copy.starter));
    return { mode: off ? 'blank' : 'starter', board: board, title: copy.title, runtime: copy.runtime, text: copy.text, action: off ? '' : copy.action, starter: off ? '' : copy.starter, project: '' };
  }

  /** Parts and wires as a person would count them: the breadboard, labels and supply symbols are not parts.
   * @param {{ parts?: any[], wires?: any[] } | null | undefined} proj */
  function counts(proj) {
    const parts = proj && Array.isArray(proj.parts) ? proj.parts : [];
    const wires = proj && Array.isArray(proj.wires) ? proj.wires : [];
    return { parts: parts.filter((p) => p && p.type && NOT_PARTS.indexOf(p.type) < 0).length, wires: wires.length };
  }
  /** @param {number} n @param {string} word */
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  /** @param {{ parts: number, wires: number }} c */
  const countLine = (c) => plural(c.parts, 'part') + ' · ' + plural(c.wires, 'wire');

  /** The newest projects saved on this device. @param {any[] | null | undefined} list */
  function recent(list) {
    return (Array.isArray(list) ? list : [])
      .filter((p) => p && typeof p.id === 'string' && p.id)
      .map((p) => ({ id: p.id, name: String(p.name || 'Untitled project'), updated: Number(p.updated) || 0 }))
      .sort((a, b) => b.updated - a.updated)
      .slice(0, RECENT);
  }
  /** "3 Mar 2026" style date, or '' when the time is unknown. @param {number} ms @param {string} [locale] */
  function shortDate(ms, locale) {
    if (!(ms > 0)) return '';
    try { return new Date(ms).toLocaleDateString(locale || undefined, { day: 'numeric', month: 'short', year: 'numeric' }); }
    catch (e) { return ''; }
  }
  /** @param {number} ms @param {string} [locale] */
  function savedLine(ms, locale) {
    const d = shortDate(ms, locale);
    return 'Saved on this device' + (d ? ' · ' + d : '');
  }

  /** The three inspiration examples that exist and are not switched off.
   * @param {any[] | null | undefined} list rows of [key, name, ...] @param {(key: string) => boolean} [blocked] */
  function inspiration(list, blocked) {
    const rows = Array.isArray(list) ? list : [];
    return INSPIRATION.map((key) => rows.find((r) => r && r[0] === key))
      .filter((r) => r && !(blocked && blocked(r[0])))
      .map((r) => ({ key: String(r[0]), name: String(r[1] || r[0]) }));
  }

  /** A blank Pico project turned into a Pico W one. Returns a new object; the input is not changed.
   * @param {{ parts?: any[] } & Record<string, any>} blank */
  function asPicoW(blank) {
    const parts = (blank && Array.isArray(blank.parts) ? blank.parts : []).map((p) =>
      p && p.type === 'pico' ? Object.assign({}, p, { props: Object.assign({}, p.props, { variant: 'picow' }) }) : p);
    return Object.assign({}, blank, { name: 'New Pico W project', parts: parts });
  }

  const api = { WORK_KEYS, INSPIRATION, COPY, isLanding, featured, counts, countLine, plural, recent, shortDate, savedLine, inspiration, asPicoW };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.HomeState = api;
})(typeof window !== 'undefined' ? window : globalThis);
