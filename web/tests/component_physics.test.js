'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { P, Sim, mk, projFromNets, nonFiniteVoltages } = require('./tools/part-helpers');
const V = (s, p, n) => s.pinVoltage(p, n);
const bat = (v, rint = 0.001) => mk('battery', { v, rint });
const R = (r) => mk('resistor', { r, w: 1000 });
function sim(parts, nets, T = 0.05, dt = 0.005) { const s = new Sim(projFromNets(parts, nets)); for (let t = 0; t < T - 1e-12; t += dt) s.advance(dt); return s; }
const inR = (x, lo, hi, m) => assert.ok(x >= lo && x <= hi, m + ': ' + x + ' not in [' + lo + ', ' + hi + ']');
// Bucket 2 — physics upgrades: battery state of charge, CR2032 sag, lamp filament, DC motor electromechanics, PT334
function src(type, props, RL, T, dt = 0.01) { const S = mk(type, props), G = mk('ground'), L = R(RL); const s = new Sim(projFromNets([S, G, L], [[[S, '+'], [L, '1']], [[S, '-'], [L, '2'], [G, 'GND']]])); for (let t = 0; t < T - 1e-12; t += dt) s.advance(dt); assert.equal(nonFiniteVoltages(s, s.project).length, 0); return { v: V(s, S, '+') - V(s, S, '-'), soc: S.props.soc }; }
test('LiPo battery: OCV follows state of charge (4.2 full / 3.7 nominal / 3.0 empty), drains, generic sources untouched', () => {
  inR(src('battery', { soc: 1 }, 1e6, 0.02).v, 4.19, 4.21, 'full'); inR(src('battery', {}, 1e6, 0.02).v, 3.95, 4.1, 'default 85 %');
  inR(src('battery', { soc: 0.2 }, 1e6, 0.02).v, 3.69, 3.71, 'nominal'); inR(src('battery', { soc: 0 }, 1e6, 0.02).v, 2.99, 3.01, 'empty');
  for (const v of [5, 9, 12]) inR(src('battery', { v }, 1e6, 0.02).v, v - 1e-3, v + 1e-3, 'generic ' + v + ' V');
  const d = src('battery', { soc: 0.5, mah: 1 }, 3.8, 1, 0.05); assert.ok(d.soc < 0.3, 'capacity drains: soc ' + d.soc);
});
test('PP3 9 V and AA pack: alkaline discharge curve and rising internal resistance', () => {
  inR(src('battery9v', {}, 1e6, 0.02).v, 8.99, 9.01, '9 V fresh'); inR(src('battery9v', { soc: 0 }, 1e6, 0.02).v, 7.1, 7.3, '9 V depleted');
  const fresh = src('battery9v', {}, 100, 0.02).v, old = src('battery9v', { soc: 0.02 }, 100, 0.02).v; assert.ok(fresh - old > 1.8, 'sags more when depleted: ' + fresh + ' vs ' + old);
  inR(src('aapack', {}, 1e6, 0.02).v, 2.99, 3.01, 'AA×2 fresh'); inR(src('aapack', { soc: 0 }, 1e6, 0.02).v, 1.99, 2.01, 'AA×2 1.0 V/cell'); inR(src('aapack', { n: 4 }, 1e6, 0.02).v, 5.99, 6.01, 'AA×4');
});
test('CR2032 collapses under a heavy 15 Ω load instead of sustaining 100 mA', () => {
  inR(src('coincell', {}, 1e6, 0.02).v, 2.99, 3.01, 'OCV'); inR(src('coincell', {}, 1000, 10).v, 2.7, 2.95, '1 kΩ (≈3 mA)');
  const v0 = src('coincell', {}, 15, 0.01).v, v10 = src('coincell', {}, 15, 10).v; assert.ok(v0 > 1.3 && v10 < 1.0, 'sag ' + v0 + ' → ' + v10);
});
test('incandescent lamp: cold-filament inrush (≈8×) settles to the rated hot current, I ∝ V^0.54', () => {
  const B = bat(6), G = mk('ground'), L = mk('lamp'), Rs = R(0.01); const s = new Sim(projFromNets([B, G, L, Rs], [[[B, '+'], [Rs, '1']], [[Rs, '2'], [L, '1']], [[L, '2'], [B, '-'], [G, 'GND']]])); const tr = []; for (let k = 0; k < 30; k++) { s.advance(0.01); tr.push((V(s, Rs, '1') - V(s, Rs, '2')) / 0.01); }
  inR(tr[0], 1.2, 1.7, 'inrush'); inR(tr[29], 0.195, 0.205, 'hot 200 mA'); assert.ok(!s.partState(L).burned, 'inrush does not blow it');
  const B2 = bat(3), G2 = mk('ground'), L2 = mk('lamp'), R2 = R(0.01); const s2 = new Sim(projFromNets([B2, G2, L2, R2], [[[B2, '+'], [R2, '1']], [[R2, '2'], [L2, '1']], [[L2, '2'], [B2, '-'], [G2, 'GND']]])); for (let k = 0; k < 100; k++) s2.advance(0.01); inR((V(s2, R2, '1') - V(s2, R2, '2')) / 0.01, 0.13, 0.145, 'half voltage');
});
test('DC motor: stall/start-up current V/R, back-EMF spins it up to a 7 % no-load current', () => {
  const B = bat(3), G = mk('ground'), M = mk('motor'), Rs = R(0.01); const s = new Sim(projFromNets([B, G, M, Rs], [[[B, '+'], [Rs, '1']], [[Rs, '2'], [M, '+']], [[M, '-'], [B, '-'], [G, 'GND']]])); const tr = []; for (let k = 0; k < 100; k++) { s.advance(0.01); tr.push((V(s, Rs, '1') - V(s, Rs, '2')) / 0.01); }
  inR(tr[0], 0.3, 0.375, 'start-up'); assert.ok(tr[19] < tr[4] && tr[4] < tr[0], 'current falls as it spins up'); inR(tr[99], 0.022, 0.03, 'no-load'); inR(s.partState(M).w, 0.97, 1.01, 'rated speed');
  assert.ok(tr.every(isFinite));
});
test('PT334: lux → irradiance (7.9e-4 mW/cm² per lux) → IC(ON) ≈ 5 mA per mW/cm², 20 mA cap', () => {
  inR(P.T.phototransistor.il(500) * 1e3, 1.9, 2.1, '500 lux'); inR(P.T.phototransistor.il(1266) * 1e3, 4.9, 5.2, '1 mW/cm²'); assert.equal(P.T.phototransistor.il(1e6), 0.02);
});
