/* Structured diagnostics for the glass HUD: a bounded in-memory log with one page id per load.
 * Nothing here leaves the browser. LabDiag.dump() returns the entries for a bug report. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const MAX = 200;
  /** @type {{ ts: number, page: string, scope: string, level: string, msg: string, detail: unknown }[]} */
  const entries = [];
  const page = 'p' + Math.floor(Date.now() % 1e9).toString(36) + Math.floor(Math.random() * 1e6).toString(36);

  /**
   * @param {string} scope  ui | bridge | webgl | router
   * @param {string} msg    what happened and what the user can do about it
   * @param {unknown} [detail]
   * @param {'info' | 'warn' | 'error'} [level]
   */
  function log(scope, msg, detail, level) {
    const entry = { ts: Date.now(), page: page, scope: String(scope), level: level || 'warn', msg: String(msg), detail: detail === undefined ? null : detail };
    entries.push(entry);
    if (entries.length > MAX) entries.shift();
    if (entry.level === 'error' && root.console) root.console.error('[lab:' + entry.scope + '] ' + entry.msg, entry.detail);
    return entry;
  }

  const api = { log: log, dump: () => entries.slice(), page: page, clear: () => { entries.length = 0; } };
  root.LabDiag = api;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
