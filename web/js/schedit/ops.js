/* Schematic editing, connections: joining and separating pins from the schematic view.
 *
 * There is one circuit. The breadboard view decides what is connected from where things are: two pins are one
 * node when they sit on the same point, share a breadboard strip, or have a wire end on each. So a connection
 * made in the schematic is an ordinary project wire whose two ends are exactly on the two pins; it shows in the
 * breadboard view as a wire, runs in the simulator like any other, and a wire drawn in the breadboard view shows
 * in the schematic as it always has. Nothing here keeps a second list of connections.
 *
 * A schematic pin is named by its symbol (the part's id) and its terminal name. A terminal can stand for several
 * of the part's pins that are joined inside it (both ends of a button's leg, a board's ground pins).
 *
 * These functions only read and write the project they are given; the page side is js/schedit/wire.js. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const parts = () => root.Parts;
  const key = (/** @type {number} */ x, /** @type {number} */ y) => Math.round(x) + ',' + Math.round(y);
  const strip = (/** @type {any} */ n) => String(n).replace(/\.[lr]$/i, '') || String(n);

  /** The project's wires that have both ends; a damaged one is passed over, never thrown on. @param {any} proj @returns {any[]} */
  const whole = (proj) => ((proj && Array.isArray(proj.wires) && proj.wires) || []).filter((/** @type {any} */ w) => w && w.a && w.b);

  /** @param {any} proj @param {string} id */
  const partOf = (proj, id) => ((proj && proj.parts) || []).find((/** @type {any} */ p) => p.id === id) || null;

  /** The part's own pins behind a schematic terminal name, first the one a new wire lands on.
   * @param {any} part @param {string} term @returns {string[]} */
  function pinsOf(part, term) {
    const P = parts(), d = part && P.T[part.type];
    if (!d || !d.pins) return [];
    let pins = [], groups = [];
    try { pins = d.pins(part) || []; } catch (err) { return []; }
    try { groups = d.groups ? d.groups(part) || [] : []; } catch (err) { groups = []; }
    for (const g of groups) if (g && g.length && (g[0] === term || strip(g[0]) === term)) return g.slice();
    if (pins.some((/** @type {any} */ p) => p.name === term)) return [term];
    // A board draws its ground pins as one terminal (GND for GND.1, GND.2 …).
    const family = pins.filter((/** @type {any} */ p) => String(p.name).indexOf(term + '.') === 0).map((/** @type {any} */ p) => p.name);
    return family;
  }

  /** Where a part's pin is in the breadboard view. @param {any} part @param {string} pinName @returns {{ x: number, y: number } | null} */
  function pinPoint(part, pinName) {
    const P = parts(), d = part && P.T[part.type];
    if (!d || !d.pins) return null;
    let pins = [];
    try { pins = d.pins(part) || []; } catch (err) { return null; }
    const pin = pins.find((/** @type {any} */ p) => p.name === pinName);
    if (!pin) return null;
    const w = P.pinWorld(part, pin);
    return { x: w.x, y: w.y };
  }

  /** @param {any} proj @param {{ pid: string, pin: string }} at @returns {{ x: number, y: number } | null} */
  function pointOf(proj, at) {
    const part = partOf(proj, at.pid);
    const names = pinsOf(part, at.pin);
    return names.length ? pinPoint(part, names[0]) : null;
  }
  /** Every point of a schematic pin. @param {any} proj @param {{ pid: string, pin: string }} at @returns {Set<string>} */
  function pointsOf(proj, at) {
    const part = partOf(proj, at.pid), out = new Set();
    for (const n of pinsOf(part, at.pin)) { const p = pinPoint(part, n); if (p) out.add(key(p.x, p.y)); }
    return out;
  }

  /** @param {any} model the schematic's layout @param {{ pid: string, pin: string }} at */
  function termOf(model, at) {
    const sym = ((model && model.symbols) || []).find((/** @type {any} */ s) => s.id === at.pid);
    return sym ? sym.terms.find((/** @type {any} */ t) => t.name === at.pin) || null : null;
  }

  /**
   * May a wire be drawn between these two schematic pins?
   * @param {any} proj @param {any} model the schematic's layout (it knows each pin's net)
   * @param {{ pid: string, pin: string }} a @param {{ pid: string, pin: string }} b
   * @returns {{ ok: boolean, why: string }}
   */
  function canConnect(proj, model, a, b) {
    if (!a || !b) return { ok: false, why: 'Pick two pins.' };
    if (a.pid === b.pid && a.pin === b.pin) return { ok: false, why: 'That is the pin the wire starts from.' };
    const ta = termOf(model, a), tb = termOf(model, b);
    if (!ta || !tb) return { ok: false, why: 'That pin is not on the sheet.' };
    const pa = pointOf(proj, a), pb = pointOf(proj, b);
    if (!pa || !pb) return { ok: false, why: 'That pin cannot take a wire.' };
    if (ta.net !== undefined && ta.net === tb.net) return { ok: false, why: 'Those pins are already connected.' };
    if (key(pa.x, pa.y) === key(pb.x, pb.y)) return { ok: false, why: 'Those pins already touch in the breadboard view.' };
    return { ok: true, why: '' };
  }

  /** The colour the breadboard editor would pick for a wire between pins of these names. @param {any} proj @param {string} a @param {string} b */
  function colorFor(proj, a, b) {
    const n = (a + ' ' + b).toUpperCase();
    if (/GND|VSS|(^|\s)-(\s|$)/.test(n)) return 'black';
    if (/3V3|5V|VIN|VCC|VDD|V\+|(^|\s)\+(\s|$)/.test(n)) return 'red';
    const pal = ['green', 'blue', 'yellow', 'orange', 'purple', 'white', 'brown', 'gray'];
    return pal[((proj.wires || []).length) % pal.length];
  }

  /**
   * Join two schematic pins with a project wire. The wire's ends are on the pins, with one corner in the
   * breadboard view when they are not in line. The caller has asked canConnect() first.
   * @param {any} proj @param {{ pid: string, pin: string }} a @param {{ pid: string, pin: string }} b
   * @returns {any | null} the new wire
   */
  function connect(proj, a, b) {
    const pa = pointOf(proj, a), pb = pointOf(proj, b);
    if (!pa || !pb || key(pa.x, pa.y) === key(pb.x, pb.y)) return null;
    if (!Array.isArray(proj.wires)) proj.wires = [];
    const taken = new Set(proj.wires.map((/** @type {any} */ w) => w && w.id));
    let n = 1;
    while (taken.has('w' + n)) n++;
    const pts = pa.x !== pb.x && pa.y !== pb.y ? [{ x: pb.x, y: pa.y }] : [];
    const wire = { id: 'w' + n, a: { x: pa.x, y: pa.y }, b: { x: pb.x, y: pb.y }, pts: pts, color: colorFor(proj, a.pin, b.pin) };
    proj.wires.push(wire);
    return wire;
  }

  /** The wires that reach this schematic pin: an end on the pin itself, or in the breadboard strip the pin sits in.
   * @param {any} proj @param {{ pid: string, pin: string }} at @returns {any[]} */
  function wiresAt(proj, at) {
    const find = nodes(proj, false), mine = new Set([...pointsOf(proj, at)].map(find));
    return whole(proj).filter((/** @type {any} */ w) => mine.has(find(key(w.a.x, w.a.y))) || mine.has(find(key(w.b.x, w.b.y))));
  }

  /** Take every wire off a schematic pin. @param {any} proj @param {{ pid: string, pin: string }} at @returns {number} how many wires were removed */
  function disconnectPin(proj, at) {
    const gone = new Set(wiresAt(proj, at).map((w) => w.id));
    if (!gone.size) return 0;
    proj.wires = proj.wires.filter((/** @type {any} */ w) => !gone.has(w.id));
    return gone.size;
  }

  /** Which points of the breadboard view are one node: part pins joined inside a part (breadboard strips, a
   * button's legs) and, unless wires is false, the two ends of every wire.
   * @param {any} proj @param {boolean} [wires] @returns {(k: string) => string} the node of a point */
  function nodes(proj, wires) {
    const P = parts(), up = new Map();
    /** @param {string} k @returns {string} */
    const find = (k) => { let r = k; while (up.has(r) && up.get(r) !== r) r = up.get(r); if (!up.has(r)) up.set(r, r); let c = k; while (c !== r) { const n = up.get(c) || r; up.set(c, r); c = n; } return r; };
    const join = (/** @type {string} */ x, /** @type {string} */ y) => { const rx = find(x), ry = find(y); if (rx !== ry) up.set(rx, ry); };
    for (const part of (proj && proj.parts) || []) {
      const d = P.T[part.type];
      if (!d || !d.pins) continue;
      let pins = [], groups = [];
      try { pins = d.pins(part) || []; } catch (err) { continue; }
      try { groups = d.groups ? d.groups(part) || [] : []; } catch (err) { groups = []; }
      const at = new Map();
      for (const pin of pins) { const w = P.pinWorld(part, pin); at.set(pin.name, key(w.x, w.y)); find(key(w.x, w.y)); }
      for (const g of groups) for (let i = 1; i < g.length; i++) if (at.has(g[0]) && at.has(g[i])) join(at.get(g[0]), at.get(g[i]));
    }
    if (wires !== false) for (const w of whole(proj)) join(key(w.a.x, w.a.y), key(w.b.x, w.b.y));
    return find;
  }

  /** The schematic pins on a net. @param {any} model the schematic's layout @param {number} net */
  function netPins(model, net) {
    const out = [];
    for (const sym of (model && model.symbols) || []) for (const t of sym.terms) if (t.net === net) out.push({ pid: sym.id, pin: t.name });
    return out;
  }

  /** The project wires that make up a net of the schematic: every wire reachable from the net's pins.
   * @param {any} proj @param {any} model the schematic's layout @param {number} net @returns {any[]} */
  function netWires(proj, model, net) {
    const find = nodes(proj), mine = new Set();
    for (const at of netPins(model, net)) for (const k of pointsOf(proj, at)) mine.add(find(k));
    return whole(proj).filter((/** @type {any} */ w) => mine.has(find(key(w.a.x, w.a.y))));
  }

  /**
   * Remove a net's wires. Pins that also share a breadboard strip, or touch, stay connected: that joint is made
   * in the breadboard view and is reported back so the page can say so.
   * @param {any} proj @param {any} model the schematic's layout before the change @param {number} net
   * @returns {{ removed: number, stillJoined: boolean }}
   */
  function deleteNet(proj, model, net) {
    const gone = new Set(netWires(proj, model, net).map((w) => w.id));
    if (gone.size) proj.wires = proj.wires.filter((/** @type {any} */ w) => !gone.has(w.id));
    const find = nodes(proj), seen = new Set();
    let stillJoined = false;
    for (const at of netPins(model, net)) {
      const roots = new Set([...pointsOf(proj, at)].map(find));
      for (const r of roots) if (seen.has(r)) stillJoined = true;
      for (const r of roots) seen.add(r);
    }
    return { removed: gone.size, stillJoined: stillJoined };
  }

  /**
   * Wires that lead nowhere: one end is on the circuit, and past it there is no pin of any part. A jumper left
   * in an empty breadboard row when its part was removed is one; so is every wire of a chain hanging off it.
   * Each group is one loose branch: `at` is the point of the pin it hangs from (a pin in the same row first, else
   * any pin it is connected to), or null when nothing it touches has a pin at all (`adrift`).
   * @param {any} proj @returns {{ wires: any[], at: { x: number, y: number } | null, adrift: boolean }[]}
   */
  function loose(proj) {
    const P = parts(), find = nodes(proj, false), all = nodes(proj);
    /** @type {Map<string, { x: number, y: number }>} */ const pinAt = new Map(), pinNear = new Map();
    for (const part of (proj && proj.parts) || []) {
      const d = part && part.type !== 'breadboard' && P.T[part.type];
      if (!d || !d.pins) continue;
      let pins = [];
      try { pins = d.pins(part) || []; } catch (err) { continue; }
      for (const pin of pins) {
        const w = P.pinWorld(part, pin), k = key(w.x, w.y), here = { x: w.x, y: w.y };
        if (!pinAt.has(find(k))) pinAt.set(find(k), here);
        if (!pinNear.has(all(k))) pinNear.set(all(k), here);
      }
    }
    const edges = whole(proj).map((/** @type {any} */ w) => ({ w: w, a: find(key(w.a.x, w.a.y)), b: find(key(w.b.x, w.b.y)), loose: false })).filter((e) => e.a !== e.b);
    /** @type {Map<string, any[]>} */ const by = new Map();
    /** @type {Map<string, number>} */ const deg = new Map();
    for (const e of edges) for (const r of [e.a, e.b]) { if (!by.has(r)) by.set(r, []); /** @type {any[]} */ (by.get(r)).push(e); deg.set(r, (deg.get(r) || 0) + 1); }
    // A place with no pin and one wire is a dead end: that wire is loose, which may make the place at its other end a dead end too.
    const dead = (/** @type {string} */ r) => !pinAt.has(r) && deg.get(r) === 1;
    const todo = [...by.keys()].filter(dead);
    while (todo.length) {
      const r = /** @type {string} */ (todo.pop());
      if (!dead(r)) continue;
      const e = /** @type {any[]} */ (by.get(r)).find((x) => !x.loose);
      if (!e) continue;
      e.loose = true;
      for (const q of [e.a, e.b]) { deg.set(q, (deg.get(q) || 1) - 1); if (dead(q)) todo.push(q); }
    }
    // Loose wires that meet at a place with nothing else on it are one branch.
    const out = [], seen = new Set();
    const empty = (/** @type {string} */ r) => !pinAt.has(r) && !deg.get(r);
    for (const first of edges) {
      if (!first.loose || seen.has(first)) continue;
      const group = [], stack = [first];
      /** @type {string | null} */ let hold = null;
      seen.add(first);
      while (stack.length) {
        const e = /** @type {any} */ (stack.pop());
        group.push(e.w);
        for (const r of [e.a, e.b]) {
          if (!empty(r)) { hold = r; continue; }
          for (const n of /** @type {any[]} */ (by.get(r))) if (n.loose && !seen.has(n)) { seen.add(n); stack.push(n); }
        }
      }
      const at = hold === null ? null : pinAt.get(hold) || pinNear.get(all(hold)) || null;
      out.push({ wires: group, at: at ? { x: at.x, y: at.y } : null, adrift: hold === null });
    }
    return out;
  }
  /** Remove the loose branch a wire belongs to. @param {any} proj @param {any} wire the wire itself, or its id @returns {number} how many wires were removed */
  function removeLoose(proj, wire) {
    const mine = wire && typeof wire === 'object' ? (/** @type {any} */ w) => w === wire : (/** @type {any} */ w) => String(w.id) === String(wire);   // ids in a file may be numbers, or repeated
    const branch = loose(proj).find((b) => b.wires.some(mine));
    if (!branch) return 0;
    const gone = new Set(branch.wires);
    proj.wires = proj.wires.filter((/** @type {any} */ w) => !gone.has(w));
    return gone.size;
  }

  const api = { loose: loose, removeLoose: removeLoose, key: key, nodes: nodes, whole: whole, partOf: partOf, pinsOf: pinsOf, pointOf: pointOf, canConnect: canConnect, connect: connect, colorFor: colorFor, wiresAt: wiresAt, disconnectPin: disconnectPin, netPins: netPins, netWires: netWires, deleteNet: deleteNet };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SchEditOps = api;
})(typeof window !== 'undefined' ? window : globalThis);
