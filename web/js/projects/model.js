/* The Projects screen's logic: which tiles show, in what order, which are selected, and the words that
 * describe them. No page code and no storage here, so every rule can be tested on its own. Nothing in
 * this file changes what it is given: each function returns a new list. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const NAME_MAX = 80;
  /** Names Windows keeps for devices, with or without an extension: a file called this cannot be unpacked there. */
  const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
  const BOARD_LABELS = /** @type {Record<string, string>} */ ({ esp32: 'ESP32', pico: 'Raspberry Pi Pico' });

  /** @typedef {{ id: string, name: string, updated: number, [key: string]: any }} Row */

  /** A row the screen can show, or null for a damaged one. @param {any} e @returns {Row | null} */
  function clean(e) {
    if (!e || typeof e.id !== 'string' || !e.id) return null;
    const name = typeof e.name === 'string' && e.name.trim() ? e.name : 'Untitled';
    const updated = typeof e.updated === 'number' && isFinite(e.updated) ? e.updated : 0;
    // Spread defines each field on the new row; assignment would let a stored "__proto__" key swap its prototype.
    return { ...e, name: name, updated: updated };
  }

  /** The rows to show: filtered by the search text, newest first or by name.
   * @param {any[] | null | undefined} entries
   * @param {{ query?: string, sort?: string } | null | undefined} opts
   * @returns {Row[]} */
  function view(entries, opts) {
    const o = opts || {};
    const needle = String(o.query || '').trim().toLowerCase();
    const rows = /** @type {Row[]} */ ((Array.isArray(entries) ? entries : []).map(clean).filter(Boolean));
    const shown = needle ? rows.filter((r) => r.name.toLowerCase().indexOf(needle) !== -1) : rows;
    const newest = (/** @type {Row} */ a, /** @type {Row} */ b) => b.updated - a.updated;
    if (o.sort === 'name') {
      return shown.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || newest(a, b));
    }
    return shown.sort(newest);
  }

  /** Which board a project is built on: 'esp32', 'pico', or '' when it has none. @param {any} proj */
  function boardOf(proj) {
    if (!proj || typeof proj !== 'object') return '';
    const parts = Array.isArray(proj.parts) ? proj.parts : [];
    if (parts.some((/** @type {any} */ p) => p && p.type === 'pico') || proj.board === 'pico') return 'pico';
    if (parts.some((/** @type {any} */ p) => p && p.type === 'esp32') || proj.board === 'esp32') return 'esp32';
    return '';
  }

  /** @param {string} board */
  function boardLabel(board) { return BOARD_LABELS[board] || ''; }

  /** Tick or untick one project. @param {string[]} sel @param {string} id */
  function toggle(sel, id) {
    return sel.indexOf(id) === -1 ? sel.concat([id]) : sel.filter((x) => x !== id);
  }

  /** Shift-click: add everything shown between the last ticked tile and this one.
   * @param {string[]} sel @param {string[]} order the ids on screen, in order
   * @param {string | null} anchor @param {string} id */
  function range(sel, order, anchor, id) {
    const to = order.indexOf(id);
    if (to === -1) return sel.slice();
    const from = anchor == null ? -1 : order.indexOf(anchor);
    const span = from === -1 ? [id] : order.slice(Math.min(from, to), Math.max(from, to) + 1);
    return sel.concat(span.filter((x) => sel.indexOf(x) === -1));
  }

  /** Keep only the ticked projects that are still on screen. @param {string[]} sel @param {string[]} order */
  function prune(sel, order) { return sel.filter((id) => order.indexOf(id) !== -1); }

  /** @param {string[]} order */
  function all(order) { return order.slice(); }

  /** @param {number} n */
  function countLabel(n) {
    if (!n) return 'No projects selected';
    return n + (n === 1 ? ' project selected' : ' projects selected');
  }

  /** @param {number} days */
  function daysLabel(days) {
    if (!(days > 0)) return 'Removed today';
    return 'Removed in ' + days + (days === 1 ? ' day' : ' days');
  }

  /** One file name per project for a download: letters, digits, dot, dash and underscore only, never
   * starting with a dot or a dash, never a Windows device name, and no two alike even on a system that ignores case.
   * @param {any[]} names @returns {string[]} */
  function fileNames(names) {
    const used = new Set();
    return (Array.isArray(names) ? names : []).map((raw) => {
      const cut = String(raw == null ? '' : raw).slice(0, 4 * NAME_MAX).replace(/[^\w.-]+/g, '_').replace(/^[._-]+/, '').slice(0, NAME_MAX) || 'project';
      const base = RESERVED.test(cut) ? cut + '_' : cut;
      let name = base, n = 2;
      while (used.has(name.toLowerCase())) name = base + '-' + n++;
      used.add(name.toLowerCase());
      return name + '.json';
    });
  }

  const api = { view, boardOf, boardLabel, toggle, range, prune, all, countLabel, daysLabel, fileNames };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ProjectsModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
