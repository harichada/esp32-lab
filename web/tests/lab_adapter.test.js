// The adapter and the telemetry publisher against the real simulator and a real example circuit.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
for (const f of ['solver.js', 'parts.js', 'parts-art.js', 'sim.js', 'remote_logic.js', 'examples.js', 'basic.js', 'bom.js', 'parts/registry.js', 'parts/sensors.js', 'parts/displays.js', 'parts/examples-sensors-displays.js', 'parts/ics.js', 'parts/passives.js', 'parts/examples-ics.js', 'parts/hwkit.js', 'parts/actuators.js', 'parts/power.js', 'parts/semis.js', 'parts/examples-actuators.js', 'netlist.js', 'schematic.js']) require('../js/' + f);
require('../js/boards.js');
require('../js/lab/diag.js');
const { PIN_SLOTS } = require('../js/lab/bridge.js');
require('../js/lab/telemetry.js');
require('../js/lab/adapter.js');

const { Sim } = globalThis.SimCore;
const bridge = globalThis.LabStateBridge, adapter = globalThis.LabAdapter, diag = globalThis.LabDiag;
const tel = bridge.telemetry;

function appFor(proj) {
  const sim = new Sim(proj);
  sim.advance(0.01);
  return { proj, sim, run: null };
}

test('a breadboard circuit fits the buffers, and every ESP32 pin has a slot', () => {
  const proj = globalThis.Examples.EX.blink();
  assert.ok(proj.parts.some((p) => p.type === 'breadboard'), 'the example uses a breadboard');
  const holes = globalThis.Parts.T.breadboard.pins(proj.parts.find((p) => p.type === 'breadboard')).length;
  assert.ok(holes > PIN_SLOTS, 'its holes alone would overflow the pin lane (' + holes + ')');
  const app = appFor(proj);
  adapter.frame(app);
  const esp = proj.parts.find((p) => p.type === 'esp32');
  assert.ok(tel.pinCount > 30 && tel.pinCount < PIN_SLOTS, 'pinCount ' + tel.pinCount);
  for (const pin of globalThis.Parts.T.esp32.pins(esp)) assert.ok(tel.pinIndexMap.has(esp.id + ':' + pin.name), pin.name);
  assert.equal([...tel.pinIndexMap.keys()].some((k) => k.startsWith(proj.parts.find((p) => p.type === 'breadboard').id + ':')), false);
  assert.equal(tel.wireCount, proj.wires.length);
  assert.equal(diag.dump().some((d) => /more pins than the telemetry buffers/.test(d.msg)), false);
});

test('the published voltages are the solver\'s own numbers', () => {
  const proj = globalThis.Examples.EX.blink();
  const app = appFor(proj);
  adapter.frame(app);
  const esp = proj.parts.find((p) => p.type === 'esp32');
  for (const name of ['3V3', 'GND.1', 'D2', 'VIN']) {
    const got = tel.voltages[tel.pinIndexMap.get(esp.id + ':' + name)];
    assert.ok(Math.abs(got - app.sim.pinVoltage(esp, name)) < 1e-4, name + ' ' + got);
  }
  assert.ok(tel.voltages[tel.pinIndexMap.get(esp.id + ':3V3')] > 3.2);
  // A driven pin shows up on the next frame, with no rebuild.
  const rev = tel.rev;
  const rt = app.sim.espRuntime(esp);
  rt.pinMode(2, 'OUTPUT'); rt.write(2, 1);
  app.sim.advance(0.01);
  adapter.frame(app);
  assert.equal(tel.rev, rev);
  assert.ok(tel.voltages[tel.pinIndexMap.get(esp.id + ':D2')] > 1.5, 'D2 follows the driven level');
  rt.pwm(2, 0.5);
  app.sim.advance(0.01);
  adapter.frame(app);
  assert.equal(tel.pwmDuties[tel.pinIndexMap.get(esp.id + ':D2')], 0.5);
});

test('the publisher never rebuilds the solver: a dirty topology is left for the solver and the frame is skipped', () => {
  const proj = globalThis.Examples.EX.blink();
  const app = appFor(proj);
  adapter.frame(app);
  const rev = tel.rev, pinNet = app.sim.pinNet;
  let calls = 0;
  const real = app.sim.topology.bind(app.sim);
  app.sim.topology = () => { calls++; return real(); };
  app.sim.topoDirty = true;
  adapter.frame(app);
  assert.equal(calls, 0);
  assert.equal(app.sim.topoDirty, true);
  assert.equal(app.sim.pinNet, pinNet);
  assert.equal(tel.rev, rev);
  app.sim.advance(0.01);              // the solver does its own rebuild
  adapter.frame(app);
  assert.equal(tel.rev, rev + 1);
});

test('a fault while reading telemetry is logged once and never reaches the app loop', () => {
  const proj = globalThis.Examples.EX.blink();
  const app = appFor(proj);
  adapter.frame(app);
  diag.clear();
  app.sim.circuit = { v() { throw new Error('solver exploded'); } };
  assert.doesNotThrow(() => adapter.frame(app));
  assert.doesNotThrow(() => adapter.frame(app));
  const errs = diag.dump().filter((d) => d.scope === 'bridge' && d.level === 'error');
  assert.equal(errs.length, 1);
  assert.match(errs[0].msg, /Telemetry could not be read/);
  assert.doesNotThrow(() => adapter.frame(null));
  assert.doesNotThrow(() => adapter.frame({ sim: null, proj: null }));
});

test('status, serial, warnings, and selection become typed events', () => {
  const seen = [];
  const offs = ['lifecycle', 'serial', 'warnings', 'selection'].map((t) => bridge.on(t, (e) => seen.push([e.type, e.payload])));
  adapter.status('run', 'Running', { run: { kind: 'qemu' } });
  adapter.status('busy', 'Compiling', { run: null });
  adapter.status('whatever', null, null);
  adapter.serial('hello\n');
  adapter.warnings([{ id: 'R1', msg: 'too hot' }, { msg: 'short' }]);
  adapter.selected({ part: 'LED1' });
  adapter.selected(null);
  offs.forEach((off) => off());
  assert.deepEqual(seen, [
    ['lifecycle', { state: 'running', kind: 'qemu', text: 'Running' }],
    ['lifecycle', { state: 'compiling', kind: null, text: 'Compiling' }],
    ['lifecycle', { state: 'idle', kind: null, text: '' }],
    ['serial', { text: 'hello\n' }],
    ['warnings', { items: [{ partId: 'R1', text: 'too hot' }, { partId: null, text: 'short' }] }],
    ['selection', { partId: 'LED1', wireId: null }],
    ['selection', { partId: null, wireId: null }],
  ]);
  assert.equal(bridge.stats().dropped, 0);
});
