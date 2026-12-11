// LM358 positive-feedback (regenerative) solving + AC sine voltage source.
// node --test web/tests/opamp_ac.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { P, Sim, mk, projFromNets, hasBomEntry } = require('./tools/part-helpers');
const Schematic = globalThis.Schematic;
const { Circuit, diodeFromVf, acValue } = globalThis.Solver;

const D4148 = diodeFromVf(0.65, 0.005, 1.9);
// Netlist-level relaxation oscillator (EveryCircuit 6285699234398208): nodes 1 V+, 2 V-, 3 OUT, 4 IN-, 5 IN+, 6/7 diode mids, 8 ref
function relax({ vp = 12, vn = -12, ref = null, cap = 10e-9 } = {}) {
  const c = new Circuit(9);
  c.add({ kind: 'V', a: 1, b: 0, v: vp, rs: 0.1 });
  if (vn) c.add({ kind: 'V', a: 0, b: 2, v: -vn, rs: 0.1 }); else c.add({ kind: 'R', a: 2, b: 0, r: 1e-3 });
  const oa = c.add({ kind: 'OA', p: 5, n: 4, o: 3, vp: 1, vn: 2, a: 2e4, ro: 20, hi: 1.5, lo: 0.02 });
  c.add({ kind: 'R', a: 4, b: 6, r: 100e3 }); c.add(Object.assign({ kind: 'D', a: 3, k: 6 }, D4148));
  c.add({ kind: 'R', a: 4, b: 7, r: 200e3 }); c.add(Object.assign({ kind: 'D', a: 7, k: 3 }, D4148));
  c.add({ kind: 'C', a: 4, b: 0, c: cap });
  c.add({ kind: 'R', a: 3, b: 5, r: 2700 }); c.add({ kind: 'R', a: 5, b: 8, r: 2700 });
  if (ref === null) c.add({ kind: 'R', a: 8, b: 0, r: 1e-3 }); else { c.add({ kind: 'R', a: 1, b: 8, r: 10e3 }); c.add({ kind: 'R', a: 8, b: 0, r: 10e3 }); }
  return { c, oa };
}
function runRelax(c, T, h) {
  const out = []; let nonconv = 0;
  for (let i = 0, n = Math.round(T / h); i < n; i++) {
    if (!c.step(h)) nonconv++;
    for (const e of c.el) if (e.kind === 'C') e.vprev = c.v(e.a) - c.v(e.b);
    out.push([c.t, c.v(3), c.v(4)]);
  }
  return { out, nonconv };
}
function stats(out, t0) {
  const s = out.filter((r) => r[0] > t0), hi = Math.max(...s.map((r) => r[1])), lo = Math.min(...s.map((r) => r[1])), mid = (hi + lo) / 2;
  const rises = []; for (let i = 1; i < s.length; i++) if (s[i - 1][1] < mid && s[i][1] >= mid) rises.push(s[i][0]);
  const f = rises.length > 1 ? (rises.length - 1) / (rises[rises.length - 1] - rises[0]) : 0;
  return { hi, lo, f, cycles: rises.length - 1 };
}

test('LM358 relaxation oscillator on ±12 V starts from 0 V, oscillates, stays inside the output swing', () => {
  const { c } = relax();
  const { out, nonconv } = runRelax(c, 0.02, 1e-6);
  assert.equal(nonconv, 0, 'every step converges');
  const all = out.map((r) => r[1]);
  assert.ok(Math.max(...all) <= 12 - 1.5 + 1e-3 && Math.min(...all) >= -12 + 0.02 - 1e-3, 'output within [V- + 0.02, V+ - 1.5]: ' + Math.min(...all) + '..' + Math.max(...all));
  const st = stats(out, 0.006);
  assert.ok(st.hi > 10.3 && st.lo < -11.8, 'swings rail to rail: ' + st.lo + '..' + st.hi);
  assert.ok(st.cycles >= 3 && st.f > 250 && st.f < 330, 'oscillates near the hand-calculated ~290 Hz: ' + st.f);
});

test('the oscillator no longer parks on the unstable balanced point, and a cap offset no longer drives it past the rails', () => {
  for (const kick of [0.05, 0.2, 1]) {
    const { c } = relax();
    c.el.find((e) => e.kind === 'C').vprev = kick;
    const { out, nonconv } = runRelax(c, 0.02, 1e-6);
    assert.equal(nonconv, 0, 'kick ' + kick);
    assert.ok(out.every((r) => r[1] <= 10.501 && r[1] >= -11.981), 'kick ' + kick + ' stays inside the rails');
    assert.ok(stats(out, 0.006).cycles >= 3, 'kick ' + kick + ' oscillates');
  }
});

test('single 0–9 V supply with a mid-rail reference oscillates between 0.02 V and 7.5 V', () => {
  const { c } = relax({ vp: 9, vn: 0, ref: 'mid' });
  const { out, nonconv } = runRelax(c, 0.03, 2e-6);
  assert.equal(nonconv, 0);
  const all = out.map((r) => r[1]);
  assert.ok(Math.max(...all) <= 7.501 && Math.min(...all) >= 0.019, 'inside the single-supply swing: ' + Math.min(...all) + '..' + Math.max(...all));
  const st = stats(out, 0.008);
  assert.ok(st.hi > 7.3 && st.lo < 0.2 && st.cycles >= 2, JSON.stringify(st));
});

test('a coarse 5 µs step still converges and oscillates', () => {
  const { c } = relax();
  const { out, nonconv } = runRelax(c, 0.02, 5e-6);
  assert.equal(nonconv, 0);
  assert.ok(stats(out, 0.006).cycles >= 3);
});

// ---- linear (negative feedback) op-amp circuits must be untouched ----
function amp(build) { const c = new Circuit(8); c.add({ kind: 'V', a: 1, b: 0, v: 12 }); c.add({ kind: 'V', a: 0, b: 2, v: 12 }); build(c); return c; }
const OA = (p, n, o) => ({ kind: 'OA', p, n, o, vp: 1, vn: 2, a: 2e4, ro: 20, hi: 1.5, lo: 0.02 });

test('follower, non-inverting ×2 and inverting ×−2 amplifiers stay linear', () => {
  for (const vin of [-3, -0.5, 0, 0.7, 2.5]) {
    const f = amp((c) => { c.add({ kind: 'V', a: 3, b: 0, v: vin }); c.add(OA(3, 4, 4)); }); assert.ok(f.solve(1e-4) && Math.abs(f.v(4) - vin) < 2e-3, 'follower ' + vin + ' -> ' + f.v(4));
    const n = amp((c) => { c.add({ kind: 'V', a: 3, b: 0, v: vin }); c.add(OA(3, 5, 4)); c.add({ kind: 'R', a: 4, b: 5, r: 10e3 }); c.add({ kind: 'R', a: 5, b: 0, r: 10e3 }); });
    assert.ok(n.solve(1e-4) && Math.abs(n.v(4) - 2 * vin) < 5e-3, 'non-inverting ' + vin + ' -> ' + n.v(4));
    const i = amp((c) => { c.add({ kind: 'V', a: 3, b: 0, v: vin }); c.add({ kind: 'R', a: 3, b: 5, r: 10e3 }); c.add({ kind: 'R', a: 5, b: 4, r: 20e3 }); c.add(OA(0, 5, 4)); });
    assert.ok(i.solve(1e-4) && Math.abs(i.v(4) + 2 * vin) < 5e-3, 'inverting ' + vin + ' -> ' + i.v(4));
  }
});

test('integrator ramps linearly and an open-loop comparator follows its inputs', () => {
  const c = amp((c) => { c.add({ kind: 'V', a: 3, b: 0, v: 1 }); c.add({ kind: 'R', a: 3, b: 5, r: 10e3 }); c.add({ kind: 'C', a: 5, b: 4, c: 1e-6 }); c.add(OA(0, 5, 4)); });
  for (let k = 0; k < 50; k++) { assert.ok(c.step(1e-4)); for (const e of c.el) if (e.kind === 'C') e.vprev = c.v(e.a) - c.v(e.b); }
  assert.ok(Math.abs(c.v(4) + 0.5) < 0.01, 'integrator after 5 ms = ' + c.v(4) + ' (expect −0.5 V)');
  for (const [vin, hi] of [[0.2, true], [-0.2, false]]) {
    const k = amp((c) => { c.add({ kind: 'V', a: 3, b: 0, v: vin }); c.add(OA(3, 0, 4)); c.add({ kind: 'R', a: 4, b: 0, r: 10e3 }); });
    assert.ok(k.solve(1e-4)); assert.ok(hi ? k.v(4) > 10.3 : k.v(4) < -11.8, 'comparator ' + vin + ' -> ' + k.v(4));
  }
});

test('Schmitt trigger keeps its hysteresis: thresholds differ going up and down', () => {
  const c = amp((c) => { c.add({ kind: 'V', a: 3, b: 0, v: 0 }); c.add(OA(5, 3, 4)); c.add({ kind: 'R', a: 4, b: 5, r: 10e3 }); c.add({ kind: 'R', a: 5, b: 0, r: 10e3 }); });
  const src = c.el[2]; let up = null, down = null, prev;
  c.solve(1e-4); prev = c.v(4);
  for (let v = -8; v <= 8; v += 0.05) { src.v = v; assert.ok(c.solve(1e-4)); if (prev > 0 && c.v(4) < 0 && up === null) up = v; prev = c.v(4); }
  for (let v = 8; v >= -8; v -= 0.05) { src.v = v; assert.ok(c.solve(1e-4)); if (prev < 0 && c.v(4) > 0 && down === null) down = v; prev = c.v(4); }
  assert.ok(up !== null && down !== null, 'both transitions happen');
  assert.ok(Math.abs(up - 5.23) < 0.15 && Math.abs(down + 5.98) < 0.15, 'thresholds ≈ +5.23 / −5.98 V, got ' + up + ' / ' + down);
});

// ---- AC sine source ----
test('Solver: a V element with ac follows offset + amp·sin(2πft + phase) at the end of each step', () => {
  assert.ok(Math.abs(acValue({ amp: 2, freq: 50, offset: 1, phase: 90 }, 0) - 3) < 1e-12);
  const c = new Circuit(2); c.add({ kind: 'V', a: 1, b: 0, v: 0, ac: { amp: 3, freq: 1000, offset: 0.5, phase: 30 } }); c.add({ kind: 'R', a: 1, b: 0, r: 1e3 });
  for (let k = 1; k <= 100; k++) { c.step(1e-5); const want = 0.5 + 3 * Math.sin(2 * Math.PI * 1000 * k * 1e-5 + Math.PI / 6); assert.ok(Math.abs(c.v(1) - want) < 1e-9, 'step ' + k); }
  c.t = 0; c.dc(); assert.ok(Math.abs(c.v(1) - (0.5 + 1.5)) < 1e-9, 'DC solve uses v(t)');
});

test('acsource part: registered with sensible defaults, editable fields, BOM, 2D art', () => {
  const d = P.T.acsource;
  assert.ok(d && d.cat === 'Power' && d.dynamic === true && /sine/i.test(d.label));
  assert.deepEqual({ amp: d.props.amp, freq: d.props.freq, offset: d.props.offset, phase: d.props.phase }, { amp: 5, freq: 1000, offset: 0, phase: 0 });
  assert.deepEqual(d.edit.map((e) => e.k).slice(0, 4), ['amp', 'freq', 'offset', 'phase']);
  const p = mk('acsource');
  assert.deepEqual(d.pins(p).map((q) => q.name), ['+', '-']);
  assert.ok(d.svg(p, null).includes('data-pin="+"'));
  assert.deepEqual(d.acParams(mk('acsource', { amp: '500m', freq: '50k', offset: '-2', phase: '-90' })), { amp: 0.5, freq: 50000, offset: -2, phase: -90 });
  assert.ok(hasBomEntry('acsource'), 'BOM entry');
});

function acProject(props, rl = 1000) {
  const G = mk('ground'), S = mk('acsource', props), R = mk('resistor', { r: rl }), CH = mk('scope', { ch: 1 });
  return { parts: { G, S, R, CH }, project: projFromNets([G, S, R, CH], [[[S, '+'], [R, '1'], [CH, 'P']], [[S, '-'], [R, '2'], [G, 'GND']]]) };
}

test('acsource in the simulator: amplitude, frequency, offset and phase into a 1 kΩ load', () => {
  const { parts, project } = acProject({ amp: 5, freq: '1k', offset: 1, phase: 90 });
  const sim = new Sim(project); sim.build(); const h = 1e-6, vs = [];
  for (let i = 0; i < 3000; i++) { sim.circuit._h = h; sim.circuit.step(h); sim.t += h; vs.push([sim.t, sim.pinVoltage(parts.S, '+') - sim.pinVoltage(parts.S, '-')]); }
  const ys = vs.map((r) => r[1]), mx = Math.max(...ys), mn = Math.min(...ys);
  assert.ok(Math.abs((mx - mn) / 2 - 5) < 0.01 && Math.abs((mx + mn) / 2 - 1) < 0.01, 'amp/offset ' + mx + ' ' + mn);
  assert.ok(Math.abs(vs[0][1] - 6) < 0.01, '90° phase starts at the peak');
  const up = []; for (let i = 1; i < vs.length; i++) if (vs[i - 1][1] < 1 && vs[i][1] >= 1) up.push(vs[i][0]);
  assert.ok(up.length >= 2 && Math.abs(1 / (up[1] - up[0]) - 1000) < 2, '1 kHz');
  assert.ok(sim.hasDynamics(), 'an AC source makes the circuit time-dependent');
});

test('acsource at 50 kHz driving the 10 nF relaxation-oscillator cap turns the LM358 into a 50 kHz square shaper', () => {
  const G = mk('ground'), BP = mk('battery9v', { v: 12, rint: 0.1 }), BN = mk('battery9v', { v: 12, rint: 0.1 }), U = mk('lm358');
  const R1 = mk('resistor', { r: 100e3 }), D1 = mk('diode'), R2 = mk('resistor', { r: 200e3 }), D2 = mk('diode'), C1 = mk('ccap', { c: '10n' });
  const RH = mk('resistor', { r: 2700 }), RG = mk('resistor', { r: 2700 }), S = mk('acsource', { amp: 10, freq: '50k', rint: 50 }), CH = mk('scope', { ch: 1 });
  const project = projFromNets([G, BP, BN, U, R1, D1, R2, D2, C1, RH, RG, S, CH], [
    [[G, 'GND'], [BP, '-'], [BN, '+'], [C1, '2'], [RG, '2'], [S, '-'], [U, 'IN2+'], [U, 'IN2-']],
    [[BP, '+'], [U, 'VCC']], [[BN, '-'], [U, 'GND']],
    [[U, 'OUT1'], [D1, 'A'], [D2, 'K'], [RH, '1'], [CH, 'P']],
    [[U, 'IN1-'], [R1, '1'], [R2, '1'], [C1, '1'], [S, '+']],
    [[R1, '2'], [D1, 'K']], [[R2, '2'], [D2, 'A']], [[U, 'IN1+'], [RH, '2'], [RG, '1']],
  ]);
  const sim = new Sim(project); sim.build(); const h = 1e-7, out = []; let nonconv = 0;
  for (let i = 0; i < 2000; i++) { sim.circuit._h = h; if (!sim.circuit.step(h)) nonconv++; sim.t += h; out.push([sim.t, sim.pinVoltage(U, 'OUT1') - 0]); }
  assert.equal(nonconv, 0);
  const st = stats(out, 4e-5);
  assert.ok(out.every((r) => r[1] <= 10.501 && r[1] >= -11.981), 'inside the rails');
  // the real LM358 part sinks ≈ 2 mA into the 2.7 k + 2.7 k divider at its low rail: TI 'swing from V−' ≈ 0.75 V @1 mA, so VOL sits ≈ 1 V above V−
  assert.ok(st.hi > 10.3 && st.lo < -10.5 && st.lo > -11.5 && Math.abs(st.f - 50000) < 500, JSON.stringify(st));
});

test('Tidy schematic draws acsource as a circle with a sine wave (kind AC, ref V, value amp + freq)', () => {
  const { project } = acProject({ amp: 5, freq: '50k' });
  const model = Schematic.layout(project);
  const sym = model.symbols.find((s) => s.part.type === 'acsource');
  assert.ok(sym, 'symbol present');
  assert.equal(sym.kind, 'AC');
  assert.match(sym.ref, /^V/);
  assert.match(String(sym.value), /5\s*V.*50\s*kHz/);
  const svg = Schematic.toSvg(model);
  assert.ok(svg.includes('sch-ac-wave'), 'sine wave drawn inside the source circle');
  assert.ok(/a14 14 0 1 0 28 0/.test(svg), 'standard source circle');
});
