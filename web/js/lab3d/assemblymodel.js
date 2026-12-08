/* Assemble and Solder: the rules of the exercise, with no drawing in them. What is in the kit,
 * the order a kit is built in, which way round each part goes, which pads belong to it, and when
 * the board counts as finished. The 3D view asks this model before it shows anything, so a joint
 * is never drawn that the model did not accept. */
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
  const NAMES = { crystal: 'Crystal', shield: 'RF shield', led: 'LED' };
  /** What a part is for, when the board data has no callout for it. @type {Record<string, string>} */
  const ABOUT = {
    header: 'A row of pins that carries every signal and supply off the board, into a breadboard or onto jumper wires. Each pin gets its own joint.',
    crystal: 'A quartz crystal: the steady clock the chip times everything against.',
    shield: 'A metal can that keeps radio noise in and interference out.',
  };
  const DROP_MM = 3;        // how far from a footprint a drop may land and still count
  const TRAY_GAP = 3;       // clear space around each part in the tray, millimetres
  const HEADER_LIE = 12.5;  // depth a pin header takes when it lies on its side: 11.4 mm pins and the plastic strip

  /**
   * @typedef {{ x: number, z: number, pins?: string[] }} Pad
   * @typedef {{ id: string, kind: string, title: string, about: string, x: number, z: number, w: number, d: number, h: number, polar: boolean, needs: string | null, pads: Pad[], startRot: number }} Item
   */

  /**
   * The small passives are on the board before the kit is opened, as on a real kit: nobody hand-solders
   * 0402 capacitors to learn a board. @param {Lab.Board3DSchema} s @returns {string[]} their component ids
   */
  function prefitted(s) { return s.components.filter((c) => c.kind === 'passive').map((c) => c.id); }

  /**
   * The kit, in the order it is built: lowest parts first, so the board lies flat while each one is
   * soldered, and the pin headers last. @param {Lab.Board3DSchema} s @returns {Item[]}
   */
  function items(s) {
    /** @type {Item[]} */
    const out = [];
    const parts = s.components.filter((c) => c.kind !== 'antenna' && c.kind !== 'pad' && c.kind !== 'passive');   // the antenna is part of the module; bare pads carry no part
    parts.forEach((c, i) => {
      const cx = c.x, cz = c.z, w = c.w, d = c.d;
      /** @type {Pad[]} */
      let pads;
      if (c.kind === 'module') pads = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map((q) => ({ x: cx + q[0] * (w / 2 - 0.6), z: cz + q[1] * (d / 2 + 0.5) }));
      else if (w >= d) pads = [{ x: cx - w / 2 - 0.5, z: cz }, { x: cx + w / 2 + 0.5, z: cz }];
      else pads = [{ x: cx, z: cz - d / 2 - 0.5 }, { x: cx, z: cz + d / 2 + 0.5 }];
      // A part that sits on another (the shield on the module) cannot go down before it.
      const under = (c.y || 0) > 0 ? parts.find((q) => q !== c && (q.y || 0) === 0 && Math.abs(q.x - c.x) < q.w / 2 && Math.abs(q.z - c.z) < q.d / 2) : null;
      const title = c.callout ? c.callout.title : c.label ? c.label : NAMES[c.kind] || c.id;
      out.push({
        id: c.id, kind: c.kind, title: title, about: c.callout ? c.callout.body : ABOUT[c.kind] || '',
        x: cx, z: cz, w: w, d: d, h: (c.y || 0) + c.h, polar: !!POLAR[c.kind], needs: under ? under.id : null, pads: pads, startRot: [90, 180, 0, 270][i % 4],
      });
    });
    // Lowest first. Equal heights keep the board's own order, USB end first.
    out.sort((a, b) => (a.h - b.h) || (a.x - b.x) || (a.z - b.z));
    s.headers.forEach((h, i) => {
      const len = (h.pins.length - 1) * h.pitch;
      out.push({
        id: 'header-' + h.id, kind: 'header', title: 'Pin header, ' + h.id + ' row (' + h.pins.length + ' pins)', about: ABOUT.header,
        x: h.x0 + len / 2, z: h.z, w: len + h.pitch, d: h.pitch, h: 99, polar: false, needs: null,
        pads: h.pins.map((name, k) => ({ x: h.x0 + k * h.pitch, z: h.z, pins: [name] })), startRot: i % 2 ? 0 : 90,
      });
    });
    return out;
  }

  /** @param {Item} item @param {number} rot degrees */
  function fits(item, rot) { const r = ((rot % 360) + 360) % 360; return item.polar ? r === 0 : r % 180 === 0; }

  /**
   * Where each part lies in the parts tray: rows packed left to right, the long pin headers at the back.
   * Millimetres, with the tray centred on the origin. @param {Item[]} list
   * @returns {{ w: number, d: number, slots: Record<string, { x: number, z: number, w: number, d: number }> }}
   */
  function trayLayout(list) {
    const sized = list.map((it) => {
      const turned = it.kind !== 'header' && it.startRot % 180 === 90;
      return { id: it.id, w: (turned ? it.d : it.w) + TRAY_GAP, d: (it.kind === 'header' ? HEADER_LIE : (turned ? it.w : it.d)) + TRAY_GAP, header: it.kind === 'header' };
    });
    // Headers first, then the rest by depth, so each row is filled with parts of a similar size.
    const order = sized.slice().sort((a, b) => (Number(b.header) - Number(a.header)) || (b.d - a.d));
    const widest = sized.reduce((m, q) => Math.max(m, q.w), 0);
    /** @param {number} width */
    function pack(width) {
      /** @type {{ id: string, x: number, z: number, w: number, d: number }[]} */
      const out = [];
      let x = 0, z = 0, rowD = 0;
      for (const q of order) {
        if (x > 0 && x + q.w > width + 1e-6) { x = 0; z += rowD; rowD = 0; }
        out.push({ id: q.id, x: x + q.w / 2, z: z + q.d / 2, w: q.w, d: q.d });
        x += q.w; rowD = Math.max(rowD, q.d);
      }
      return { placed: out, depth: z + rowD };
    }
    // Try a few tray widths and keep the one that wastes the least room, leaning hard toward a shallow tray.
    let width = widest, best = pack(widest), cost = Infinity;
    for (let cand = widest; cand <= widest * 2 + 3; cand += 1.5) {
      const got = pack(cand), c = cand * got.depth + got.depth * 90;
      if (c < cost) { cost = c; width = cand; best = got; }
    }
    const placed = best.placed, depth = best.depth;
    /** @type {Record<string, { x: number, z: number, w: number, d: number }>} */
    const slots = {};
    for (const p of placed) slots[p.id] = { x: p.x - width / 2, z: p.z - depth / 2, w: p.w - TRAY_GAP, d: p.d - TRAY_GAP };
    return { w: width, d: depth, slots: slots };
  }

  /** @param {Lab.Board3DSchema} s */
  function create(s) {
    const list = items(s);
    /** @type {Map<string, { placed: boolean, rot: number, soldered: boolean[] }>} */
    const state = new Map();
    let picked = /** @type {string | null} */ (null), mistakes = 0, hints = 0, assisted = 0, qcPassed = false;
    const reset = () => {
      state.clear();
      for (const it of list) state.set(it.id, { placed: false, rot: it.startRot, soldered: it.pads.map(() => false) });
      picked = null; mistakes = 0; hints = 0; assisted = 0; qcPassed = false;
    };
    reset();
    const get = (/** @type {string} */ id) => list.find((it) => it.id === id) || null;
    const st = (/** @type {string} */ id) => /** @type {{ placed: boolean, rot: number, soldered: boolean[] }} */ (state.get(id));
    const finished = (/** @type {Item} */ it) => { const v = st(it.id); return v.placed && v.soldered.every(Boolean); };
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
      return { ok: true, reason: it.title + ' is in place. Now solder its ' + it.pads.length + (it.kind === 'header' ? ' pins.' : ' pads.') };
    }

    /**
     * Where the build is: the first part in kit order that is not finished, and what it needs next.
     * @returns {{ index: number, total: number, phase: 'pick' | 'place' | 'solder' | 'qc' | 'done', item: Item | null, pad: number }}
     */
    function step() {
      const i = list.findIndex((it) => !finished(it));
      if (i < 0) return { index: list.length, total: list.length, phase: qcPassed ? 'done' : 'qc', item: null, pad: -1 };
      const it = list[i], v = st(it.id);
      return { index: i, total: list.length, phase: v.placed ? 'solder' : (picked === it.id ? 'place' : 'pick'), item: it, pad: v.placed ? v.soldered.indexOf(false) : -1 };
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
      /** The next joint still to make on a part, or -1. @param {string} id @param {number} [after] look past this pad first */
      nextPad(id, after) {
        const v = st(id);
        if (!v || !v.placed) return -1;
        const from = after == null ? -1 : after;
        for (let k = 1; k <= v.soldered.length; k++) { const i = (from + k) % v.soldered.length; if (!v.soldered[i]) return i; }
        return -1;
      },
      /** Solder every remaining pad of the parts that are already placed. Returns how many joints it made. */
      solderRest() {
        let n = 0;
        for (const it of list) { const v = st(it.id); if (!v.placed) continue; v.soldered.forEach((done, i) => { if (!done) { v.soldered[i] = true; n++; } }); }
        if (n) assisted++;
        return n;
      },
      step: step,
      /** Do the whole next step for the learner: place the next part the right way round and solder it. It is counted. */
      auto() {
        const now = step();
        if (!now.item) return { ok: false, reason: 'Every part is already soldered.', id: '' };
        const it = now.item, v = st(it.id);
        if (it.needs && !st(it.needs).placed) return { ok: false, reason: it.title + ' sits on top of another part that is not placed yet.', id: it.id };
        if (!v.placed) v.rot = 0;       // a part the learner placed stays the way they placed it
        v.placed = true; v.soldered = v.soldered.map(() => true);
        if (picked) picked = null;
        assisted++;
        return { ok: true, reason: it.title + ' was placed and soldered for you.', id: it.id };
      },
      /** A hint for the current step. It is counted. */
      hint() {
        const now = step();
        hints++;
        if (!now.item) return now.phase === 'qc' ? 'Everything is soldered. Run Power On QC.' : 'The board is finished.';
        const it = now.item;
        if (now.phase === 'pick') return 'Next is the ' + it.title + '. It is ringed in the tray. Low parts go on first so the board lies flat.';
        if (now.phase === 'place') {
          const v = st(it.id);
          if (!fits(it, v.rot)) return it.polar ? POLAR[it.kind] + ' Rotate it until the marks line up.' : 'Rotate the ' + it.title + ' until it lies along its outline.';
          return 'The ' + it.title + ' is the right way round. Put it on the outlined footprint.';
        }
        return 'Hold the iron on the lit pad of the ' + it.title + ' until the joint flows. ' + (it.kind === 'header' ? 'Keep holding and the iron moves along the row.' : 'Then do the next pad.');
      },
      progress() {
        let placed = 0, soldered = 0, pads = 0, complete = 0;
        for (const it of list) { const v = st(it.id); if (v.placed) placed++; pads += it.pads.length; soldered += v.soldered.filter(Boolean).length; if (finished(it)) complete++; }
        return { placed: placed, parts: list.length, soldered: soldered, pads: pads, complete: complete, mistakes: mistakes, hints: hints, assisted: assisted, done: placed === list.length && soldered === pads };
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

  const api = { items: items, prefitted: prefitted, trayLayout: trayLayout, create: create, fits: fits, POLAR: POLAR, DROP_MM: DROP_MM, HEADER_LIE: HEADER_LIE };
  Lab3D.assembly = api;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
