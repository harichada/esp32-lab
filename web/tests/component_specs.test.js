// Datasheet regressions for the parts fixed after the 122-component audit (LED colour Vf, LM7805 / AMS1117 / LDO current
// limits, TIP120 and ULN2003 Darlington saturation, AO3400 RDS(on) curve).
// node --test web/tests/component_specs.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { P, Sim, mk, projFromNets, nonFiniteVoltages } = require('./tools/part-helpers');
const { Circuit } = globalThis.Solver;

const bat = (v, rint = 0.001) => mk('battery', { v, rint });
const R = (r) => mk('resistor', { r, w: 1000 });
function run(parts, nets, T = 0.05, dt = 0.005) { const pr = projFromNets(parts, nets); const s = new Sim(pr); for (let t = 0; t < T - 1e-12; t += dt) s.advance(dt); assert.equal(nonFiniteVoltages(s, pr).length, 0, 'NaN node voltages'); return s; }
const V = (s, p, n) => s.pinVoltage(p, n);
const near = (got, want, tol, msg) => assert.ok(Math.abs(got - want) <= tol, (msg || '') + ' got ' + got + ', want ' + want + ' ± ' + tol);

// ---------- LED colour → Vf ----------
function ledVfAt(props, I = 0.02, Vs = 12) {
  const B = bat(Vs), G = mk('ground'), D = mk('led', props), Rs = R((Vs - 2) / I);
  const s = run([B, G, D, Rs], [[[B, '+'], [Rs, '1']], [[Rs, '2'], [D, 'A']], [[D, 'C'], [B, '-'], [G, 'GND']]]);
  return V(s, D, 'A') - V(s, D, 'C');
}
test('LED: picking a colour uses that colour\'s datasheet Vf (Kingbright typ @20 mA)', () => {
  const want = { red: 1.9, yellow: 2.0, orange: 2.0, green: 2.2, blue: 3.2, white: 3.2 };
  for (const [c, v] of Object.entries(want)) {
    assert.equal(P.LEDCOL[c][1], v, c + ' table');
    near(ledVfAt({ color: c }), v, 0.05, c + ' recoloured from the palette default');
  }
  near(ledVfAt({}), 1.9, 0.05, 'palette default red');
});
test('LED: an explicit Vf still wins over the colour table', () => {
  near(ledVfAt({ color: 'blue', vf: 3.0 }), 3.0, 0.05, 'blue vf=3.0 (examples)');
  near(ledVfAt({ color: 'green', vf: 2.1 }), 2.1, 0.05, 'green vf=2.1 (examples)');
  near(ledVfAt({ color: 'red', vf: 2.4 }), 2.4, 0.05, 'red custom 2.4');
  near(ledVfAt({ color: 'blue', vf: 1.9, vfCustom: true }), 1.9, 0.05, 'typed 1.9 on a blue LED');
  assert.equal(P.ledVf({ color: 'white', vf: 1.9 }), 3.2);
  assert.equal(P.ledVf({ color: 'white', vf: 0 }), 3.2);
});
test('LED: inspector colour change rewrites vf, typing vf marks it custom', () => {
  const p = mk('led'), d = P.T.led;
  assert.equal(d.onProp(p, 'color', 'blue'), true); p.props.color = 'blue';
  assert.equal(p.props.vf, 3.2); assert.equal(p.props.vfCustom, undefined);
  p.props.vf = 2.8; d.onProp(p, 'vf', 2.8); assert.equal(p.props.vfCustom, true);
  near(ledVfAt(p.props), 2.8, 0.05, 'custom after recolour');
  d.onProp(p, 'color', 'green'); assert.equal(p.props.vf, 2.2); assert.equal(p.props.vfCustom, undefined);
  assert.equal(P.T.irled.onProp(mk('irled'), 'vf', 1.5), false);
});
test('LED: blue on a 5 V / 220 Ω rig draws ~8 mA (not the 14 mA a 1.9 V red would)', () => {
  const B = mk('vcc5'), G = mk('ground'), Rr = mk('resistor', { r: 220 }), D = mk('led', { color: 'blue' });
  const s = run([B, G, Rr, D], [[[B, '+'], [Rr, '1']], [[Rr, '2'], [D, 'A']], [[D, 'C'], [B, 'GND'], [G, 'GND']]]);
  const i = (V(s, Rr, '1') - V(s, Rr, '2')) / 220; assert.ok(i > 0.006 && i < 0.011, 'I=' + i);
});

// ---------- linear regulators: real current limit ----------
function reg(type, pinIn, pinOut, pinG, Vin, RL, T = 0.05, rint = 0.001) {
  const B = bat(Vin, rint), G = mk('ground'), U = mk(type), RLp = RL ? R(RL) : null;
  const parts = [B, G, U].concat(RLp ? [RLp] : []), nets = [[[B, '+'], [U, pinIn]], [[U, pinG], [B, '-'], [G, 'GND']]];
  if (RLp) { nets.push([[U, pinOut], [RLp, '1']]); nets[1].push([RLp, '2']); }
  const pr = projFromNets(parts, nets), s = new Sim(pr); for (let t = 0; t < T - 1e-12; t += 0.005) s.advance(0.005);
  assert.equal(nonFiniteVoltages(s, pr).length, 0);
  const vout = V(s, U, pinOut) - V(s, U, pinG); return { s, U, RLp, vout, iout: RL ? vout / RL : 0 };
}
test('LM7805: regulates 5 V, 2 V dropout, and limits a short to the TI 2.1 A short-circuit current', () => {
  near(reg('lm7805', 'IN', 'OUT', 'GND', 12, 50).vout, 5, 0.01, '100 mA');
  near(reg('lm7805', 'IN', 'OUT', 'GND', 9, 10).vout, 5, 0.01, '500 mA');
  near(reg('lm7805', 'IN', 'OUT', 'GND', 7, 5).vout, 5, 0.02, '1 A @7 V');
  near(reg('lm7805', 'IN', 'OUT', 'GND', 6, 5).vout, 4.0, 0.03, 'dropout @6 V');
  const sh = reg('lm7805', 'IN', 'OUT', 'GND', 12, 0.5, 0.02);
  near(sh.iout, 2.1, 0.01, 'short'); assert.ok(sh.vout < 1.1, 'output collapses ' + sh.vout);
  const r2 = reg('lm7805', 'IN', 'OUT', 'GND', 12, 2, 0.02); near(r2.iout, 2.1, 0.01, '2 Ω overload (would be 2.5 A)');
  const st = sh.s.partState(sh.U); near(st.i, 2.1, 0.01, 'readout shows the limited current'); assert.match(P.T.lm7805.warn(sh.U, { state: (p) => sh.s.partState(p) }) || '', /over current|thermal/);
});
test('AMS1117-3.3: 3.3 V up to 0.8 A, 1.1 A current limit into a short', () => {
  near(reg('ams1117', 'IN', 'OUT', 'GND', 5, 33).vout, 3.3, 0.01);
  near(reg('ams1117', 'IN', 'OUT', 'GND', 4.4, 4.125).vout, 3.3, 0.02, '0.8 A, 1.1 V headroom');
  near(reg('ams1117', 'IN', 'OUT', 'GND', 5, 0.5, 0.02).iout, 1.1, 0.01, 'short');
  near(reg('ams1117', 'IN', 'OUT', 'GND', 5, 2, 0.02).iout, 1.1, 0.01, '2 Ω overload');
});
test('LDO MCP1700-3.3: 250 mA rated, 178 mV dropout, ~0.4 A short-circuit current (editable ilim)', () => {
  near(reg('ldo', 'VIN', 'VOUT', 'GND', 5, 33).vout, 3.3, 0.01);
  near(reg('ldo', 'VIN', 'VOUT', 'GND', 5, 13.2).vout, 3.3, 0.01, '250 mA');
  near(reg('ldo', 'VIN', 'VOUT', 'GND', 3.4, 13.2).vout, 3.22, 0.02, 'dropout');
  near(reg('ldo', 'VIN', 'VOUT', 'GND', 5, 0.5).iout, 0.4, 0.005, 'short');
  const B = bat(5), G = mk('ground'), U = mk('ldo', { ilim: 0.05 }), RL = R(1);
  const s = run([B, G, U, RL], [[[B, '+'], [U, 'VIN']], [[U, 'VOUT'], [RL, '1']], [[U, 'GND'], [RL, '2'], [B, '-'], [G, 'GND']]]);
  near(V(s, U, 'VOUT'), 0.05, 0.002, 'AP2112-style 50 mA limit');
});
test('regulator current limit releases when the short is removed, and a weak source cannot be over-drawn', () => {
  const B = bat(12), G = mk('ground'), U = mk('lm7805'), RL = R(0.5);
  const pr = projFromNets([B, G, U, RL], [[[B, '+'], [U, 'IN']], [[U, 'OUT'], [RL, '1']], [[U, 'GND'], [RL, '2'], [B, '-'], [G, 'GND']]]);
  const s = new Sim(pr); s.advance(0.01); near(V(s, RL, '1') / 0.5, 2.1, 0.01, 'limited');
  RL.props.r = 100; s.dirty = true; s.advance(0.01); s.advance(0.01); near(V(s, U, 'OUT'), 5, 0.01, 'back in regulation');
  const weak = reg('lm7805', 'IN', 'OUT', 'GND', 9, 0.5, 0.02, 4);   // 9 V with 4 Ω internal resistance can't push 2.1 A
  assert.ok(weak.iout < 2.1 && weak.iout > 0.5, 'weak source I=' + weak.iout);
});
test('solver LDO element: ilim is opt-in (buck / L298N 5 V use it without a limit)', () => {
  const c = new Circuit(3); c.add({ kind: 'V', a: 1, b: 0, v: 12 }); c.add({ kind: 'LDO', in: 1, out: 2, gnd: 0, vreg: 5, drop: 1.5 }); c.add({ kind: 'R', a: 2, b: 0, r: 0.5 });
  assert.ok(c.solve(1e-4)); near(c.v(2), 5, 1e-6, 'no limit');
  const c2 = new Circuit(3); c2.add({ kind: 'V', a: 1, b: 0, v: 12 }); c2.add({ kind: 'LDO', in: 1, out: 2, gnd: 0, vreg: 5, drop: 1.5, ilim: 1 }); c2.add({ kind: 'R', a: 2, b: 0, r: 0.5 });
  assert.ok(c2.solve(1e-4)); near(c2.v(2), 0.5, 1e-6, 'limited to 1 A');
});

// ---------- TIP120 Darlington ----------
function sat(type, Vs, Rc, Ib, vbeGuess = 1.4) {
  const B = bat(Vs), G = mk('ground'), Q = mk(type), Rcp = R(Rc), Rb = R((Vs - vbeGuess) / Ib);
  const s = run([B, G, Q, Rcp, Rb], [[[B, '+'], [Rcp, '1'], [Rb, '1']], [[Rcp, '2'], [Q, 'C']], [[Rb, '2'], [Q, 'B']], [[Q, 'E'], [B, '-'], [G, 'GND']]], 0.02);
  return { s, Q, vce: V(s, Q, 'C') - V(s, Q, 'E'), vbe: V(s, Q, 'B') - V(s, Q, 'E'), ic: (V(s, Rcp, '1') - V(s, Rcp, '2')) / Rc, ib: (V(s, Rb, '1') - V(s, Rb, '2')) / Rb.props.r };
}
test('TIP120: Darlington VCE(sat) 0.7–2.0 V @3 A, VBE(on) ≈ 1.4–2.5 V, hFE ≥ 1000 (onsemi)', () => {
  const a = sat('tip120', 12, 4, 0.012); assert.ok(a.vce > 0.7 && a.vce <= 2.0, 'VCE(sat)@3A ' + a.vce); assert.ok(a.vbe > 1.3 && a.vbe <= 2.5, 'VBE ' + a.vbe); assert.ok(a.ic > 2.5, 'Ic ' + a.ic);
  const b = sat('tip120', 12, 12, 0.004); assert.ok(b.vce > 0.65 && b.vce < 1.2, 'VCE(sat)@1A ' + b.vce);
  // active-region gain (Vce 3–9 V, Ic ≈ 0.3–0.75 A): sweep the base resistor until the output sits mid-supply
  let hfe = 0;
  for (const rb of [200e3, 100e3, 60e3, 40e3, 30e3, 20e3, 15e3, 10e3]) {
    const B = bat(12), G = mk('ground'), Q = mk('tip120'), Rc = R(12), Rb = R(rb);
    const s = run([B, G, Q, Rc, Rb], [[[B, '+'], [Rc, '1'], [Rb, '1']], [[Rc, '2'], [Q, 'C']], [[Rb, '2'], [Q, 'B']], [[Q, 'E'], [B, '-'], [G, 'GND']]], 0.02);
    const vce = V(s, Q, 'C'), ic = (12 - vce) / 12, ib = (12 - V(s, Q, 'B')) / rb;
    if (vce > 3 && vce < 9) { hfe = ic / ib; break; }
  }
  assert.ok(hfe >= 1000, 'hFE ' + hfe);
  const st = a.s.partState(a.Q); near(st.ic, a.ic, 0.02, 'readout Ic sums both transistors'); assert.ok(st.pd > 2, 'Pd at 3 A is ' + st.pd + ' W');
});
test('TIP120: realistic heating — 3 A without a heatsink overheats, 0.5 A stays cool', () => {
  const B = bat(12), G = mk('ground'), Q = mk('tip120'), Rc = R(4), Rb = R(10.6 / 0.012);
  const pr = projFromNets([B, G, Q, Rc, Rb], [[[B, '+'], [Rc, '1'], [Rb, '1']], [[Rc, '2'], [Q, 'C']], [[Rb, '2'], [Q, 'B']], [[Q, 'E'], [B, '-'], [G, 'GND']]]);
  const s = new Sim(pr); for (let i = 0; i < 200; i++) s.advance(0.05);
  const st = s.partState(Q); assert.ok(st.burned || st.tj > 130, 'Tj ' + st.tj);
  const c = sat('tip120', 9, 18, 0.002); assert.ok(c.vce > 0.6 && c.vce < 1.0, 'solenoid-style 0.5 A Vce ' + c.vce);
});

// ---------- ULN2003 ----------
function uln(RL, vs = 5) {
  const B = mk('vcc5'), G = mk('ground'), U = mk('uln2003'), Rl = R(RL);
  const pr = projFromNets([B, G, U, Rl], [[[B, '+'], [U, '+'], [U, 'IN1'], [Rl, '1']], [[Rl, '2'], [U, 'A']], [[U, '-'], [B, 'GND'], [G, 'GND']]]);
  const s = new Sim(pr); for (let i = 0; i < 6; i++) s.advance(0.01); assert.equal(nonFiniteVoltages(s, pr).length, 0);
  const vce = V(s, U, 'A'); return { vce, i: (vs - vce) / RL, st: s.partState(U) };
}
test('ULN2003A: Darlington sink VCE(sat) ≈ 0.9 V @100 mA, 1.0 V @200 mA, 1.2 V @350 mA (TI typ)', () => {
  for (const [target, want, max] of [[0.1, 0.9, 1.1], [0.2, 1.0, 1.3], [0.35, 1.2, 1.6]]) {
    // solve RL so the channel sinks ~target
    let RL = (5 - want) / target, r = uln(RL); RL = (5 - r.vce) / target; r = uln(RL);
    near(r.i, target, 0.01, 'I'); assert.ok(r.vce <= max && Math.abs(r.vce - want) < 0.12, 'VCE(sat)@' + target + 'A = ' + r.vce);
    near(r.st.io[0], r.i, 0.005, 'readout current');
  }
  const off = (() => { const B = mk('vcc5'), G = mk('ground'), U = mk('uln2003'), Rl = R(24); const s = run([B, G, U, Rl], [[[B, '+'], [U, '+'], [Rl, '1']], [[Rl, '2'], [U, 'A']], [[U, '-'], [U, 'IN1'], [B, 'GND'], [G, 'GND']]]); return V(s, U, 'A'); })();
  near(off, 5, 0.01, 'output off');
});

// ---------- AO3400 ----------
function rds(vgs, Id, Vs = 5, props = {}) {
  const B = bat(Vs), Bg = bat(vgs), G = mk('ground'), M = mk('nmos', props), Rd = R(Vs / Id);
  const s = run([B, Bg, G, M, Rd], [[[B, '+'], [Rd, '1']], [[Rd, '2'], [M, 'D']], [[Bg, '+'], [M, 'G']], [[M, 'S'], [B, '-'], [Bg, '-'], [G, 'GND']]], 0.01);
  const id = (V(s, Rd, '1') - V(s, Rd, '2')) / Rd.props.r; return (V(s, M, 'D') - V(s, M, 'S')) / id;
}
test('AO3400A: VGS(th) ≈ 1.05 V and RDS(on) 18 / ≤32 / ≤48 mΩ at VGS 10 / 4.5 / 2.5 V', () => {
  const r10 = rds(10, 5.7, 10), r45 = rds(4.5, 5), r25 = rds(2.5, 3);
  assert.ok(r10 > 0.016 && r10 < 0.0265, 'RDS@10V ' + r10);
  assert.ok(r45 > 0.018 && r45 <= 0.032, 'RDS@4.5V ' + r45);
  assert.ok(r25 > 0.022 && r25 <= 0.048, 'RDS@2.5V ' + r25);
  assert.ok(r10 < r45 && r45 < r25, 'monotonic');
  const B = bat(5), G = mk('ground'), M = mk('nmos'), Rd = R(3.8 / 250e-6);
  const s = run([B, G, M, Rd], [[[B, '+'], [Rd, '1']], [[Rd, '2'], [M, 'D'], [M, 'G']], [[M, 'S'], [B, '-'], [G, 'GND']]], 0.01);
  near(V(s, M, 'G'), 1.05, 0.05, 'VGS(th)@250µA');
});
test('AO3400A: projects saved with the old k = 10 default load the new fit; a custom k is honoured', () => {
  near(rds(2.5, 3, 5, { k: 10, theta: undefined }), rds(2.5, 3), 1e-6, 'legacy props');
  const custom = rds(4.5, 1, 5, { k: 5, theta: 0 }); near(custom, 1 / (5 * 3.45), 0.003, 'pure square-law k=5');
});
test('solver MOSFET theta: 0 keeps the classic square law (IRLZ44N unchanged)', () => {
  const mkC = (theta) => { const c = new Circuit(3); c.add({ kind: 'V', a: 1, b: 0, v: 5 }); c.add({ kind: 'V', a: 2, b: 0, v: 3 }); const m = c.add({ kind: 'M', type: 'n', d: 1, g: 2, s: 0, vth: 1, k: 2, theta, lambda: 0 }); c.solve(1e-4); return c.current(m); };
  near(mkC(0), 0.5 * 2 * 4 * 1.05, 1e-6, 'sat, theta 0 (default lambda 0.01)'); near(mkC(0.5), 0.5 * 2 * 4 * 1.05 / 2, 1e-6, 'sat, theta 0.5');
});
