/* Schematic editing, the model side: where a part sits on the schematic sheet once somebody has moved it.
 *
 * There is one circuit, the project the breadboard view edits. A hand-placed schematic position is an optional
 * field on the part itself, part.sch = { x, y, r }: x and y are the symbol's top-left corner on the sheet and
 * r is quarter turns clockwise (left out when 0). Being on the part, it is saved with the project, copied with
 * the part, and undone by the editor's own undo. A build without this file ignores the field.
 *
 * While no part has the field the schematic is the Tidy layout, exactly as before. The first move writes a
 * position for every symbol on the sheet, so nothing else jumps; "Re-tidy" removes them all again.
 *
 * Behind the "schedit" switch (SCHEMATIC_EDIT on the server, default off). ?schedit=1 or ?schedit=0 in the
 * address decides for that page load only. These functions only read and write the project they are given. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const GRID = 10;
  const LIMIT = 10000;       // a saved position further out than this is not believed (and would make routing slow)
  /** Symbols drawn as a shape (not a labelled box) can be turned; a turned box would put its pin names on their side. */
  const TURNS = { R: 1, LDR: 1, NTC: 1, F: 1, C: 1, L: 1, D: 1, Z: 1, LED: 1, NPN: 1, PNP: 1, NMOS: 1, PT: 1, SW: 1, SW3: 1, POT: 1, GND: 1, BAT: 1, SRC: 1, AC: 1, MET: 1, XTAL: 1, SPK: 1, MOT: 1, LAMP: 1 };

  const ON = { '1': 1, 'true': 1, 'yes': 1, 'on': 1 };
  const OFF = { '0': 1, 'false': 1, 'no': 1, 'off': 1 };

  /** Is schematic editing offered? The address wins, then the switch from the server; with neither it is off.
   * @param {any} [doc] @param {string} [search] the address's query; defaults to this page's */
  function enabled(doc, search) {
    let q = search;
    if (q == null) {
      try { q = (root.location && root.location.search) || ''; } catch (err) { q = ''; }
    }
    let param = '';
    try { param = String(new URLSearchParams(String(q || '')).get('schedit') || '').trim().toLowerCase(); } catch (err) { param = ''; }
    if (ON[param]) return true;
    if (OFF[param]) return false;
    const d = doc || root.document;
    const meta = d && d.querySelector ? d.querySelector('meta[name="features"]') : null;
    const content = meta ? String(meta.getAttribute('content') || '') : '';
    return content.split(',').some((pair) => pair.trim() === 'schedit=1');
  }

  const snap = (/** @type {number} */ v) => Math.round(v / GRID) * GRID;
  const finite = (/** @type {any} */ v) => typeof v === 'number' && isFinite(v) && Math.abs(v) <= LIMIT;

  /** The part's saved position, or null when it has none or the saved one cannot be believed.
   * @param {any} part @returns {{ x: number, y: number, r: number } | null} */
  function posOf(part) {
    const s = part && part.sch;
    if (!s || typeof s !== 'object' || !finite(s.x) || !finite(s.y)) return null;
    const r = Number.isInteger(s.r) ? ((s.r % 4) + 4) % 4 : 0;
    return { x: snap(s.x), y: snap(s.y), r: r };
  }
  /** @param {any} proj */
  const hasPositions = (proj) => !!(proj && (proj.parts || []).some((/** @type {any} */ p) => !!posOf(p)));

  /** @param {any} part @param {number} x @param {number} y @param {number} r */
  function write(part, x, y, r) {
    const next = { x: snap(x), y: snap(y) };
    if (r) /** @type {any} */ (next).r = r;
    part.sch = next;
  }

  /** Give every symbol on the sheet the position it is drawn at, so the first move does not shift the rest.
   * Parts that already have one keep it. @param {any} proj @param {any} model the schematic's layout
   * @returns {number} how many positions were written */
  function pinAll(proj, model) {
    let n = 0;
    const byId = new Map((proj.parts || []).map((/** @type {any} */ p) => [p.id, p]));
    for (const sym of (model && model.symbols) || []) {
      const part = byId.get(sym.id);
      if (!part || posOf(part) || !finite(sym.x) || !finite(sym.y)) continue;
      write(part, sym.x, sym.y, 0);
      n++;
    }
    return n;
  }

  /** Back to the Tidy layout: forget every hand-set position. @param {any} proj @returns {number} how many were removed */
  function clearPositions(proj) {
    let n = 0;
    for (const part of (proj && proj.parts) || []) if (part.sch !== undefined) { delete part.sch; n++; }
    return n;
  }

  /** Move the named symbols by a whole number of grid steps. @param {any} proj @param {Iterable<string>} ids
   * @param {number} dx @param {number} dy @returns {number} how many moved */
  function moveBy(proj, ids, dx, dy) {
    const want = new Set(ids);
    const sx = snap(dx), sy = snap(dy);
    if (!sx && !sy) return 0;
    let n = 0;
    for (const part of (proj && proj.parts) || []) {
      if (!want.has(part.id)) continue;
      const at = posOf(part);
      if (!at || !finite(at.x + sx) || !finite(at.y + sy)) continue;
      write(part, at.x + sx, at.y + sy, at.r);
      n++;
    }
    return n;
  }

  /** May this symbol be turned? @param {any} sym a symbol of the schematic's layout */
  const canTurn = (sym) => !!(sym && TURNS[sym.kind]);

  /** Turn the named symbols a quarter clockwise about their centres. Labelled boxes (boards, chips) are left
   * alone. @param {any} proj @param {Iterable<string>} ids @param {any} model the schematic's layout, for sizes
   * @returns {number} how many turned */
  function turn(proj, ids, model) {
    const want = new Set(ids);
    const byId = new Map((proj.parts || []).map((/** @type {any} */ p) => [p.id, p]));
    let n = 0;
    for (const sym of (model && model.symbols) || []) {
      if (!want.has(sym.id) || !canTurn(sym)) continue;
      const part = byId.get(sym.id), at = posOf(part);
      if (!at) continue;
      // The drawn box is sym.w by sym.h now and h by w after the turn; keep its centre where it is.
      const cx = at.x + sym.w / 2, cy = at.y + sym.h / 2;
      write(part, cx - sym.h / 2, cy - sym.w / 2, (at.r + 1) % 4);
      n++;
    }
    return n;
  }

  const api = { GRID: GRID, enabled: enabled, snap: snap, posOf: posOf, hasPositions: hasPositions, pinAll: pinAll, clearPositions: clearPositions, moveBy: moveBy, canTurn: canTurn, turn: turn };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SchEditModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
