// LabStateBridge: typed events, ordering, isolation, and the telemetry lanes.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createBridge, isFresh, PIN_SLOTS, WIRE_SLOTS } = require('../js/lab/bridge.js');
const { createPublisher } = require('../js/lab/telemetry.js');

test('events carry the schema version, a rising sequence number, and the context', () => {
  let clock = 100;
  const b = createBridge({ now: () => clock++ });
  b.setContext({ sessionId: 's1', boardId: 'esp32' });
  const seen = [];
  b.on('serial', (e) => seen.push(e));
  b.emit('serial', { text: 'a' });
  b.emit('serial', { text: 'b' });
  assert.deepEqual(seen.map((e) => e.seq), [1, 2]);
  assert.deepEqual(seen.map((e) => e.ts), [100, 101]);
  assert.equal(seen[0].v, 1);
  assert.equal(seen[0].sessionId, 's1');
  assert.equal(seen[0].boardId, 'esp32');
  assert.equal(seen[1].payload.text, 'b');
});

test('a payload that fails its check is dropped and never delivered', () => {
  const logged = [];
  const b = createBridge({ log: (msg) => logged.push(msg) });
  let calls = 0;
  b.on('lifecycle', () => calls++);
  assert.equal(b.emit('lifecycle', { state: 'flying', kind: null, text: '' }), null);
  assert.equal(b.emit('lifecycle', null), null);
  assert.equal(b.emit('nope', { x: 1 }), null);
  assert.equal(b.emit('selection', { partId: 3, wireId: null }), null);
  assert.equal(calls, 0);
  assert.equal(b.stats().dropped, 4);
  assert.equal(b.stats().seq, 0);
  assert.equal(logged.length, 4);
  assert.ok(b.emit('lifecycle', { state: 'running', kind: 'qemu', text: 'Running' }));
  assert.equal(calls, 1);
});

test('one failing listener does not stop the others', () => {
  const b = createBridge();
  const got = [];
  b.on('route', () => { throw new Error('boom'); });
  b.on('route', (e) => got.push(e.payload.mode));
  b.emit('route', { mode: 'boards' });
  assert.deepEqual(got, ['boards']);
  assert.equal(b.stats().errors, 1);
});

test('subscribing the same function twice is one subscription, and off() removes it', () => {
  const b = createBridge();
  let calls = 0;
  const fn = () => calls++;
  const off1 = b.on('board', fn);
  const off2 = b.on('board', fn);
  assert.equal(b.stats().listeners, 1);
  b.emit('board', { id: 'pico' });
  assert.equal(calls, 1);
  off1(); off1(); off2();
  assert.equal(b.stats().listeners, 0);
  b.emit('board', { id: 'esp32' });
  assert.equal(calls, 1);
});

test('subscribe and unsubscribe many times leaves no listeners behind', () => {
  const b = createBridge();
  for (let i = 0; i < 500; i++) b.on('netlist', () => {})();
  assert.equal(b.stats().listeners, 0);
});

test('replay hands a late subscriber the last event, and isFresh rejects stale ones', () => {
  const b = createBridge();
  b.emit('lifecycle', { state: 'compiling', kind: null, text: 'Compiling' });
  const last = b.emit('lifecycle', { state: 'running', kind: 'js', text: 'Running' });
  const got = [];
  b.on('lifecycle', (e) => got.push(e.payload.state), { replay: true });
  assert.deepEqual(got, ['running']);
  assert.equal(b.last('lifecycle').seq, last.seq);
  assert.equal(isFresh(last, last.seq - 1), true);
  assert.equal(isFresh(last, last.seq), false);
});

test('an unknown event type cannot be subscribed to', () => {
  const b = createBridge();
  assert.throws(() => b.on('nope', () => {}), /unknown event type/);
});

function fakeSim() {
  const volts = { 1: 3.3, 2: 1.65 };
  const rt = { pins: Array.from({ length: 40 }, () => ({})) };
  rt.pins[2].pwm = 0.25;
  return {
    topoDirty: false,
    pinNet: new Map([['E:3V3', 1], ['E:D2', 2], ['E:GND.1', 0], ['R1:a', 2], ['R1:b', -1]]),
    circuit: { v: (n) => volts[n] || 0 },
    esp: new Map(), espRuntime: () => rt,
    _wireFlow: { w1: { i: 0.012 }, w2: { i: -0.004 } },
    volts, rt,
  };
}
const proj = () => ({
  parts: [{ id: 'E', type: 'esp32' }, { id: 'R1', type: 'resistor' }],
  wires: [{ id: 'w1' }, { id: 'w2' }, { id: 'w3' }],
});
const deps = {
  espGpio: (name) => (name === 'D2' ? 2 : -1),
  pinsOf: (p) => (p.type === 'esp32' ? [{ name: '3V3' }, { name: 'D2' }, { name: 'GND.1' }] : [{ name: 'a' }, { name: 'b' }]),
};

test('the telemetry lanes are typed arrays filled from the solver', () => {
  const b = createBridge();
  const t = b.telemetry;
  assert.ok(t.voltages instanceof Float32Array && t.pwmDuties instanceof Float32Array && t.wireCurrentsMa instanceof Float32Array);
  assert.equal(t.voltages.length, PIN_SLOTS);
  assert.equal(t.wireCurrentsMa.length, WIRE_SLOTS);
  const sim = fakeSim(), p = proj();
  const pub = createPublisher(t, deps);
  pub.publish(sim, p);
  assert.equal(t.rev, 1);
  assert.equal(t.pinCount, 5);
  assert.equal(t.wireCount, 3);
  const slot = (k) => t.pinIndexMap.get(k);
  assert.ok(Math.abs(t.voltages[slot('E:3V3')] - 3.3) < 1e-6);
  assert.ok(Math.abs(t.voltages[slot('E:D2')] - 1.65) < 1e-6);
  assert.equal(t.voltages[slot('E:GND.1')], 0);          // node 0 is ground
  assert.equal(t.voltages[slot('R1:b')], 0);             // unconnected
  assert.equal(t.pwmDuties[slot('E:D2')], 0.25);
  assert.equal(t.pwmDuties[slot('E:3V3')], -1);          // not a GPIO
  assert.equal(t.pwmDuties[slot('R1:a')], -1);           // not an ESP32 pin
  assert.ok(Math.abs(t.wireCurrentsMa[t.wireIndexMap.get('w1')] - 12) < 1e-4);
  assert.ok(Math.abs(t.wireCurrentsMa[t.wireIndexMap.get('w2')] + 4) < 1e-4);
  assert.equal(t.wireCurrentsMa[t.wireIndexMap.get('w3')], 0);
});

test('publishing again reuses the same buffers and only rebuilds when the netlist changes', () => {
  const b = createBridge();
  const t = b.telemetry, sim = fakeSim(), p = proj();
  const pub = createPublisher(t, deps);
  pub.publish(sim, p);
  const buffers = [t.voltages, t.pwmDuties, t.wireCurrentsMa, t.pinIndexMap];
  sim.volts[2] = 0.5; sim.rt.pins[2].pwm = undefined;
  pub.publish(sim, p);
  assert.equal(t.rev, 1);
  assert.deepEqual([t.voltages, t.pwmDuties, t.wireCurrentsMa, t.pinIndexMap], buffers);
  assert.equal(t.voltages[t.pinIndexMap.get('E:D2')], 0.5);
  assert.equal(t.pwmDuties[t.pinIndexMap.get('E:D2')], -1);
  sim.pinNet = new Map(sim.pinNet);          // topology() swaps the map
  p.wires.pop();
  pub.publish(sim, p);
  assert.equal(t.rev, 2);
  assert.equal(t.wireCount, 2);
  assert.equal(t.wireIndexMap.has('w3'), false);
});

test('a circuit larger than the buffers is clamped and reported, not overrun', () => {
  const b = createBridge();
  const t = b.telemetry;
  const sim = fakeSim();
  const big = { parts: [], wires: [] };
  for (let i = 0; i < 300; i++) big.parts.push({ id: 'R' + i, type: 'resistor' });
  const pub = createPublisher(t, deps);
  pub.publish(sim, big);
  assert.equal(t.pinCount, PIN_SLOTS);
  assert.equal(pub.overflowed(), true);
});
