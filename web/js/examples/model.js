/* The Examples dialog's decisions as plain functions: what a row says about an example, and how
 * search, board and level narrow the list. No DOM here, so it is tested with node --test. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);

  const LEVELS = ['all', 'Beginner', 'Intermediate', 'Advanced'];
  /** The level of a board's "Blank" row. It has no filter button, so it shows under "All levels" only. */
  const START = 'Start';
  /** Things on the canvas that are not counted as parts. */
  const NOT_PARTS = ['breadboard', 'label'];
  const BOARDS = ['esp32', 'pico'];

  /** @param {string} level */
  const levelLabel = (level) => (level === 'all' ? 'All levels' : String(level));
  /** @param {number} n @param {string} word */
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

  /** How an example runs, from its own data. @param {any} proj */
  function runtimeOf(proj) {
    if (!proj) return '';
    const parts = Array.isArray(proj.parts) ? proj.parts : [];
    const mcu = parts.some((/** @type {any} */ p) => p && (p.type === 'esp32' || p.type === 'pico'));
    if (!mcu || proj.mode === 'circuit') return 'Circuit only';
    return proj.mode === 'js' ? 'Browser JavaScript' : 'Arduino C++';
  }
  /** "5 parts · 6 wires" for a project. @param {any} proj */
  function countsOf(proj) {
    if (!proj) return '';
    const parts = (Array.isArray(proj.parts) ? proj.parts : []).filter((/** @type {any} */ p) => p && p.type && NOT_PARTS.indexOf(p.type) < 0).length;
    const wires = Array.isArray(proj.wires) ? proj.wires.length : 0;
    return plural(parts, 'part') + ' · ' + plural(wires, 'wire');
  }
  /** One row of the table. `proj` is the example's project, or null when it could not be built.
   * @param {{ key: string, name: string, level: string }} item @param {any} proj @param {boolean} locked */
  function row(item, proj, locked) {
    const notes = proj && typeof proj.notes === 'string' ? proj.notes : '';
    return {
      key: String(item.key), name: String(item.name), level: String(item.level || ''), locked: !!locked, ok: !!proj,
      notes: notes, runtime: runtimeOf(proj), counts: countsOf(proj),
      hay: (String(item.name) + ' ' + notes).toLowerCase(),
    };
  }
  /** Rows that match every word of the search and the chosen level.
   * @param {ReturnType<typeof row>[]} rows @param {{ query?: string, level?: string }} by */
  function filter(rows, by) {
    const words = String((by && by.query) || '').toLowerCase().split(/\s+/).filter(Boolean);
    const level = by && by.level && LEVELS.indexOf(by.level) > 0 ? by.level : 'all';
    return (rows || []).filter((r) => (level === 'all' || r.level === level) && words.every((w) => r.hay.indexOf(w) >= 0));
  }
  /** @param {number} shown @param {number} total */
  const countLine = (shown, total) => shown + ' of ' + plural(total, 'circuit');
  /** "35 examples" for a board card. @param {number} n */
  const examplesLine = (n) => plural(n, 'example');
  /** The runtime most of a board's code examples use ('' when it has none); a tie goes to the one met first.
   * @param {{ runtime: string }[] | null} rows */
  function boardRuntime(rows) {
    /** @type {Map<string, number>} */ const seen = new Map();
    for (const r of rows || []) if (r && r.runtime && r.runtime !== 'Circuit only') seen.set(r.runtime, (seen.get(r.runtime) || 0) + 1);
    let best = '', most = 0;
    for (const [name, n] of seen) if (n > most) { best = name; most = n; }
    return best;
  }
  /** The board to show: the one asked for, else the remembered one, else the first available.
   * @param {string[]} available @param {string} wanted @param {string} remembered */
  function pickBoard(available, wanted, remembered) {
    const list = (available || []).filter((b) => BOARDS.indexOf(b) >= 0);
    if (list.indexOf(wanted) >= 0) return wanted;
    if (list.indexOf(remembered) >= 0) return remembered;
    return list[0] || 'esp32';
  }
  /** The tab an arrow key moves to, or '' when the key is not a tab key.
   * @param {string[]} tabs @param {string} current @param {string} key */
  function nextTab(tabs, current, key) {
    const i = tabs.indexOf(current), n = tabs.length;
    if (!n) return '';
    if (key === 'ArrowRight' || key === 'ArrowDown') return tabs[(i + 1 + n) % n];
    if (key === 'ArrowLeft' || key === 'ArrowUp') return tabs[(i - 1 + n) % n];
    if (key === 'Home') return tabs[0];
    if (key === 'End') return tabs[n - 1];
    return '';
  }

  const api = { LEVELS: LEVELS, START: START, levelLabel: levelLabel, runtimeOf: runtimeOf, countsOf: countsOf, row: row, filter: filter, countLine: countLine, examplesLine: examplesLine, boardRuntime: boardRuntime, pickBoard: pickBoard, nextTab: nextTab };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ExamplesModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
