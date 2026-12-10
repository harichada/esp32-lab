/* Schematic editing, placement: puts hand-placed symbols where their parts say (part.sch, see model.js).
 *
 * The schematic's layout() builds every symbol and seats it the Tidy way, then calls the function made here
 * just before it fixes the pins and routes the wires. Symbols whose part has a position are moved (and turned)
 * to it; symbols without one, which are parts added since, line up beside the sheet. When no part has a
 * position there is nothing to do and placer() returns null, so layout() runs exactly as it always has. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Model = root.SchEditModel || (typeof require === 'function' ? require('./model.js') : null);
  const CW = { l: 't', t: 'r', r: 'b', b: 'l' };
  const OPP = { l: 'r', r: 'l', t: 'b', b: 't' };
  const GAP = 60;

  /** Turn a symbol's pins a quarter clockwise, r times. The untouched shape is kept on s.draw so the body can be
   * drawn as designed and turned as a whole. @param {any} s @param {number} r */
  function turnPins(s, r) {
    if (!r || !Model.canTurn(s)) return;
    // The symbol was mirrored (schFlipX / schFlipY) before it is turned. After a quarter turn "flip horizontal"
    // would act up-down on screen, so for an odd turn the mirror is moved to the other axis first.
    const fx = !!(s.part && s.part.schFlipX), fy = !!(s.part && s.part.schFlipY);
    if (r % 2 && fx !== fy) {
      for (const t of s.terms) {
        t.lx = s.w - t.lx; t.ly = s.h - t.ly;
        t.dir = OPP[/** @type {'l'|'t'|'r'|'b'} */ (t.dir)] || t.dir;
      }
    }
    s.draw = Object.assign({}, s, { terms: s.terms.map((/** @type {any} */ t) => Object.assign({}, t)) });
    for (let k = 0; k < r; k++) {
      const h = s.h;
      for (const t of s.terms) {
        const lx = t.lx, ly = t.ly;
        t.lx = h - ly; t.ly = lx;
        t.dir = CW[/** @type {'l'|'t'|'r'|'b'} */ (t.dir)] || t.dir;
      }
      s.h = s.w; s.w = h;
    }
    s.rot = r;
  }

  /** After s.x and s.y are final: where the untouched shape sits so that its centre is the turned box's centre. @param {any} s */
  function seatDrawing(s) {
    const d = s.draw;
    if (!d) return;
    const cx = s.x + s.w / 2, cy = s.y + s.h / 2;
    d.x = cx - d.w / 2; d.y = cy - d.h / 2;
    for (const t of d.terms) { t.x = d.x + t.lx; t.y = d.y + t.ly; }
    s.turn = 'rotate(' + (90 * s.rot) + ' ' + cx + ' ' + cy + ')';
  }

  /**
   * @param {any} proj
   * @returns {((symbols: any[]) => void) | null} null while every part is where Tidy puts it
   */
  function placer(proj) {
    if (!Model || !Model.hasPositions(proj)) return null;
    return function place(symbols) {
      const loose = [];
      let right = -Infinity, top = Infinity;
      for (const s of symbols) {
        const at = Model.posOf(s.part);
        if (!at) { loose.push(s); continue; }
        turnPins(s, at.r);
        s.x = at.x; s.y = at.y; s.placed = true;
        right = Math.max(right, s.x + s.w);
        top = Math.min(top, s.y);
      }
      // Parts added since the sheet was arranged: a column to the right of it, in the order they were added.
      let y = isFinite(top) ? top : 0;
      const x = isFinite(right) ? Model.snap(right + GAP * 2) : 0;
      for (const s of loose) {
        s.x = x; s.y = Model.snap(y); s.loose = true;
        y = s.y + s.h + GAP;
      }
      for (const s of symbols) seatDrawing(s);
    };
  }

  const api = { placer: placer, turnPins: turnPins };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SchEditPlace = api;
})(typeof window !== 'undefined' ? window : globalThis);
