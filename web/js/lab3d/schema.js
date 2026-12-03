/* Board3DSchema registry and checks. A board is data (js/lab3d/boards/*.js);
 * the builder draws whatever passes validate(). Types are in js/lab/types.d.ts. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Lab3D = root.Lab3D || (root.Lab3D = {});

  const KINDS = ['module', 'shield', 'qfn', 'soic', 'sot223', 'usb', 'tact', 'led', 'passive', 'crystal', 'antenna', 'pad'];
  const PIN_KINDS = ['power', 'ground', 'gpio', 'control'];
  /** @type {Map<string, Lab.Board3DSchema>} */
  const boards = new Map();

  const num = (/** @type {unknown} */ v) => typeof v === 'number' && Number.isFinite(v);
  const str = (/** @type {unknown} */ v) => typeof v === 'string' && v.length > 0;

  /**
   * Returns every problem found. An empty list means the schema can be drawn.
   * @param {any} s
   * @returns {string[]}
   */
  function validate(s) {
    /** @type {string[]} */
    const out = [];
    if (!s || typeof s !== 'object') return ['schema is not an object'];
    if (s.id !== 'esp32' && s.id !== 'pico') out.push('id must be esp32 or pico');
    if (!str(s.title)) out.push('title is missing');
    if (!str(s.partType)) out.push('partType is missing');
    const pcb = s.pcb || {};
    for (const k of ['w', 'd', 't', 'corner']) if (!num(pcb[k]) || pcb[k] < 0) out.push('pcb.' + k + ' must be a number');
    if (num(pcb.w) && num(pcb.d) && (pcb.w <= 0 || pcb.d <= 0)) out.push('pcb size must be positive');
    if (!/^#[0-9a-f]{6}$/i.test(String(pcb.color || ''))) out.push('pcb.color must be #rrggbb');
    if (!Array.isArray(s.holes) || !Array.isArray(s.headers) || !Array.isArray(s.pins) || !Array.isArray(s.components) || !Array.isArray(s.silk)) {
      out.push('holes, headers, pins, components, and silk must be arrays');
      return out;
    }
    if (!Array.isArray(s.sources) || !s.sources.length) out.push('sources must list where the dimensions come from');
    if (typeof s.illustrativeCopper !== 'boolean') out.push('illustrativeCopper must be true or false');
    const hw = num(pcb.w) ? pcb.w / 2 : 0, hd = num(pcb.d) ? pcb.d / 2 : 0;
    /** @type {Set<string>} */
    const pinNames = new Set();
    for (const p of s.pins) {
      if (!p || !str(p.name)) { out.push('a pin has no name'); continue; }
      if (pinNames.has(p.name)) out.push('pin ' + p.name + ' is listed twice');
      pinNames.add(p.name);
      if (PIN_KINDS.indexOf(p.kind) < 0) out.push('pin ' + p.name + ' has an unknown kind');
      if (!(p.gpio === null || (Number.isInteger(p.gpio) && p.gpio >= 0))) out.push('pin ' + p.name + ' gpio must be null or a whole number');
      if (!Array.isArray(p.roles) || typeof p.note !== 'string') out.push('pin ' + p.name + ' needs roles and a note');
    }
    /** @type {Set<string>} */
    const onHeader = new Set();
    for (const h of s.headers) {
      if (!h || !str(h.id) || !num(h.x0) || !num(h.z) || !num(h.pitch) || h.pitch <= 0 || !Array.isArray(h.pins)) { out.push('a header row is malformed'); continue; }
      const last = h.x0 + (h.pins.length - 1) * h.pitch;
      if (Math.abs(h.x0) > hw || Math.abs(last) > hw || Math.abs(h.z) > hd) out.push('header ' + h.id + ' runs off the board');
      for (const name of h.pins) {
        if (!pinNames.has(name)) out.push('header ' + h.id + ' names pin ' + name + ', which has no entry in pins');
        if (onHeader.has(name)) out.push('pin ' + name + ' is on two header positions');
        onHeader.add(name);
      }
    }
    for (const name of pinNames) if (!onHeader.has(name)) out.push('pin ' + name + ' is not on any header');
    /** @type {Set<string>} */
    const ids = new Set();
    for (const c of s.components) {
      if (!c || !str(c.id)) { out.push('a component has no id'); continue; }
      if (ids.has(c.id)) out.push('component ' + c.id + ' is listed twice');
      ids.add(c.id);
      if (KINDS.indexOf(c.kind) < 0) out.push('component ' + c.id + ' has an unknown kind');
      for (const k of ['x', 'z', 'w', 'd', 'h']) if (!num(c[k])) out.push('component ' + c.id + '.' + k + ' must be a number');
      if (c.litBy && !pinNames.has(c.litBy)) out.push('component ' + c.id + ' is lit by unknown pin ' + c.litBy);
      if (c.litByState && (c.kind !== 'led' || c.litBy || c.litWhenRunning)) out.push('component ' + c.id + ' mixes litByState with another LED source');
      if (c.callout) {
        if (!str(c.callout.title) || !str(c.callout.body)) out.push('component ' + c.id + ' callout needs a title and body');
        if (c.callout.ask !== undefined && !str(c.callout.ask)) out.push('component ' + c.id + ' callout.ask must be text');
        for (const name of c.callout.pins || []) if (!pinNames.has(name)) out.push('component ' + c.id + ' callout names unknown pin ' + name);
      }
    }
    if (!str(s.copperTarget) || !ids.has(s.copperTarget)) out.push('copperTarget must name a component');
    for (const h of s.holes) if (!h || !num(h.x) || !num(h.z) || !num(h.r) || h.r <= 0) out.push('a mounting hole is malformed');
    for (const t of s.silk) if (!t || !str(t.text) || !num(t.x) || !num(t.z) || !num(t.size)) out.push('a silk label is malformed');
    if (s.bottom !== undefined) {
      const b = s.bottom;
      if (!b || typeof b !== 'object') out.push('bottom must be an object');
      else {
        if ((b.silk !== undefined && !Array.isArray(b.silk)) || (b.pads !== undefined && !Array.isArray(b.pads))) out.push('bottom.silk and bottom.pads must be arrays');
        else for (const t of b.silk || []) if (!t || !str(t.text) || !num(t.x) || !num(t.z) || !num(t.size)) out.push('an underside silk label is malformed');
        if (Array.isArray(b.pads)) for (const t of b.pads) if (!t || !num(t.x) || !num(t.z) || !num(t.r) || t.r <= 0 || (t.label !== undefined && !str(t.label))) out.push('an underside pad is malformed');
      }
    }
    return out;
  }

  /** World position of every header pin, in header order. @param {Lab.Board3DSchema} s */
  function pinPositions(s) {
    /** @type {{ name: string, row: string, index: number, x: number, z: number, info: Lab.PinInfo }[]} */
    const out = [];
    const byName = new Map(s.pins.map((p) => [p.name, p]));
    for (const h of s.headers) {
      h.pins.forEach((name, i) => {
        const info = byName.get(name);
        if (info) out.push({ name: name, row: h.id, index: i, x: h.x0 + i * h.pitch, z: h.z, info: info });
      });
    }
    return out;
  }

  /**
   * The board as it sits on the workbench: header pins fitted, and the two rows at the spacing
   * the lab part uses, so every pin lands on the hole the 2D editor and the solver use.
   * @param {Lab.Board3DSchema} s
   * @param {number} rowSpacing millimetres between the two header rows
   * @returns {Lab.Board3DSchema}
   */
  function seated(s, rowSpacing) {
    const half = rowSpacing / 2;
    return Object.assign({}, s, {
      pcb: Object.assign({}, s.pcb, { headerPins: true }),
      headers: s.headers.map((h) => Object.assign({}, h, { z: h.z < 0 ? -half : half })),
    });
  }

  /** @param {Lab.Board3DSchema} s */
  function register(s) {
    const problems = validate(s);
    if (problems.length) {
      if (root.LabDiag) root.LabDiag.log('webgl', 'Board schema ' + String(s && s.id) + ' was rejected.', problems, 'error');
      return false;
    }
    boards.set(s.id, s);
    return true;
  }

  const api = {
    validate: validate, pinPositions: pinPositions, register: register, seated: seated, KINDS: KINDS,
    /** @param {string} id */
    get: (id) => boards.get(id) || null,
    list: () => Array.from(boards.values()),
  };
  Lab3D.schema = api;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
