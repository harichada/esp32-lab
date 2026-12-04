// The RP2040 emulator in the lab: the build request, and the runner that joins the chip to the circuit.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

for (const f of ['bus', 'cpu', 'ppb', 'image', 'rom', 'float', 'system', 'gpio', 'xip', 'timer', 'uart', 'usb', 'usbhost', 'machine']) require('../js/rp2040/' + f + '.js');
const RP = require('../js/rp2040/labrun.js');

const ID = '0123456789abcdef';
/** A stand-in for fetch: `routes` maps a URL to a reply, or to a function that throws. */
function fakeFetch(routes, seen) {
  return async (url, init) => {
    if (seen) seen.push({ url, body: init && init.body ? JSON.parse(init.body) : null });
    const r = routes[url];
    if (typeof r === 'function') return r();
    if (!r) return { ok: false, status: 404, json: async () => ({ ok: false }), arrayBuffer: async () => new ArrayBuffer(0) };
    return { ok: r.ok !== false, status: 200, json: async () => r.json, arrayBuffer: async () => Uint8Array.from(r.bytes || []).buffer };
  };
}

test('build asks the server for Pico firmware and returns the bytes', async () => {
  const seen = [];
  const got = await RP.lab.build({
    sketch: 'void setup(){} void loop(){}', files: { 'a.h': '' }, defines: ['X=1'], parts: ['pico'],
    fetch: fakeFetch({ 'api/compile': { json: { ok: true, id: ID, board: 'pico', cached: true, log: 'built' } }, ['api/firmware/' + ID]: { bytes: [1, 2, 3] } }, seen),
  });
  assert.deepEqual(seen[0].body, { sketch: 'void setup(){} void loop(){}', files: { 'a.h': '' }, defines: ['X=1'], board: 'pico', parts: ['pico'] });
  assert.equal(got.ok, true);
  assert.deepEqual(Array.from(got.bytes), [1, 2, 3]);
  assert.equal(got.cached, true);
  assert.equal(got.log, 'built');
});

test('build reports a compile error, a missing compiler, a wrong answer, a missing file and an unreachable server', async () => {
  const sketch = 'x';
  let got = await RP.lab.build({ sketch, fetch: fakeFetch({ 'api/compile': { json: { ok: false, log: 'sketch.ino:1: error' } } }) });
  assert.deepEqual(got, { ok: false, reason: 'compile', log: 'sketch.ino:1: error' });
  got = await RP.lab.build({ sketch, fetch: fakeFetch({ 'api/compile': { json: { ok: false, reason: 'pico_toolchain', log: 'no compiler' } } }) });
  assert.equal(got.reason, 'pico_toolchain');
  // An ESP32 answer, or an id that is not a build id, is never fetched.
  const seen = [];
  got = await RP.lab.build({ sketch, fetch: fakeFetch({ 'api/compile': { json: { ok: true, id: ID, board: 'esp32' } } }, seen) });
  assert.equal(got.reason, 'server');
  got = await RP.lab.build({ sketch, fetch: fakeFetch({ 'api/compile': { json: { ok: true, id: '../../etc/passwd', board: 'pico' } } }, seen) });
  assert.equal(got.reason, 'server');
  assert.equal(seen.length, 2);
  got = await RP.lab.build({ sketch, fetch: fakeFetch({ 'api/compile': { json: { ok: true, id: ID, board: 'pico', log: 'l' } } }) });
  assert.equal(got.reason, 'firmware');
  got = await RP.lab.build({ sketch, fetch: fakeFetch({ 'api/compile': () => { throw new Error('down'); } }) });
  assert.equal(got.reason, 'offline');
});

// ---------------- real firmware on the runner ----------------
const CLI = process.env.ARDUINO_CLI || path.join(os.homedir(), '.esp32lab/bin/arduino-cli');
function hasPicoCore() {
  try { return /rp2040:rp2040/.test(execFileSync(CLI, ['core', 'list'], { encoding: 'utf8', timeout: 30000 })); } catch (e) { return false; }
}
const skip = hasPicoCore() ? false : 'no Pico toolchain on this machine (arduino-cli with the rp2040:rp2040 core)';
function build(name) {
  const dir = path.join(__dirname, 'rp2040_sketches', name), src = fs.readFileSync(path.join(dir, name + '.ino'));
  const out = path.join(os.tmpdir(), 'esp32lab-rp2040-tests', name + '-' + crypto.createHash('sha1').update(src).digest('hex').slice(0, 12));
  const uf2 = path.join(out, name + '.ino.uf2');
  if (!fs.existsSync(uf2)) execFileSync(CLI, ['compile', '--fqbn', 'rp2040:rp2040:rpipico', '--output-dir', out, dir], { stdio: 'pipe', timeout: 600000 });
  return new Uint8Array(fs.readFileSync(uf2));
}
/** The parts of the lab's simulator the runner uses. `wired` maps a GPIO number to the level the circuit holds it at. */
function fakeSim(wired) {
  const rt = { pins: [], pinInput: new Array(40).fill(0), version: 0 };
  for (let g = 0; g < 40; g++) rt.pins.push({ out: false, level: 0, pu: false, pd: false, muxpu: false, muxpd: false });
  const pinNet = new Map();
  for (const g of Object.keys(wired || {})) { pinNet.set('P1:GP' + g, 5 + Number(g)); rt.pinInput[Number(g)] = wired[g]; }
  return { rt, sim: { espRuntime: () => rt, pinNet } };
}

test('runner: Blink drives the onboard LED into the circuit record, prints, and keeps circuit time in step', { skip }, async () => {
  const { rt, sim } = fakeSim();
  let text = '', circuit = 0; const errors = []; const led = [];
  const runner = RP.lab.createRunner({ sim, part: { id: 'P1', type: 'pico' }, serial: (t) => { text += t; }, onError: (m) => errors.push(m), now: () => 0 });
  assert.equal(runner.running, false);
  runner.load(build('Blink'));
  assert.equal(runner.running, true);
  for (let frame = 0; frame < 130; frame++) {                               // 2.6 emulated seconds in 20 ms frames
    await runner.runUntil(runner.now + 0.02, (h) => { circuit += h; });
    const p = rt.pins[25];
    if (p.out && (!led.length || led[led.length - 1] !== p.level)) led.push(p.level);
  }
  assert.deepEqual(errors, []);
  assert.ok(Math.abs(runner.now - 2.6) < 1e-6, 'emulated time ' + runner.now);
  assert.ok(Math.abs(circuit - runner.now) < 1e-6, 'the circuit was moved on by the same time: ' + circuit);
  assert.ok(led.length >= 3 && led.includes(1) && led.includes(0), 'the LED went on and off: ' + led.join(','));
  assert.ok(rt.version > 0, 'the solver was told the pins changed');
  assert.ok(text.length > 0, 'the program printed');
  runner.stop();
  assert.equal(runner.running, false);
});

test('runner: a frame that runs out of wall-clock time stops early and emulated time falls behind', { skip }, async () => {
  const { sim } = fakeSim();
  let clock = 0, circuit = 0;
  const runner = RP.lab.createRunner({ sim, part: { id: 'P1', type: 'pico' }, serial: () => {}, onError: () => {}, now: () => (clock += 5) });
  runner.load(build('Blink'));
  await runner.runUntil(0.05, (h) => { circuit += h; });
  assert.ok(runner.now > 0 && runner.now < 0.05, 'stopped part way: ' + runner.now);
  assert.ok(Math.abs(circuit - runner.now) < 1e-9);
});

test('runner: text typed into the monitor reaches a program reading USB Serial', { skip }, async () => {
  const { sim } = fakeSim();
  let text = '';
  const runner = RP.lab.createRunner({ sim, part: { id: 'P1', type: 'pico' }, serial: (t) => { text += t; }, onError: (m) => { throw new Error(m); }, now: () => 0 });
  runner.load(build('UsbSerial'));
  for (let i = 0; i < 150 && runner.machine.usb.state() !== 'ready'; i++) await runner.runUntil(runner.now + 0.02, () => {});
  assert.equal(runner.machine.usb.state(), 'ready');
  const before = text.length;
  assert.equal(runner.write('ping\n'), true);
  for (let i = 0; i < 50; i++) await runner.runUntil(runner.now + 0.02, () => {});
  assert.match(text.slice(before), /got p\r?\n(?:tick \d+\r?\n)*got i\r?\n(?:tick \d+\r?\n)*got n\r?\n(?:tick \d+\r?\n)*got g/);
});

test('runner: a pin on the ground net is a real connection, and a pin with no header position is left alone', { skip }, async () => {
  const { rt, sim } = fakeSim({ 15: 0, 14: 1 });
  sim.pinNet.set('P1:GP15', 0);                                             // net 0 is ground
  const calls = [];
  const runner = RP.lab.createRunner({ sim, part: { id: 'P1', type: 'pico' }, serial: () => {}, onError: () => {}, now: () => 0 });
  const real = runner.machine.gpio.setInput;
  runner.machine.gpio.setInput = (g, v) => { calls.push([g, v]); real(g, v); };
  runner.load(build('Blink'));
  const first = new Map(calls);
  assert.equal(first.get(15), 0, 'grounded pin is driven low');
  assert.equal(first.get(14), 1);
  assert.equal(first.get(23), -1, 'GP23 has no header pin');
  assert.equal(first.has(25), false, 'the LED pin is never driven from the circuit');
  // Nothing changed in the circuit, so later frames put no levels on the chip again.
  calls.length = 0;
  for (let i = 0; i < 20; i++) await runner.runUntil(runner.now + 0.02, () => {});
  assert.deepEqual(calls, []);
  rt.pinInput[14] = 0;
  await runner.runUntil(runner.now + 0.02, () => {});
  assert.deepEqual(calls, [[14, 0]]);
});
