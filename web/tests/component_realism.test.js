'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { P, Sim, mk, projFromNets, nonFiniteVoltages } = require('./tools/part-helpers');
const V = (s, p, n) => s.pinVoltage(p, n);
const bat = (v, rint = 0.001) => mk('battery', { v, rint });
const R = (r) => mk('resistor', { r, w: 1000 });
function sim(parts, nets, T = 0.05, dt = 0.005) { const s = new Sim(projFromNets(parts, nets)); for (let t = 0; t < T - 1e-12; t += dt) s.advance(dt); return s; }
const inR = (x, lo, hi, m) => assert.ok(x >= lo && x <= hi, m + ': ' + x + ' not in [' + lo + ', ' + hi + ']');
// Bucket 1 — datasheet fixes (component audit, Close/Simplified → Match)
function vf(type, I) { const B = bat(12), G = mk('ground'), D = mk(type), Rs = R(10.5 / I); const s = sim([B, G, D, Rs], [[[B, '+'], [Rs, '1']], [[Rs, '2'], [D, 'A']], [[D, 'K'], [B, '-'], [G, 'GND']]]); return V(s, D, 'A') - V(s, D, 'K'); }
function bjtSat(type, pnp, Ic, Ib, Vs = 10) { const B = bat(Vs), G = mk('ground'), Q = mk(type), Rc = R(Vs / Ic), Rb = R((Vs - 0.8) / Ib);
  const nets = pnp ? [[[B, '+'], [Q, 'E']], [[Q, 'C'], [Rc, '1']], [[Q, 'B'], [Rb, '1']], [[Rc, '2'], [Rb, '2'], [B, '-'], [G, 'GND']]] : [[[B, '+'], [Rc, '1'], [Rb, '1']], [[Rc, '2'], [Q, 'C']], [[Rb, '2'], [Q, 'B']], [[Q, 'E'], [B, '-'], [G, 'GND']]];
  const s = sim([B, G, Q, Rc, Rb], nets, 0.02); assert.equal(nonFiniteVoltages(s, s.project).length, 0); return Math.abs(V(s, Q, 'C') - V(s, Q, 'E')); }
function rds(vgs, Id, Vs = 5) { const B = bat(Vs), Bg = bat(vgs), G = mk('ground'), M = mk('irlz44n'), Rd = R(Vs / Id); const s = sim([B, Bg, G, M, Rd], [[[B, '+'], [Rd, '1']], [[Rd, '2'], [M, 'D']], [[Bg, '+'], [M, 'G']], [[M, 'S'], [B, '-'], [Bg, '-'], [G, 'GND']]], 0.01); const id = (V(s, Rd, '1') - V(s, Rd, '2')) / Rd.props.r; return 1000 * (V(s, M, 'D') - V(s, M, 'S')) / id; }
function vol(type, rp) { const B = bat(5), B3 = mk('vcc33'), G = mk('ground'), U = mk(type), RL = R(rp); const s = sim([B, B3, G, U, RL], [[[B, '+'], [U, 'VCC'], [RL, '2']], [[B3, '+'], [U, 'IN1-']], [[U, 'OUT1'], [RL, '1']], [[U, 'IN1+'], [U, 'GND'], [B, '-'], [B3, 'GND'], [G, 'GND']]]); return V(s, U, 'OUT1'); }
function loadI(type, props, a, b, Vs) { const B = bat(Vs), G = mk('ground'), L = mk(type, props), Rs = R(0.01); const s = sim([B, G, L, Rs], [[[B, '+'], [Rs, '1']], [[Rs, '2'], [L, a]], [[L, b], [B, '-'], [G, 'GND']]], 0.02); return (V(s, Rs, '1') - V(s, Rs, '2')) / 0.01; }

test('1N5819 Vf @1 A between the 1N5818 and 1N5819 max columns (0.52–0.56 V, ≤ 0.60 V)', () => inR(vf('d1n5819', 1), 0.52, 0.56, '1N5819 Vf'));
test('2N2222 / 2N2907 / 2N3904 / 2N3906 saturate with a realistic collector resistance', () => {
  inR(bjtSat('npn', false, 0.15, 0.015), 0.18, 0.30, '2N2222 VCE(sat) 150 mA'); inR(bjtSat('npn', false, 0.5, 0.05), 0.6, 1.0, '2N2222 VCE(sat) 500 mA');
  inR(bjtSat('pnp', true, 0.15, 0.015), 0.2, 0.4, '2N2907 150 mA'); inR(bjtSat('pnp', true, 0.5, 0.05), 0.8, 1.5, '2N2907 500 mA');
  inR(bjtSat('n2n3904', false, 0.05, 0.005), 0.15, 0.25, '2N3904 50 mA'); inR(bjtSat('n2n3904', false, 0.01, 0.001), 0.03, 0.2, '2N3904 10 mA');
  inR(bjtSat('p2n3906', true, 0.05, 0.005), 0.2, 0.35, '2N3906 50 mA'); inR(bjtSat('p2n3906', true, 0.01, 0.001), 0.03, 0.25, '2N3906 10 mA');
  assert.equal(+P.T.n2n3904.props.bf, 200);
});
test('IRLZ44N RDS(on) matches Infineon (≤ 22 / 25 / 35 mΩ @10 / 5 / 4 V)', () => { inR(rds(10, 25), 16, 21, '10 V'); inR(rds(5, 25), 20, 25, '5 V'); inR(rds(4, 18), 27, 34, '4 V'); });
test('LM358 sink-side swing follows TI (100 mV @50 µA, 0.75 V @1 mA); LM393 VOL ≈ 150–250 mV @4 mA, floats off', () => {
  inR(vol('lm358', 100e3), 0.05, 0.15, 'LM358 VOL 50 µA'); inR(vol('lm358', 4300), 0.6, 0.9, 'LM358 VOL 1 mA');
  inR(vol('lm393', 1250), 0.15, 0.25, 'LM393 VOL 4 mA');
  const B = bat(5), B3 = mk('vcc33'), G = mk('ground'), U = mk('lm393'), RL = R(10e3); const s = sim([B, B3, G, U, RL], [[[B, '+'], [U, 'VCC'], [RL, '2']], [[B3, '+'], [U, 'IN1+']], [[U, 'OUT1'], [RL, '1']], [[U, 'IN1-'], [U, 'GND'], [B, '-'], [B3, 'GND'], [G, 'GND']]]); inR(V(s, U, 'OUT1'), 4.99, 5.01, 'LM393 off');
});
test('NE555 VOH ≈ VCC − 1.4 V while astable timing and thresholds stay exact', () => {
  const B = bat(9), G = mk('ground'), U = mk('ne555'), RA = R(1000), RB = R(10000), C = mk('ecap', { c: '10u', v: 16 }), RL = R(1000);
  const s = new Sim(projFromNets([B, G, U, RA, RB, C, RL], [[[B, '+'], [U, 'VCC'], [U, 'RESET'], [RA, '1']], [[RA, '2'], [U, 'DIS'], [RB, '1']], [[RB, '2'], [U, 'THR'], [U, 'TRIG'], [C, '+']], [[U, 'OUT'], [RL, '1']], [[C, '-'], [U, 'GND'], [RL, '2'], [B, '-'], [G, 'GND']]]));
  const rows = []; for (let t = 0; t < 1.5; t += 5e-4) { s.advance(5e-4); rows.push([s.t, V(s, U, 'OUT'), V(s, C, '+')]); }
  const st = rows.filter((r) => r[0] > 0.4), rises = []; for (let i = 1; i < st.length; i++) if (st[i - 1][1] < 4 && st[i][1] >= 4) rises.push(st[i][0]);
  const f = (rises.length - 1) / (rises[rises.length - 1] - rises[0]);
  inR(f, 6.5, 7.1, 'f'); inR(Math.max(...st.map((r) => r[1])), 7.4, 7.8, 'VOH @9 V, 9 mA'); inR(Math.min(...st.map((r) => r[2])), 2.9, 3.1, 'Vcc/3'); inR(Math.max(...st.map((r) => r[2])), 5.9, 6.1, '2Vcc/3');
});
test('BPW34 70–75 µA @1 klx; MQ-2 heater ≈ 150 mA @5 V; 1027 ≈ 71 mA @3 V; JF-0530B 300 mA @12 V; active buzzer 30 mA; NEMA17 1.5 Ω', () => {
  inR(P.T.photodiode.iph(1000) * 1e6, 70, 75, 'BPW34');
  inR(loadI('mq2', {}, 'VCC', 'GND', 5) * 1e3, 145, 175, 'MQ-2 (33 Ω heater + logic)');
  inR(loadI('vibmotor', {}, '+', '-', 3) * 1e3, 68, 80, 'vibmotor'); inR(loadI('solenoid', {}, '+', '-', 12) * 1e3, 290, 310, 'solenoid');
  inR(loadI('buzzer', {}, '+', '-', 5) * 1e3, 27, 33, 'buzzer'); inR(1.5 / loadI('nema17', {}, 'A+', 'A-', 1.5), 1.45, 1.55, 'NEMA17 Ω');
});
test('SG90 defaults to the TowerPro 900–2100 µs table (1500 µs = 90°), Servo.h scale still selectable', () => {
  const d = P.T.servo; assert.equal(d.props.min, 900); assert.equal(d.props.max, 2100);
  const a = (us, lo, hi) => Math.max(0, Math.min(180, (us - lo) / (hi - lo) * 180)); assert.equal(a(1500, 900, 2100), 90); assert.equal(a(544, 900, 2100), 0); assert.equal(a(2400, 900, 2100), 180);
  assert.ok(d.edit.some((e) => e.k === 'min') && d.edit.some((e) => e.k === 'max'));
});
test('L293D drops VOH = VCC2 − 1.4 V and VOL = 1.2 V at 1 A (TI typ)', () => {
  const B = bat(12), B5 = mk('vcc5'), G = mk('ground'), U = mk('l293d'), RL = R(9.4); const s = sim([B, B5, G, U, RL], [[[B, '+'], [U, 'VS']], [[B5, '+'], [U, 'VSS'], [U, 'EN1'], [U, 'IN1']], [[U, 'OUT1'], [RL, '1']], [[U, 'OUT2'], [RL, '2']], [[U, 'GND1'], [U, 'GND2'], [U, 'GND3'], [U, 'GND4'], [U, 'IN2'], [B, '-'], [B5, 'GND'], [G, 'GND']]], 0.06, 0.01);
  inR(12 - V(s, U, 'OUT1'), 1.3, 1.5, 'high-side drop'); inR(V(s, U, 'OUT2'), 1.1, 1.3, 'low-side drop');
});
test('5×20 fast fuse time-current curve (Littelfuse 217 / IEC 60127)', () => {
  function tb(mult) { const B = bat(10), G = mk('ground'), Fz = mk('fuse', { rating: 1 }), RL = R(10 / mult); const s = new Sim(projFromNets([B, G, Fz, RL], [[[B, '+'], [Fz, '1']], [[Fz, '2'], [RL, '1']], [[RL, '2'], [B, '-'], [G, 'GND']]])); let t = 0; for (; t < 20 && !s.partState(Fz).burned; t += 0.001) s.advance(0.001); return s.partState(Fz).burned ? t : Infinity; }
  assert.equal(tb(1.5), Infinity, 'holds 150 %'); inR(tb(2.1), 0.01, 1800, '210 %'); inR(tb(2.75), 0.01, 2, '275 %'); inR(tb(4), 0.003, 0.3, '400 %'); assert.ok(tb(10) <= 0.02, '1000 % ≤ 20 ms');
});
