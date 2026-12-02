/* Assemble and Solder: the rules of the exercise, with no drawing in them. What can be placed,
 * which way round, which pads belong to it, and when the board counts as finished. The 3D view
 * asks this model before it shows anything, so a joint is never drawn that the model did not accept. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Lab3D = root.Lab3D || (root.Lab3D = {});

  /** Parts that only fit one way round, and why. @type {Record<string, string>} */
  const POLAR = {
    led: 'An LED only conducts one way: its cathode mark has to match the footprint.',
    qfn: 'The pin-1 dot on the chip has to match the dot on the footprint.',
    soic: 'The pin-1 dot on the chip has to match the dot on the footprint.',
    sot223: 'The wide tab has to sit on the wide pad.',
    usb: 'The connector opening has to face off the edge of the board.',
    module: 'The antenna end has to point away from the USB connector.',
  };
  /** @type {Record<string, string>} */
  const NAMES = { passive: 'Passives', crystal: 'Crystal', shield: 'RF shield', led: 'LED' };
  const DROP_MM = 3;      // how far from a footprint a drop may land and still count
  const HEADER_RUNS = 4;  // each header row is soldered in this many runs

  /**
   * @typedef {{ x: number, z: number, pins?: string[] }} Pad
   * @typedef {{ id: string, kind: string, title: string, x: number, z: number, w: number, d: number, polar: boolean, needs: string | null, pads: Pad[], startRot: number }} Item
   */

  /** Everything that gets placed on this board, with its pads. @param {Lab.Board3DSchema} s @returns {Item[]} */
  function items(s) {
    /** @type {Item[]} */
    const out = [];
    const parts = s.components.filter((c) => c.kind !== 'antenna' && c.kind !== 'pad');   // the antenna is part of the module; bare pads carry no part
    parts.forEach((c, i) => {
      const n = Math.max(1, c.count || 1), span = (n - 1) * (c.gap || 0), alongZ = c.axis === 'z';
      const w = c.w + (alongZ ? 0 : span), d = c.d + (alongZ ? span : 0);
      const cx = c.x + (alongZ ? 0 : span / 2), cz = c.z + (alongZ ? span / 2 : 0);
      /** @type {Pad[]} */
      let pads;
      if (c.kind === 'module') pads = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map((q) => ({ x: cx + q[0] * (w / 2 - 0.6), z: cz + q[1] * (d / 2 + 0.5) }));
      else if (w >= d) pads = [{ x: cx - w / 2 - 0.5, z: cz }, { x: cx + w / 2 + 0.5, z: cz }];
      else pads = [{ x: cx, z: cz - d / 2 - 0.5 }, { x: cx, z: cz + d / 2 + 0.5 }];
      // A part that sits on another (the shield on the module) cannot go down before it.
      const under = (c.y || 0) > 0 ? parts.find((q) => q !== c && (q.y || 0) === 0 && Math.abs(q.x - c.x) < q.w / 2 && Math.abs(q.z - c.z) < q.d / 2) : null;
      const title = c.callout ? c.callout.title : c.label ? c.label : (c.kind === 'passive' ? (c.color === 'cap' ? 'Capacitors' : 'Resistors') + (n > 1 ? ' (' + n + ')' : '') : NAMES[c.kind] || c.id);
      out.push({ id: c.id, kind: c.kind, title: title, x: cx, z: cz, w: w, d: d, polar: !!POLAR[c.kind], needs: under ? under.id : null, pads: pads, startRot: [90, 180, 0, 270][i % 4] });
    });
    s.headers.forEach((h, i) => {
      const len = (h.pins.length - 1) * h.pitch, per = Math.ceil(h.pins.length / HEADER_RUNS);
      /** @type {Pad[]} */
      const pads = [];
      for (let k = 0; k < h.pins.length; k += per) {
        const run = h.pins.slice(k, k + per);
        pads.push({ x: h.x0 + (k + (run.length - 1) / 2) * h.pitch, z: h.z, pins: run });
      }
      out.push({ id: 'header-' + h.id, kind: 'header', title: 'Pin header, ' + h.id + ' row (' + h.pins.length + ' pins)', x: h.x0 + len / 2, z: h.z, w: len + h.pitch, d: h.pitch, polar: false, needs: null, pads: pads, startRot: i % 2 ? 0 : 180 });
    });
    return out;
  }

  /** @param {Item} item @param {number} rot degrees */
  function fits(item, rot) { const r = ((rot % 360) + 360) % 360; return item.polar ? r === 0 : r % 180 === 0; }

  /** @param {Lab.Board3DSchema} s */
  function create(s) {
    const list = items(s);
    /** @type {Map<string, { placed: boolean, rot: number, soldered: boolean[] }>} */
    const state = new Map();
    let picked = /** @type {string | null} */ (null), mistakes = 0, qcPassed = false;
    const reset = () => { state.clear(); for (const it of list) state.set(it.id, { placed: false, rot: it.startRot, soldered: it.pads.map(() => false) }); picked = null; mistakes = 0; qcPassed = false; };
    reset();
    const get = (/** @type {string} */ id) => list.find((it) => it.id === id) || null;
    const st = (/** @type {string} */ id) => /** @type {{ placed: boolean, rot: number, soldered: boolean[] }} */ (state.get(id));
    /** @param {string} reason */
    const no = (reason) => { mistakes++; return { ok: false, reason: reason }; };

    /** @param {string} id */
    function place(id) {
      const it = get(id);
      if (!it) return { ok: false, reason: 'There is no such part.' };
      const s0 = st(id);
      if (s0.placed) return { ok: false, reason: it.title + ' is already on the board.' };
      if (it.needs && !st(it.needs).placed) return no(it.title + ' sits on top of the ' + /** @type {Item} */ (get(it.needs)).title + '. Place that first.');
      if (!fits(it, s0.rot)) return no(it.polar ? POLAR[it.kind] + ' Rotate it and try again.' : it.title + ' lies along its footprint. Rotate it a quarter turn.');
      s0.placed = true;
      if (picked === id) picked = null;
      return { ok: true, reason: it.title + ' is in place. Now solder its ' + it.pads.length + ' pads.' };
    }

    return {
      items: list,
      /** @param {string} id */
      item: get,
      /** @param {string} id */
      stateOf: (id) => { const v = st(id); return v ? { placed: v.placed, rot: v.rot, soldered: v.soldered.slice() } : null; },
      picked: () => picked,
      /** @param {string | null} id */
      pick(id) { const it = id ? get(id) : null; picked = it && !st(it.id).placed ? it.id : null; return picked; },
      /** Turn the picked part a quarter turn. */
      rotate() { if (!picked) return null; const v = st(picked); v.rot = (v.rot + 90) % 360; return v.rot; },
      /** Place the picked part on its own footprint. */
      placePicked() { return picked ? place(picked) : { ok: false, reason: 'Pick a part from the tray first.' }; },
      /** Drop the picked part at a point on the board. @param {number} x @param {number} z */
      dropAt(x, z) {
        if (!picked) return { ok: false, reason: 'Pick a part from the tray first.' };
        const mine = /** @type {Item} */ (get(picked));
        const over = (/** @type {Item} */ it, /** @type {number} */ slack) => Math.abs(x - it.x) <= it.w / 2 + slack && Math.abs(z - it.z) <= it.d / 2 + slack;
        // Squarely on a footprint decides it. The tolerance only helps a drop that is on no footprint at all.
        if (over(mine, 0)) return place(mine.id);
        const other = list.find((it) => it.id !== mine.id && !st(it.id).placed && over(it, 0));
        if (!other && over(mine, DROP_MM)) return place(mine.id);
        return no(other ? 'That footprint is for the ' + other.title + '. The ' + mine.title + ' goes on the outlined footprint.' : 'The ' + mine.title + ' goes on the outlined footprint.');
      },
      /** One pad of one part is heated long enough. @param {string} id @param {number} pad */
      solder(id, pad) {
        const it = get(id);
        if (!it || pad < 0 || pad >= it.pads.length) return { ok: false, reason: 'There is no such pad.' };
        const v = st(id);
        if (!v.placed) return no('There is nothing on that pad yet. Place the ' + it.title + ' first.');
        if (v.soldered[pad]) return { ok: false, reason: 'That joint is already made.' };
        v.soldered[pad] = true;
        return { ok: true, reason: v.soldered.every(Boolean) ? it.title + ' is fully soldered.' : 'Joint made. ' + v.soldered.filter((q) => !q).length + ' to go on this part.' };
      },
      /** Solder every remaining pad of the parts that are already placed. Returns how many joints it made. */
      solderRest() {
        let n = 0;
        for (const it of list) { const v = st(it.id); if (!v.placed) continue; v.soldered.forEach((done, i) => { if (!done) { v.soldered[i] = true; n++; } }); }
        return n;
      },
      progress() {
        let placed = 0, soldered = 0, pads = 0;
        for (const it of list) { const v = st(it.id); if (v.placed) placed++; pads += it.pads.length; soldered += v.soldered.filter(Boolean).length; }
        return { placed: placed, parts: list.length, soldered: soldered, pads: pads, mistakes: mistakes, done: placed === list.length && soldered === pads };
      },
      /** The checks the final test runs. Every one has to pass before power is "applied". */
      checks() {
        const p = this.progress();
        const turned = list.filter((it) => st(it.id).placed && !fits(it, st(it.id).rot)).length;
        return [
          { label: 'Every part is on the board', ok: p.placed === p.parts, detail: p.placed + ' of ' + p.parts },
          { label: 'Every polarised part is the right way round', ok: turned === 0 && p.placed === p.parts, detail: turned ? turned + ' wrong' : 'checked on placement' },
          { label: 'Every joint is soldered', ok: p.soldered === p.pads, detail: p.soldered + ' of ' + p.pads },
        ];
      },
      /** Run the final test's checks. Passing them allows power on; it is not yet a pass. */
      qc() { const checks = this.checks(); if (!checks.every((c) => c.ok)) qcPassed = false; return { ok: checks.every((c) => c.ok), checks: checks }; },
      /** Record the pass, once the power-on sequence has run. Refused unless every check still passes. */
      passQc() { qcPassed = this.checks().every((c) => c.ok); return qcPassed; },
      qcState() { return qcPassed ? 'passed' : (this.progress().done ? 'ready' : 'locked'); },
      reset: reset,
    };
  }

  const api = { items: items, create: create, fits: fits, POLAR: POLAR, DROP_MM: DROP_MM, HEADER_RUNS: HEADER_RUNS };
  Lab3D.assembly = api;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
