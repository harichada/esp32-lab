/* Schematic editing, parts: adding, removing and duplicating parts from the schematic view.
 *
 * A part added in the schematic is an ordinary project part, so it also needs a place in the breadboard view.
 * It is seated where it touches nothing: every pin in an empty breadboard row, or beside everything else when
 * there is no room. Nothing is connected until the user draws a wire.
 *
 * These functions only read and write the project they are given; the page side is js/schedit/add.js. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const parts = () => root.Parts;
  const Ops = root.SchEditOps, Model = root.SchEditModel;
  const GRID = 10, GAP = 40, ROW = 60, TRIES = 400;
  /** The most a project file may hold (js/projects.js refuses a larger one on import), so a copy never makes a project that cannot be opened again. */
  const MOST = { parts: 400, wires: 1000 };
  const own = (/** @type {any} */ o, /** @type {string} */ k) => Object.prototype.hasOwnProperty.call(o, k);
  const snap = (/** @type {number} */ v) => Math.round(v / GRID) * GRID;
  /** Types with no symbol on the sheet: they are added in the breadboard view. */
  const NO_SYMBOL = { breadboard: true, label: true };

  /** @param {string} type */
  const placeable = (type) => typeof type === 'string' && own(parts().T, type) && !own(NO_SYMBOL, type);

  /** @param {any} part @returns {{ x: number, y: number }[]} */
  function pinPoints(part) {
    const P = parts(), d = P.T[part.type];
    if (!d || !d.pins) return [];
    let pins = [];
    try { pins = d.pins(part) || []; } catch (err) { return []; }
    return pins.map((/** @type {any} */ pin) => { const w = P.pinWorld(part, pin); return { x: w.x, y: w.y }; });
  }

  /** Would this part, put here, touch nothing? No pin on another part's pin or a wire end, or in a row that holds one.
   * @param {any} proj @param {any} part */
  function isolated(proj, part) { return taken(proj)(part); }
  /** The same question for many places in one project: what is in use is worked out once.
   * @param {any} proj @returns {(part: any) => boolean} would the part touch nothing? */
  function taken(proj) {
    const find = Ops.nodes(proj), busy = new Set();
    for (const q of (proj && proj.parts) || []) {
      if (!q || q.type === 'breadboard') continue;
      for (const p of pinPoints(q)) busy.add(find(Ops.key(p.x, p.y)));
    }
    for (const w of Ops.whole(proj)) { busy.add(find(Ops.key(w.a.x, w.a.y))); busy.add(find(Ops.key(w.b.x, w.b.y))); }
    return (part) => { const mine = pinPoints(part); return mine.length > 0 && mine.every((p) => !busy.has(find(Ops.key(p.x, p.y)))); };
  }

  /** @param {any} proj @returns {{ x: number, y: number, x2: number, y2: number } | null} what the breadboard view holds */
  function extent(proj) {
    const P = parts();
    let box = null;
    for (const q of (proj && proj.parts) || []) {
      const d = q && P.T[q.type];
      if (!d) continue;
      let size = { w: 40, h: 20 };
      try { size = (d.size && d.size(q)) || size; } catch (err) { /* keep the nominal size */ }
      const pts = pinPoints(q).concat([{ x: q.x, y: q.y }, { x: q.x + (size.w || 40), y: q.y + (size.h || 20) }]);
      for (const p of pts) {
        if (!isFinite(p.x) || !isFinite(p.y)) continue;
        box = box ? { x: Math.min(box.x, p.x), y: Math.min(box.y, p.y), x2: Math.max(box.x2, p.x), y2: Math.max(box.y2, p.y) } : { x: p.x, y: p.y, x2: p.x, y2: p.y };
      }
    }
    return box;
  }

  /**
   * A place in the breadboard view for a new part of this type where it touches nothing.
   * @param {any} proj @param {string} type @param {any} [props] the part's properties, when they change its shape
   * @returns {{ x: number, y: number }}
   */
  function seatFor(proj, type, props) {
    const P = parts(), d = P.T[type];
    const trial = (/** @type {{ x: number, y: number }} */ at) => ({ id: '_seat', type: type, x: at.x, y: at.y, rot: 0, props: props || JSON.parse(JSON.stringify((d && d.props) || {})) });
    const list = (proj && proj.parts) || [], free = taken(proj);
    const bb = list.find((/** @type {any} */ q) => q && q.type === 'breadboard');
    if (bb && typeof P.placeOnEmptyStrips === 'function') {
      try {
        const at = P.placeOnEmptyStrips(list, type, (bb.x || 0) + 200, (bb.y || 0) + 95, 0);
        if (at && isFinite(at.x) && isFinite(at.y) && free(trial(at))) return { x: at.x, y: at.y };
      } catch (err) { /* no row is free: seat it beside the board */ }
    }
    const box = extent(proj) || { x: 0, y: 0, x2: 0, y2: 0 };
    const x0 = snap(box.x2 + GAP), y0 = snap(box.y);
    if (!pinPoints(trial({ x: x0, y: y0 })).length) return { x: x0, y: y0 };      // nothing to connect: any clear place will do
    for (let i = 0; i < TRIES; i++) {
      const at = { x: x0 + Math.floor(i / 20) * 120, y: y0 + (i % 20) * ROW };
      if (free(trial(at))) return at;
    }
    return { x: x0, y: snap(box.y2 + GAP) };
  }

  /** The next free id for a part of this type, by the breadboard editor's rule (R1, R2 …). @param {any} proj @param {string} type */
  function nextId(proj, type) {
    const d = parts().T[type], pre = (d && d.prefix) || type.slice(0, 3).toUpperCase();
    const taken = new Set(((proj && proj.parts) || []).map((/** @type {any} */ p) => p && p.id));
    let n = 1;
    while (taken.has(pre + n)) n++;
    return pre + n;
  }

  /**
   * Add a part to the project, seated where it touches nothing.
   * @param {any} proj @param {string} type @returns {any | null} the new part
   */
  function addPart(proj, type) {
    const d = parts().T[type];
    if (!d || !placeable(type)) return null;
    if (!Array.isArray(proj.parts)) proj.parts = [];
    if (proj.parts.length >= MOST.parts) return null;
    const seat = seatFor(proj, type);
    const part = { id: nextId(proj, type), type: type, x: seat.x, y: seat.y, rot: 0, props: JSON.parse(JSON.stringify(d.props || {})) };
    proj.parts.push(part);
    return part;
  }

  /**
   * Remove parts, and the wires that would be left leading nowhere: a wire with an end on a removed part's pin,
   * or in the breadboard row that pin sat in, when nothing else is at that end any more. A wire that still
   * reaches another part's pin or another wire there stays.
   * @param {any} proj @param {Iterable<string>} ids @returns {number} how many parts were removed
   */
  function removeParts(proj, ids) {
    const want = new Set(ids);
    const before = Ops.nodes(proj, false), was = new Set();
    let n = 0;
    for (const q of (proj && proj.parts) || []) {
      if (!q || !want.has(q.id)) continue;
      n++;
      for (const p of pinPoints(q)) was.add(before(Ops.key(p.x, p.y)));
    }
    if (!n) return 0;
    proj.parts = proj.parts.filter((/** @type {any} */ q) => !(q && want.has(q.id)));
    if (!Array.isArray(proj.wires)) return n;
    // What is left at each place: other parts' pins and wire ends, by breadboard row.
    const find = Ops.nodes(proj, false), count = new Map();
    const add = (/** @type {{ x: number, y: number }} */ p) => { const r = find(Ops.key(p.x, p.y)); count.set(r, (count.get(r) || 0) + 1); };
    for (const q of proj.parts) if (q && q.type !== 'breadboard') for (const p of pinPoints(q)) add(p);
    for (const w of Ops.whole(proj)) { add(w.a); add(w.b); }
    // A wire goes when one end is alone where a removed part was; that can leave the next wire of a chain alone in turn.
    const root0 = (/** @type {{ x: number, y: number }} */ e) => find(Ops.key(e.x, e.y));
    const freed = new Set(), gone = new Set();
    const hangs = (/** @type {{ x: number, y: number }} */ e) => (was.has(before(Ops.key(e.x, e.y))) || freed.has(root0(e))) && count.get(root0(e)) === 1;
    for (let again = true; again;) {
      again = false;
      for (const w of Ops.whole(proj)) {
        if (gone.has(w) || !(hangs(w.a) || hangs(w.b))) continue;
        gone.add(w); again = true;
        for (const e of [w.a, w.b]) { const r = root0(e); count.set(r, (count.get(r) || 1) - 1); freed.add(r); }
      }
    }
    if (gone.size) proj.wires = proj.wires.filter((/** @type {any} */ w) => !gone.has(w));
    return n;
  }

  /**
   * Copy parts. Each copy is seated where it touches nothing, drawn one grid step down and right of its
   * original on the sheet, and wires that ran between two of the originals' pins are copied between the copies.
   * @param {any} proj @param {Iterable<string>} ids @param {number} [step] how many offsets from the originals (a second paste lands further on)
   * @returns {string[]} the copies' ids
   */
  function duplicate(proj, ids, step) {
    const off = 2 * GRID * Math.max(1, Math.min(50, Math.floor(Number(step) || 1)));
    const want = new Set(ids), P = parts();
    const room = Math.max(0, MOST.parts - ((proj && proj.parts) || []).length);
    const originals = ((proj && proj.parts) || []).filter((/** @type {any} */ q) => q && want.has(q.id) && placeable(q.type)).slice(0, room);
    /** @type {Map<string, { x: number, y: number }>} an original's pin point -> the copy's */
    const moved = new Map();
    const made = [];
    for (const src of originals) {
      const copy = JSON.parse(JSON.stringify(src));
      copy.id = nextId(proj, src.type);
      const seat = seatFor(proj, src.type, copy.props);
      copy.x = seat.x; copy.y = seat.y; copy.rot = 0;
      delete copy.flipX; delete copy.flipY;                    // the seat was found for the part as it is drawn unturned
      const at = Model.posOf(src);
      if (at) copy.sch = Object.assign({}, at, { x: at.x + off, y: at.y + off }); else delete copy.sch;
      proj.parts.push(copy);
      made.push(copy.id);
      const d = P.T[src.type];
      let pins = [];
      try { pins = (d && d.pins && d.pins(src)) || []; } catch (err) { pins = []; }
      let mine = [];
      try { mine = (d && d.pins && d.pins(copy)) || []; } catch (err) { mine = []; }
      for (const pin of pins) {
        const twin = mine.find((/** @type {any} */ m) => m.name === pin.name);
        if (!twin) continue;
        const a = P.pinWorld(src, pin), b = P.pinWorld(copy, twin);
        moved.set(Ops.key(a.x, a.y), { x: b.x, y: b.y });
      }
    }
    if (made.length > 1) {
      const taken = new Set(Ops.whole(proj).map((w) => w.id));
      for (const w of Ops.whole(proj).slice()) {
        const a = moved.get(Ops.key(w.a.x, w.a.y)), b = moved.get(Ops.key(w.b.x, w.b.y));
        if (!a || !b) continue;
        if (proj.wires.length >= MOST.wires) break;
        let n = 1;
        while (taken.has('w' + n)) n++;
        taken.add('w' + n);
        proj.wires.push({ id: 'w' + n, a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, pts: a.x !== b.x && a.y !== b.y ? [{ x: b.x, y: a.y }] : [], color: w.color });
      }
    }
    return made;
  }

  const api = { MOST: MOST, placeable: placeable, isolated: isolated, seatFor: seatFor, nextId: nextId, addPart: addPart, removeParts: removeParts, duplicate: duplicate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SchEditParts = api;
})(typeof window !== 'undefined' ? window : globalThis);
