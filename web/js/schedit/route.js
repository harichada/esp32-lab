/* Schematic editing, saved wire routes: the corners you click while drawing a wire stay where you put them.
 *
 * The corners are an optional field on the project wire, wire.sch = [{ x, y }, …], in sheet units from the
 * wire's first end to its second. Old builds ignore the field and it is saved with the project like the rest
 * of the wire. Sheet positions only mean something on a sheet the user has arranged, so routes are honoured
 * only while parts carry hand-set positions (part.sch); "Re-tidy" removes both.
 *
 * The schematic draws one line per connection (net), not per wire. A net is drawn from saved routes when wires
 * with saved routes join every one of its pins; any other net is routed automatically, as always. So a wire
 * with corners between two pins is drawn exactly as it was laid, and so is a chain or star of such wires. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Ops = root.SchEditOps, Model = root.SchEditModel;
  const LIMIT = 10000;                               // as for a part's position: further out is not believed
  const MOST = 64;                                   // corners in one route: the same cap a wire's breadboard bends have

  /** A wire's saved corners, or null when it has none that can be believed. @param {any} wire @returns {{ x: number, y: number }[] | null} */
  function cornersOf(wire) {
    const raw = wire && wire.sch;
    if (!Array.isArray(raw) || !raw.length || raw.length > MOST) return null;
    const out = [];
    for (const p of raw) {
      if (!p || typeof p.x !== 'number' || typeof p.y !== 'number' || !isFinite(p.x) || !isFinite(p.y)) return null;
      if (Math.abs(p.x) > LIMIT || Math.abs(p.y) > LIMIT) return null;
      out.push({ x: p.x, y: p.y });
    }
    return out;
  }
  /** @param {any} proj */
  const hasRoutes = (proj) => ((proj && proj.wires) || []).some((/** @type {any} */ w) => !!cornersOf(w));
  /** Forget every saved route. @param {any} proj @returns {number} how many wires had one */
  function clearRoutes(proj) {
    let n = 0;
    for (const w of (proj && proj.wires) || []) if (w && w.sch !== undefined) { delete w.sch; n++; }
    return n;
  }
  /** Give a wire its corners (none: the wire is routed automatically). @param {any} wire @param {{ x: number, y: number }[]} corners */
  function setCorners(wire, corners) {
    const list = (corners || []).slice(0, MOST).map((p) => ({ x: Model.snap(p.x), y: Model.snap(p.y) }));
    if (list.length) wire.sch = list; else delete wire.sch;
  }

  /** The drawn line from one pin through the corners to the other: across first, then up or down, at every step.
   * @param {{ x: number, y: number }} a @param {{ x: number, y: number }[]} corners @param {{ x: number, y: number }} b */
  function path(a, corners, b) {
    const pts = [{ x: a.x, y: a.y }];
    for (const c of corners.concat([b])) {
      const last = pts[pts.length - 1];
      if (c.x !== last.x && c.y !== last.y) pts.push({ x: c.x, y: last.y });
      if (c.x !== last.x || c.y !== last.y) pts.push({ x: c.x, y: c.y });
    }
    return pts;
  }

  /**
   * What layout() calls after it has routed every net: nets that saved routes fully describe are drawn from them.
   * @param {any} proj
   * @returns {((polys: any[], symbols: any[]) => any[]) | null} null when there is nothing saved (layout is untouched)
   */
  function router(proj) {
    if (!hasRoutes(proj) || !Model.hasPositions(proj)) return null;
    return function routes(polys, symbols) {
      // Which drawn pin sits at each point of the breadboard view.
      /** @type {Map<string, any>} */ const at = new Map();
      /** @type {Map<number, any[]>} */ const byNet = new Map();
      for (const sym of symbols) for (const t of sym.terms || []) {
        if (!byNet.has(t.net)) byNet.set(t.net, []);
        /** @type {any[]} */ (byNet.get(t.net)).push(t);
        const part = Ops.partOf(proj, sym.id);
        for (const name of Ops.pinsOf(part, t.name)) {
          const p = Ops.pointOf(proj, { pid: sym.id, pin: name });
          if (p) at.set(Ops.key(p.x, p.y), t);
        }
      }
      /** @type {Map<number, { a: any, b: any, corners: { x: number, y: number }[] }[]>} */
      const laid = new Map();
      for (const w of Ops.whole(proj)) {
        const corners = cornersOf(w);
        if (!corners) continue;
        const a = at.get(Ops.key(w.a.x, w.a.y)), b = at.get(Ops.key(w.b.x, w.b.y));
        if (!a || !b || a === b || a.net !== b.net) continue;
        if (!laid.has(a.net)) laid.set(a.net, []);
        /** @type {any[]} */ (laid.get(a.net)).push({ a: a, b: b, corners: corners });
      }
      const own = new Map();
      for (const [net, list] of laid) {
        const terms = byNet.get(net) || [];
        if (!polys.some((pl) => pl.net === net)) continue;          // ground and supply nets are drawn as symbols, not lines
        // Do the laid wires join every pin of the net?
        const up = new Map(terms.map((t) => [t, t]));
        /** @param {any} t @returns {any} */
        const find = (t) => { let r = t; while (up.get(r) !== r) r = up.get(r); return r; };
        for (const l of list) up.set(find(l.a), find(l.b));
        const first = terms.length ? find(terms[0]) : null;
        if (!terms.length || terms.some((t) => find(t) !== first)) continue;
        const name = (polys.find((pl) => pl.net === net) || {}).name;
        own.set(net, list.map((l) => ({ net: net, name: name, pts: path(l.a, l.corners, l.b), laid: true })));
      }
      if (!own.size) return polys;
      const out = polys.filter((pl) => !own.has(pl.net));
      for (const list of own.values()) for (const pl of list) out.push(pl);
      return out;
    };
  }

  const api = { MOST: MOST, cornersOf: cornersOf, hasRoutes: hasRoutes, clearRoutes: clearRoutes, setCorners: setCorners, path: path, router: router };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SchEditRoute = api;
})(typeof window !== 'undefined' ? window : globalThis);
