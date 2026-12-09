/* The specimen well: a part's real simulator drawing fitted into a small framed box. The Parts library
 * and the Parts list both use it, so a part looks the same in the catalogue and on the shopping list.
 * When a drawing cannot be made the well says "No preview"; it never repeats the part's name. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const PAD = 14;
  /** Air around a drawing whose own extent is known. */
  const TRIM = 5;
  /** Room kept above a part for the artwork that sits over its pins. */
  const HEAD = 20;
  const NONE = '<span class="spec-none">No preview</span>';

  /** The box the drawing is fitted to: what the part actually draws, or its body and pins when that is unknown.
   * @param {any} P @param {any} d @param {any} part @returns {number[]} */
  function frame(P, d, part) {
    if (part.type === 'breadboard') return [-PAD, -14 - PAD - HEAD, 210 + 2 * PAD, 222 + 2 * PAD + HEAD];
    let box = null;
    try { box = P.gfxBox ? P.gfxBox(part) : null; } catch (e) { box = null; }
    if (box && box.w > 0 && box.h > 0) return [box.x - TRIM, box.y - TRIM, box.w + 2 * TRIM, box.h + 2 * TRIM];
    const size = d.size(part);
    let x0 = 0, y0 = 0, x1 = size.w, y1 = size.h;
    for (const q of d.pins(part)) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
    return [x0 - PAD, y0 - PAD - HEAD, x1 - x0 + 2 * PAD, y1 - y0 + 2 * PAD + HEAD];
  }
  /** The drawing of one part, with the catalogue's default values unless `props` says otherwise; '' when
   * it cannot be drawn. @param {string} type @param {Record<string, any>} [props] */
  function svg(type, props) {
    try {
      const P = root.Parts, d = P && P.T && P.T[type];
      if (!d || !d.svg) return '';
      const part = { id: 'T', type: type, x: 0, y: 0, rot: 0, props: JSON.parse(JSON.stringify(Object.assign({}, d.props || {}, props || {}))) };
      // A full breadboard is far wider than a well: show its first twenty columns.
      if (type === 'breadboard') part.props.cols = 20;
      const body = d.svg(part, null);
      if (!body) return '';
      return '<svg viewBox="' + frame(P, d, part).join(' ') + '" preserveAspectRatio="xMidYMid meet" focusable="false">' + body + '</svg>';
    } catch (e) { return ''; }
  }
  /** A filled well. `inner` is a drawing from svg() or wires(); empty means there is none to show.
   * @param {string} inner @param {string} [cls] */
  function well(inner, cls) {
    return '<span class="spec' + (cls ? ' ' + cls : '') + '" aria-hidden="true">' + (inner || NONE) + '</span>';
  }
  /** Two jumper wires, for the list's "Jumper wires" line: there is no single part to draw. */
  function wires() {
    return '<svg viewBox="0 0 48 36" preserveAspectRatio="xMidYMid meet" focusable="false">' +
      '<path d="M7 11 C18 3 30 19 41 11" fill="none" stroke="#C4472F" stroke-width="2.4" stroke-linecap="round"/>' +
      '<path d="M7 25 C18 17 30 33 41 25" fill="none" stroke="#2F7FB8" stroke-width="2.4" stroke-linecap="round"/>' +
      '<g fill="#6B6254"><rect x="3" y="8.5" width="6" height="5" rx="1"/><rect x="39" y="8.5" width="6" height="5" rx="1"/>' +
      '<rect x="3" y="22.5" width="6" height="5" rx="1"/><rect x="39" y="22.5" width="6" height="5" rx="1"/></g></svg>';
  }
  /** Put a part's drawing (or "No preview") into a well that is already on the page.
   * @param {Element | null} el @param {string} type @param {Record<string, any>} [props] */
  function paint(el, type, props) { if (el) el.innerHTML = svg(type, props) || NONE; }

  const api = { svg: svg, well: well, wires: wires, paint: paint };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Specimen = api;
})(typeof window !== 'undefined' ? window : globalThis);
