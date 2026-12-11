// “Oscilloscope probe” parts from the Parts Library must register on the Scope the moment they are placed and wired while the
// circuit runs (Instruments.setProject only ran on project load, so the Scope kept saying NO PROBES).
// node --test web/tests/scope_part_probes.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { P, Sim, mk, projFromNets } = require('./tools/part-helpers');
for (const f of ['scope.js']) require('../js/' + f);
const I = globalThis.Instruments;

// 9 V battery → 1 k / 1 k divider (mid at 2.5 V) with two scope probe parts: CH1 on the supply, CH2 on the divider midpoint.
function rig(chA = 1, chB = 2) {
  const G = mk('ground'), B = mk('battery9v'), R1 = mk('resistor', { r: 1000 }), R2 = mk('resistor', { r: 1000 }), C = mk('capacitor', { c: '1u' });
  const S1 = mk('scope', { ch: chA }), S2 = mk('scope', { ch: chB });
  const project = projFromNets([G, B, R1, R2, C, S1, S2], [
    [[G, 'GND'], [B, '-'], [R2, '2'], [C, '2']], [[B, '+'], [R1, '1'], [S1, 'P']], [[R1, '2'], [R2, '1'], [C, '1'], [S2, 'P']],
  ]);
  // take the probe parts and their wires back off the canvas: they get “placed” later, while the sim is running
  const pinPos = (q) => P.pinWorld(q, P.T.scope.pins(q)[0]), at = (w, q) => { const a = pinPos(q); return (w.a.x === a.x && w.a.y === a.y) || (w.b.x === a.x && w.b.y === a.y); };
  const late = { parts: [S1, S2], wires: project.wires.filter((w) => at(w, S1) || at(w, S2)) };
  project.parts = project.parts.filter((q) => q !== S1 && q !== S2); project.wires = project.wires.filter((w) => !late.wires.includes(w));
  return { project, late, S1, S2, B };
}
const place = (sim, late, ...ps) => { for (const q of ps) sim.project.parts.push(q); for (const w of late.wires) if (ps.some((q) => { const a = P.pinWorld(q, P.T.scope.pins(q)[0]); return (w.a.x === a.x && w.a.y === a.y) || (w.b.x === a.x && w.b.y === a.y); })) sim.project.wires.push(w); sim.topoDirty = true; };
const run = (sim, n = 40) => { for (let i = 0; i < n; i++) sim.advance(0.01); };

test('two Scope probe parts placed and wired while running appear on CH1 / CH2 and record their nets', () => {
  const { project, late, S1, S2 } = rig(), sim = new Sim(project);
  I.setProject(project, sim); run(sim, 10);
  assert.ok(!I.ch.some((c) => c.on), 'nothing probed yet: NO PROBES');
  place(sim, late, S1, S2); run(sim);
  assert.ok(I.ch[0].on && I.ch[1].on, 'CH1 and CH2 are on'); assert.ok(!I.ch[2].on && !I.ch[3].on);
  assert.deepEqual([I.ch[0].probe.kind, I.ch[0].probe.ch, I.ch[1].probe.ch], ['probe', 1, 2]);
  assert.equal(I.ch[0].fromPart, S1.id); assert.equal(I.ch[1].fromPart, S2.id);
  assert.ok(I.ch[0].buf.n > 10 && I.ch[1].buf.n > 10, 'samples arrive: ' + I.ch[0].buf.n);
  const v1 = I.ch[0].buf.last(), v2 = I.ch[1].buf.last();
  assert.ok(Math.abs(v1 - sim.pinVoltage(S1, 'P')) < 1e-4 && v1 > 8, 'CH1 reads the supply: ' + v1);
  assert.ok(Math.abs(v2 - v1 / 2) < 0.05, 'CH2 reads the divider midpoint: ' + v2 + ' vs ' + v1 / 2);
  assert.equal(I.trig.src, 1, 'trigger follows the first live channel');
});

test('changing a probe part channel moves it; deleting it takes it off the Scope', () => {
  const { project, late, S1, S2 } = rig(), sim = new Sim(project);
  I.setProject(project, sim); place(sim, late, S1, S2); run(sim, 10);
  S2.props.ch = 3; sim.dirty = true; run(sim, 5);
  assert.ok(I.ch[0].on && !I.ch[1].on && I.ch[2].on && I.ch[2].fromPart === S2.id, 'CH2 → CH3');
  sim.project.parts = sim.project.parts.filter((q) => q !== S1); sim.dirty = true; sim.topoDirty = true; run(sim, 5);
  assert.ok(!I.ch[0].on && I.ch[0].probe === null && I.ch[2].on, 'deleted probe part leaves the Scope');
});

test('Inspector-pinned probes are never taken over or removed by probe parts', () => {
  const { project, late, S1, S2 } = rig(), sim = new Sim(project);
  I.setProject(project, sim); run(sim, 5);
  I.probe({ kind: 'pin', part: 'x', pin: 'p' }, 1);   // pinned by hand (Inspector Probe button) on CH1
  place(sim, late, S1, S2); run(sim, 10);
  assert.equal(I.ch[0].probe.kind, 'pin', 'CH1 stays the pinned probe'); assert.ok(!I.ch[0].fromPart);
  assert.ok(I.ch[1].on && I.ch[1].fromPart === S2.id, 'the part on CH2 still registers');
  sim.project.parts = sim.project.parts.filter((q) => q !== S1 && q !== S2); sim.dirty = true; sim.topoDirty = true; run(sim, 5);
  assert.ok(I.ch[0].on && I.ch[0].probe.kind === 'pin', 'pinned probe survives deleting the probe parts'); assert.ok(!I.ch[1].on);
  I.unprobe(1);
});

test('projects that already contain probe parts still load them (setProject) and stay in sync afterwards', () => {
  const { project, late, S1, S2 } = rig(); project.parts.push(S1, S2); project.wires.push(...late.wires);
  const sim = new Sim(project); I.setProject(project, sim);
  assert.ok(I.ch[0].on && I.ch[1].on && I.ch[0].fromPart === S1.id); run(sim, 20);
  assert.ok(I.ch[0].buf.n > 10 && I.ch[1].buf.n > 10);
  const n0 = I.ch[0].buf.n; run(sim, 5); assert.ok(I.ch[0].buf.n > n0, 'keeps sampling; the per-step sync does not reset the buffer');
  I.setProject({ parts: [], wires: [] }, sim); assert.ok(!I.ch.some((c) => c.on), 'loading an empty project clears the probes');
});
