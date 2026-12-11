// LM358 asymmetric relaxation oscillator on a split ±9 V supply (two 9 V batteries, Ground at their midpoint):
// every step converges, OUT1 stays inside the rails, the Inspector reads outputs against circuit ground, and a poisoned solver
// state (Newton limit cycle from stale node voltages after a netlist rebuild) recovers instead of staying non-converged forever.
// node --test web/tests/lm358_split_rail.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { P, Sim, mk, projFromNets } = require('./tools/part-helpers');

function oscillator() {
  const G = mk('ground'), BP = mk('battery9v'), BN = mk('battery9v'), U = mk('lm358');
  const R1 = mk('resistor', { r: 100e3 }), D1 = mk('diode'), R2 = mk('resistor', { r: 200e3 }), D2 = mk('diode'), C1 = mk('ccap', { c: '1u' });
  const RH = mk('resistor', { r: 2700 }), RG = mk('resistor', { r: 2700 });
  const project = projFromNets([G, BP, BN, U, R1, D1, R2, D2, C1, RH, RG], [
    [[G, 'GND'], [BP, '-'], [BN, '+'], [C1, '2'], [RG, '2']],     // Ground at the midpoint of the two batteries
    [[BP, '+'], [U, 'VCC']], [[BN, '-'], [U, 'GND']],               // VCC = +9 V, LM358 GND pin = −9 V
    [[U, 'OUT1'], [D1, 'A'], [D2, 'K'], [RH, '1']],                 // OUT1 → 2.7 k → IN1+ → 2.7 k → ground (hysteresis)
    [[U, 'IN1-'], [R1, '1'], [R2, '1'], [C1, '1']],                 // asymmetric RC: 100 k via D1 (up) / 200 k via D2 (down), 1 µF
    [[R1, '2'], [D1, 'K']], [[R2, '2'], [D2, 'A']], [[U, 'IN1+'], [RH, '2'], [RG, '1']],
  ]);
  return { project, U };
}

function run(sim, U, seconds, h) {
  const out = []; let nonconv = 0;
  for (let i = 0, n = Math.round(seconds / h); i < n; i++) {
    sim.advance(h); if (!sim.circuit.converged) nonconv++;
    out.push([sim.t, sim.pinVoltage(U, 'OUT1')]);
  }
  return { out, nonconv };
}
function stats(out, t0) {
  const s = out.filter((r) => r[0] > t0), hi = Math.max(...s.map((r) => r[1])), lo = Math.min(...s.map((r) => r[1])), mid = (hi + lo) / 2;
  const rises = []; let high = 0, total = 0;
  for (let i = 1; i < s.length; i++) { if (s[i - 1][1] < mid && s[i][1] >= mid) rises.push(s[i][0]); }
  const a = rises[0], b = rises[rises.length - 1];
  for (const r of s) if (r[0] >= a && r[0] < b) { total++; if (r[1] >= mid) high++; }
  return { hi, lo, cycles: rises.length - 1, f: rises.length > 1 ? (rises.length - 1) / (b - a) : 0, duty: total ? high / total : 0 };
}

test('±9 V LM358 asymmetric relaxation oscillator: converges every step, OUT1 inside the rails, clean ~2.85 Hz / ~35 % duty', () => {
  for (const h of [5e-4, 1e-4]) {
    const { project, U } = oscillator(), sim = new Sim(project);
    const { out, nonconv } = run(sim, U, 3, h);
    assert.ok(Math.abs(sim.pinVoltage(U, 'VCC') - 9) < 0.05 && Math.abs(sim.pinVoltage(U, 'GND') + 9) < 0.05, 'VCC pin +9 V, GND pin −9 V');
    assert.equal(nonconv, 0, 'h=' + h + ': 0 non-converged steps');
    const all = out.map((r) => r[1]);
    assert.ok(Math.min(...all) >= -9 && Math.max(...all) <= 9, 'strictly inside ±9 V: ' + Math.min(...all) + '..' + Math.max(...all));
    const st = stats(out, 0.8);
    // LM358 swings to VCC−1.5 V (≈7.5 V) high and ≈V−+1 V (≈−8 V) when sinking the 5.4 k divider + 100 k/200 k feedback
    assert.ok(st.hi > 7.0 && st.hi <= 7.5 + 1e-3 && st.lo < -7.5 && st.lo >= -9, 'rail-to-rail swing ' + st.lo + '..' + st.hi);
    assert.ok(st.cycles >= 5, 'oscillates: ' + st.cycles + ' cycles');
    // hand calculation: thresholds ±Vout/2 = +3.73 / −4.04 V, 1N4148 ≈ 0.5 V → t_high = 0.1 s·ln(11.0/3.24) = 122 ms (100 k),
    // t_low = 0.2 s·ln(11.3/3.54) = 233 ms (200 k) → 2.82 Hz, 34.5 % high
    assert.ok(Math.abs(st.f - 2.83) < 0.15, 'frequency ≈ 2.83 Hz: ' + st.f);
    assert.ok(Math.abs(st.duty - 0.345) < 0.03, 'duty ≈ 34.5 % high (100 k up / 200 k down): ' + st.duty);
  }
});

test('LM358 Inspector readout shows outputs against circuit ground, not against the V− pin', () => {
  const { project, U } = oscillator(), sim = new Sim(project);
  let seenHigh = false, seenLow = false;
  for (let i = 0; i < 6000 && !(seenHigh && seenLow); i++) {
    sim.advance(5e-4); const v = sim.pinVoltage(U, 'OUT1'), txt = P.T.lm358.readout(U, sim.cx);
    const m = /OUT1=(-?[\d.]+)\s*(m?)V/.exec(txt); assert.ok(m, txt);
    const shown = +m[1] * (m[2] === 'm' ? 1e-3 : 1);
    assert.ok(Math.abs(shown - v) < 0.06, 'readout ' + txt + ' vs pin ' + v);
    assert.ok(shown >= -9.05 && shown <= 9.05, 'readout inside the rails: ' + txt);
    assert.match(txt, /V−=-9/, 'lifted V− pin reported separately: ' + txt);
    if (v > 7) seenHigh = true; if (v < -7) seenLow = true;
  }
  assert.ok(seenHigh && seenLow, 'saw both output levels');
  // single supply (GND pin at circuit ground): unchanged format, no V− suffix
  const G = mk('ground'), B = mk('battery9v'), U2 = mk('lm358'), R = mk('resistor', { r: 10e3 });
  const p2 = projFromNets([G, B, U2, R], [[[G, 'GND'], [B, '-'], [U2, 'GND'], [U2, 'IN1-'], [U2, 'OUT1']], [[B, '+'], [U2, 'VCC'], [U2, 'IN1+'], [R, '1']], [[R, '2'], [U2, 'OUT2']]]);
  const s2 = new Sim(p2); s2.advance(0.01);
  assert.doesNotMatch(P.T.lm358.readout(U2, s2.cx), /V−=/);
});

test('a poisoned solver state (stale node voltages / capacitor charge) recovers instead of staying non-converged forever', () => {
  let seed = 1; const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  let recovered = 0;
  for (let trial = 0; trial < 54; trial++) {
    const { project, U } = oscillator(), sim = new Sim(project); sim.build(); sim.circuit._index();
    const amp = [5, 20, 50][trial % 3];
    for (let i = 0; i < sim.circuit.x.length; i++) sim.circuit.x[i] = (rnd() * 2 - 1) * amp;
    for (const e of sim.circuit.el) if (e.kind === 'C') e.vprev = (rnd() * 2 - 1) * amp;
    if (amp !== 50) continue;   // (the draws above still advance so the amp-50 trials are the ones that used to stick: 26, 32, 50)
    const { out, nonconv } = run(sim, U, 0.5, 5e-4);
    const tail = out.slice(-200).map((r) => r[1]);
    assert.ok(Math.min(...tail) >= -9 && Math.max(...tail) <= 9, 'trial ' + trial + ' ends inside the rails: ' + tail[tail.length - 1]);
    assert.ok(nonconv <= 20, 'trial ' + trial + ' non-converged steps ' + nonconv);
    assert.ok(sim.circuit.converged, 'trial ' + trial + ' converged at the end');
    recovered++;
  }
  assert.ok(recovered >= 15);
});

test('Solver.solve keeps the last converged state, never the garbage of a failed Newton run', () => {
  const { Circuit, diodeFromVf } = globalThis.Solver;
  const c = new Circuit(3); c.add({ kind: 'V', a: 1, b: 0, v: 5 }); c.add({ kind: 'R', a: 1, b: 2, r: 1000 }); c.add(Object.assign({ kind: 'D', a: 2, k: 0 }, diodeFromVf(0.65, 0.005, 1.9)));
  assert.ok(c.solve(1, true)); const good = c.v(2); assert.ok(good > 0.5 && good < 0.8, 'diode drop ' + good);
  c.x[1] = 300;   // poison the node voltage, then allow a single Newton iteration: it cannot converge from there
  assert.equal(c.solve(1, true, 1), false);
  assert.ok(Math.abs(c.v(2) - good) < 1e-9 && Math.abs(c.v(1) - 5) < 1e-9, 'state restored to the last converged solution, not ' + c.v(2));
  assert.ok(c.solve(1, true), 'and the next normal solve converges'); assert.ok(Math.abs(c.v(2) - good) < 1e-6);
});
