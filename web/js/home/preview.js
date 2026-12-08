/* A still picture of a whole circuit, for the home page: the same part artwork and wire paths the
 * editor draws, composed into one SVG. Nothing here simulates; it only draws what a project holds. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const PAD = 18;
  const FOCUS_PAD = 46;
  const BOARDS = ['breadboard'];
  const FALLBACK_WIRE = '#3ddc84';
  let sequence = 0;

  /** @param {any} v */
  const finite = (v) => typeof v === 'number' && isFinite(v);
  /** @param {any} q */
  const isPoint = (q) => !!q && finite(q.x) && finite(q.y);

  /** The points of one wire, end to end. A wire with a broken point is skipped. @param {any} w */
  function wirePoints(w) {
    if (!w) return null;
    const pts = [w.a].concat(Array.isArray(w.pts) ? w.pts : [], [w.b]);
    return pts.every(isPoint) ? pts : null;
  }

  /** A part this picture will draw: a known type at a real position. A position that is not a number would
   * otherwise be written into the markup as text. @param {any} P */
  const drawable = (P) => (/** @type {any} */ p) => !!p && typeof p.type === 'string' && Object.prototype.hasOwnProperty.call(P.T, p.type) && finite(p.x) && finite(p.y) && (p.rot == null || finite(p.rot));

  /** The box that holds every drawable part and wire. @param {any} proj @param {any} P the Parts module */
  function bounds(proj, P) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const grow = (/** @type {number} */ x, /** @type {number} */ y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
    for (const part of (proj && proj.parts) || []) {
      if (!drawable(P)(part)) continue;
      const b = P.gfxBox(part);
      if (b) { grow(b.x, b.y); grow(b.x + b.w, b.y + b.h); }
    }
    for (const w of (proj && proj.wires) || []) {
      const pts = wirePoints(w);
      if (pts) for (const q of pts) grow(q.x, q.y);
    }
    if (!(x1 > x0) || !(y1 > y0)) return null;
    return { x: x0 - PAD, y: y0 - PAD, w: x1 - x0 + PAD * 2, h: y1 - y0 + PAD * 2 };
  }

  /** The part of the circuit worth looking at: everything placed on the breadboard plus the wires, with some
   * board around it. A long, mostly empty breadboard would otherwise shrink the circuit to a strip.
   * @param {any} proj @param {any} P */
  function focusBox(proj, P) {
    const full = bounds(proj, P);
    if (!full) return null;
    const placed = { parts: ((proj && proj.parts) || []).filter((/** @type {any} */ p) => p && BOARDS.indexOf(p.type) < 0), wires: (proj && proj.wires) || [] };
    const inner = bounds(placed, P);
    if (!inner) return full;
    const x0 = Math.max(full.x, inner.x - FOCUS_PAD), y0 = Math.max(full.y, inner.y - FOCUS_PAD);
    const x1 = Math.min(full.x + full.w, inner.x + inner.w + FOCUS_PAD), y1 = Math.min(full.y + full.h, inner.y + inner.h + FOCUS_PAD);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  /** @param {any[]} pts */
  function pathOf(pts) {
    const E = root.Editor;
    if (E && E.roundPath) return E.roundPath(pts);
    return 'M' + pts.map((/** @type {any} */ q) => q.x + ' ' + q.y).join(' L');
  }
  /** Only a named colour from the editor's table or a plain hex colour reaches the markup. @param {any} name */
  function wireColor(name) {
    const table = root.WIRE_COLORS || {};
    if (typeof name === 'string' && Object.prototype.hasOwnProperty.call(table, name)) return table[name];
    return typeof name === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(name) ? name : FALLBACK_WIRE;
  }

  /** Make ids unique to this picture, so several pictures on a page do not share gradients. @param {string} markup @param {string} prefix */
  function scopeIds(markup, prefix) {
    return markup.replace(/id="([^"]+)"/g, (_, name) => 'id="' + prefix + name + '"')
      .replace(/url\(#([^)]*)\)/g, (_, name) => 'url(#' + prefix + name + ')')
      .replace(/href="#([^"]+)"/g, (_, name) => 'href="#' + prefix + name + '"')
      .replace(/\sdata-(pin|id|wid)="[^"]*"/g, '');
  }

  /** The circuit as SVG markup, or '' when there is nothing that can be drawn.
   * @param {any} proj @param {{ label?: string }} [opts] */
  function circuitSvg(proj, opts) {
    const P = root.Parts;
    if (!P || !P.T || !proj || !Array.isArray(proj.parts)) return '';
    const box = focusBox(proj, P);
    if (!box) return '';
    const layer = (/** @type {any} */ p) => { const t = P.T[p.type]; return t && t.layer != null ? t.layer : 2; };
    const parts = proj.parts.filter(drawable(P)).slice().sort((/** @type {any} */ a, /** @type {any} */ b) => layer(a) - layer(b));
    let body = '';
    for (const part of parts) {
      let art = '';
      try { art = P.T[part.type].svg(part, null) || ''; } catch (e) { art = ''; }
      if (typeof art === 'string' && art) body += '<g transform="' + P.partTransform(part) + '">' + art + '</g>';
    }
    for (const w of proj.wires || []) {
      const pts = wirePoints(w);
      if (!pts) continue;
      const d = pathOf(pts);
      body += '<path d="' + d + '" fill="none" stroke="#0006" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round"/>' +
        '<path d="' + d + '" fill="none" stroke="' + wireColor(w.color) + '" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>';
    }
    const doc = root.document;
    const defs = doc && doc.querySelector ? doc.querySelector('#stage defs') : null;
    const markup = scopeIds((defs ? '<defs>' + defs.innerHTML + '</defs>' : '') + body, 'home-pv-' + (++sequence) + '-');
    const label = opts && opts.label ? String(opts.label).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] || c)) : '';
    return '<svg class="home-circuit" viewBox="' + [box.x, box.y, box.w, box.h].map((n) => Math.round(n * 10) / 10).join(' ') +
      '" preserveAspectRatio="xMidYMid meet" focusable="false"' + (label ? ' role="img" aria-label="' + label + '"' : ' aria-hidden="true"') + '>' + markup + '</svg>';
  }

  const api = { circuitSvg, bounds, focusBox, wirePoints, wireColor, scopeIds };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.HomePreview = api;
})(typeof window !== 'undefined' ? window : globalThis);
