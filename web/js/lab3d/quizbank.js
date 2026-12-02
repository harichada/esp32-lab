/* Find the Part: rounds built from a Board3DSchema and nothing else. A part's scenario is its
 * callout.ask; what it "really is" (shown after a wrong click) is its callout title and body.
 * Pin scenarios are rules over the schema's own pin kinds, roles, and notes. Pure functions. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Lab3D = root.Lab3D || (root.Lab3D = {});

  /**
   * @typedef {{ kind: 'pin' | 'component', id: string }} Target
   * @typedef {{ id: string, prompt: string, accept: Target[], about: 'pin' | 'component' }} Round
   */

  /** Pin scenarios. Each applies to a board only if at least one of its pins matches. @type {{ id: string, prompt: string, match: (p: Lab.PinInfo) => boolean }[]} */
  const PIN_RULES = [
    { id: 'pin-ground', prompt: 'Every circuit needs a common return path. Click a ground pin.', match: (p) => p.kind === 'ground' },
    { id: 'pin-3v3', prompt: 'A 3.3 V sensor needs power. Click the regulated 3.3 V pin.', match: (p) => p.name === '3V3' },
    { id: 'pin-reset', prompt: 'You want to add an external reset button. Click the pin that resets the chip when it is pulled low.', match: (p) => p.kind === 'control' && /resets/i.test(p.note) },
    { id: 'pin-input-only', prompt: 'An LED on one of these pins will never light, because the pin can only read. Click an input-only pin.', match: (p) => p.roles.indexOf('Input only') >= 0 },
    { id: 'pin-strapping', prompt: 'A part wired to this pin can stop the board from booting, because the pin is sampled at reset. Click a strapping pin.', match: (p) => p.roles.indexOf('Strapping') >= 0 },
    { id: 'pin-adc1', prompt: 'A sensor must be read with analogRead while Wi-Fi is running. Click a pin on the ADC that the radio does not share.', match: (p) => p.roles.some((r) => /^ADC1 ch/.test(r)) },
    { id: 'pin-adc', prompt: 'A potentiometer wiper needs an analog input. Click a pin that can read an analog voltage.', match: (p) => p.roles.some((r) => /^ADC\d$/.test(r)) },
    { id: 'pin-sda', prompt: 'An I2C display stays blank. Click the default SDA pin so you can check its wire.', match: (p) => p.roles.indexOf('I2C SDA') >= 0 },
    { id: 'pin-uart-tx', prompt: 'A serial adapter must listen to UART0. Click the UART0 transmit pin.', match: (p) => p.roles.indexOf('UART0 TX') >= 0 },
  ];

  /** Deterministic generator, so a run can be replayed. @param {number} seed */
  function rng(seed) {
    let a = (seed >>> 0) || 1;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  /** Every round this board supports. @param {Lab.Board3DSchema} s @returns {Round[]} */
  function all(s) {
    /** @type {Round[]} */
    const out = [];
    for (const c of s.components) {
      if (c.callout && c.callout.ask) out.push({ id: 'part-' + c.id, prompt: c.callout.ask, accept: [{ kind: 'component', id: c.id }], about: 'component' });
    }
    for (const rule of PIN_RULES) {
      const pins = s.pins.filter(rule.match);
      if (pins.length) out.push({ id: rule.id, prompt: rule.prompt, accept: pins.map((p) => ({ kind: /** @type {'pin'} */ ('pin'), id: p.name })), about: 'pin' });
    }
    return out;
  }

  /** A shuffled game. @param {Lab.Board3DSchema} s @param {{ seed?: number, count?: number }} [o] @returns {Round[]} */
  function build(s, o) {
    const list = all(s), rand = rng(o && o.seed !== undefined ? o.seed : 1);
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = list[i]; list[i] = list[j]; list[j] = t; }
    return list.slice(0, Math.max(1, Math.min(list.length, (o && o.count) || 8)));
  }

  /** @param {Round} round @param {Target} t */
  function isRight(round, t) { return round.accept.some((a) => a.kind === t.kind && a.id === t.id); }

  /** What the clicked thing really is, in the schema's own words. @param {Lab.Board3DSchema} s @param {Target} t */
  function describe(s, t) {
    if (t.kind === 'pin') {
      const p = s.pins.find((q) => q.name === t.id);
      if (!p) return '';
      const name = p.name.replace(/\.\d+$/, '');
      return 'That is ' + name + (p.gpio != null && name !== 'GPIO' + p.gpio ? ' (GPIO' + p.gpio + ')' : '') + '. ' + (p.roles.length ? p.roles.join(', ') + '. ' : '') + p.note;
    }
    const c = s.components.find((q) => q.id === t.id);
    return c && c.callout ? 'That is the ' + c.callout.title + '. ' + c.callout.body : '';
  }

  /** @param {number} v @param {number} span @param {[string, string, string]} words */
  function third(v, span, words) { return v < -span / 6 ? words[0] : v > span / 6 ? words[2] : words[1]; }
  /** @type {Record<string, string>} */
  const SHAPE = {
    module: 'It is the largest part on the board.', shield: 'It is a flat metal can.', antenna: 'It is a zig-zag copper trace, not a separate part.',
    usb: 'It is a metal connector on the board edge.', qfn: 'It is a small square chip.', soic: 'It is a small rectangular chip.',
    sot223: 'It is a three-legged chip with a wide tab.', tact: 'It is a push button.', led: 'It is one of the smallest parts on the board.',
    crystal: 'It is a small metal-lidded part.', pad: 'It is a row of bare pads, with no part on them.',
  };

  /**
   * Three hints, each giving more away. The third is the answer's position, which the view also points at.
   * @param {Lab.Board3DSchema} s @param {Round} round @returns {string[]}
   */
  function hints(s, round) {
    const t = round.accept[0];
    if (t.kind === 'pin') {
      const pins = Lab3D.schema ? Lab3D.schema.pinPositions(s) : [];
      const hit = pins.find((/** @type {{ name: string }} */ p) => p.name === t.id);
      const rows = new Set(round.accept.map((a) => { const p = pins.find((/** @type {{ name: string }} */ q) => q.name === a.id); return p ? p.row : ''; }));
      const row = rows.size === 1 && hit ? 'It is on the ' + hit.row + ' header row.' : 'Pins on both header rows are right.';
      const where = hit ? 'One answer is ' + third(hit.x, s.pcb.w, ['near the USB end', 'near the middle', 'near the end away from the USB']) + ' of the ' + hit.row + ' row.' : '';
      return ['It is a header pin, not a part on the board.', row, where];
    }
    const c = s.components.find((q) => q.id === t.id);
    if (!c) return [];
    const along = third(c.x, s.pcb.w, ['at the USB end of the board', 'in the middle of the board', 'at the end away from the USB']);
    const across = third(c.z, s.pcb.d, [', on the top-row side', '', ', on the bottom-row side']);
    return [SHAPE[c.kind] || 'It is a part on the board, not a pin.', 'It is ' + along + across + '.', 'It is marked on the board now.'];
  }

  /**
   * Points for a round: 100 for a first try with no hint, less otherwise, never below 10.
   * @param {number} wrong wrong clicks before the right one @param {number} hintsUsed
   */
  function points(wrong, hintsUsed) { return wrong === 0 && hintsUsed === 0 ? 100 : Math.max(10, 60 - 20 * wrong - 15 * hintsUsed); }

  const api = { all: all, build: build, isRight: isRight, describe: describe, hints: hints, points: points, rng: rng, PIN_RULES: PIN_RULES };
  Lab3D.quizbank = api;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
