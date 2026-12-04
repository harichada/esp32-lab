// Raspberry Pi Pico pinout and the arduino-pico sketch mapping.
// node --test web/tests/pico.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Parts, Sim, Examples, Schematic, Bom } = require('./tools/load-parts');
const { JsSketch } = globalThis.JsSketchMod;
const { ProjectStore } = require('../js/projects.js');
const Pico = require('../js/parts/pico.js');

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

function picoPart(props) {
  return { id: 'pico', type: 'pico', x: 0, y: 0, rot: 0, props: Object.assign({ power: 'usb', variant: 'pico' }, props || {}) };
}

test('the flag is on unless a kill switch turns it off', () => {
  assert.equal(Pico.enabled(), true);
  assert.equal(Parts.T.pico, undefined);
  assert.equal(Examples.BLANK_KINDS.includes('pico'), false);
  assert.deepEqual(Examples.BLANK_KINDS, ['basic', 'esp32']);
  assert.ok(!Examples.LIST.some((row) => String(row[0]).startsWith('pico-')));
  assert.equal(Examples.newBlank('pico').board, 'pico');
  const metaOn = { querySelector: () => ({ getAttribute: () => '1' }) };
  const metaOff = { querySelector: () => ({ getAttribute: () => '0' }) };
  assert.equal(Pico.enabled(metaOn, '?pico=0'), false);
  assert.equal(Pico.enabled(metaOn, '?pico=off'), false);
  assert.equal(Pico.enabled(metaOff, ''), false);
  assert.equal(Pico.enabled(metaOff, '?pico=false'), false);
  assert.equal(Pico.enabled(metaOff, '?pico=no'), false);
  assert.equal(Pico.enabled(null, '?pico=1'), true);
  assert.equal(Pico.enabled(null, '?pico=yes'), true);
  assert.equal(Pico.enabled(metaOn, ''), true);
  assert.equal(Pico.enabled(metaOff, '?pico=1'), true);
  assert.equal(Pico.enabled({ querySelector: () => null }, ''), true);
});

test('installing the board does not change an ESP32 blank', () => {
  Pico._force = true;
  assert.equal(Pico.install(), true);
  assert.equal(Parts.T.pico.type, 'pico');
  assert.deepEqual(Examples.BLANK_KINDS, ['basic', 'esp32']);
  const esp = Examples.newBlank('esp32');
  assert.equal(esp.mode, 'qemu');
  assert.equal(esp.board, undefined);
  assert.deepEqual(esp.parts.map((q) => q.type).sort(), ['breadboard', 'esp32']);
  assert.throws(() => Examples.newBlank('arduino-uno'), /unknown blank kind/);
});

test('the header is the 40-pin Pico pinout, 0.7 inch across the breadboard', () => {
  const pins = Parts.T.pico.pins(picoPart());
  assert.equal(pins.length, 40);
  assert.deepEqual(pins.slice(0, 20).map((p) => p.name), Pico.TOP);
  assert.deepEqual(pins.slice(20).map((p) => p.name), Pico.BOT);
  assert.equal(new Set(pins.map((p) => p.name)).size, 40);
  assert.deepEqual(pins.slice(0, 20).map((p) => p.y), Array(20).fill(0));
  assert.deepEqual(pins.slice(20).map((p) => p.y), Array(20).fill(70));
  assert.deepEqual(pins.slice(0, 20).map((p) => p.x), Pico.TOP.map((_, i) => i * 10));
  for (const hidden of ['GP23', 'GP24', 'GP25', 'GP29']) assert.equal(pins.some((p) => p.name === hidden), false);
  assert.equal(Pico.gpioOf('GP0'), 0);
  assert.equal(Pico.gpioOf('GP26'), 26);
  assert.equal(Pico.gpioOf('GP28'), 28);
  assert.equal(Pico.gpioOf('GND'), -1);
  assert.deepEqual(Pico.ADC, { 26: 0, 27: 1, 28: 2 });
  assert.equal(Parts.T.pico.groups(picoPart()).length, 1);
  assert.deepEqual(Parts.T.pico.groups(picoPart())[0], Pico.GROUNDS);
  assert.equal(Pico.GROUNDS.length, 8);
  const placed = Examples.newBlank('pico').parts.find((p) => p.type === 'pico');
  const world = Parts.T.pico.pins(placed);
  assert.equal(world[20].y - world[0].y, 70);
  assert.equal(Pico.ledBuiltin(picoPart()), 25);
  assert.equal(Pico.ledBuiltin(picoPart({ variant: 'picow' })), 64);
  // Datasheet Figure 2 has USB at the top and GP0 at the upper-left. With the
  // connector rotated onto the left, the corners are:
  const at = Object.fromEntries(pins.map((p) => [p.name, p]));
  assert.deepEqual([at.VBUS.x, at.VBUS.y], [0, 0]);
  assert.deepEqual([at.GP0.x, at.GP0.y], [0, 70]);
  assert.deepEqual([at.GP16.x, at.GP16.y], [190, 0]);
  assert.deepEqual([at.GP15.x, at.GP15.y], [190, 70]);
  assert.deepEqual([at.GND.x, at.GND.y], [20, 70]);
  assert.deepEqual([at.GP28.x, at.GP28.y], [60, 0]);
});

function holeName(proj, x, y) {
  const board = proj.parts.find((p) => p.type === 'breadboard');
  const hit = Parts.T.breadboard.pins(board).find((h) => {
    const w = Parts.pinWorld(board, h);
    return Math.round(w.x) === Math.round(x) && Math.round(w.y) === Math.round(y);
  });
  return hit ? hit.name : '';
}
function seatedPins(proj) {
  const out = [];
  for (const p of proj.parts) {
    if (p.type === 'breadboard') continue;
    for (const pin of Parts.T[p.type].pins(p)) {
      const w = Parts.pinWorld(p, pin);
      out.push({ id: p.id, type: p.type, pin: pin.name, x: w.x, y: w.y, hole: holeName(proj, w.x, w.y) });
    }
  }
  return out;
}

test('Pico Blink toggles the external LED and GP25', async () => {
  const proj = Examples.EX['pico-blink']();
  const pico = proj.parts.find((p) => p.type === 'pico');
  const led = proj.parts.find((p) => p.type === 'led');
  const sim = new Sim(proj);
  const sk = new JsSketch(proj.code, { sim, espPart: pico, serial() {} });
  await sk.start();
  const gp15 = [], gp25 = [], onboard = [], external = [];
  let last15 = null, last25 = null, lastOn = null, lastEx = null;
  for (let f = 0; f < 260; f++) {
    await sk.runUntil((f + 1) * 0.02, (dt) => sim.advance(dt));
    const rt = sim.espRuntime(pico);
    const level15 = rt.pins[15].level;
    const level25 = rt.pins[25].level;
    const on = sim.partState(pico).led ? 1 : 0;
    const bright = sim.partState(led).bright > 0.2 ? 1 : 0;
    if (level15 !== last15) { gp15.push([sk.now, level15]); last15 = level15; }
    if (level25 !== last25) { gp25.push([sk.now, level25]); last25 = level25; }
    if (on !== lastOn) { onboard.push([sk.now, on]); lastOn = on; }
    if (bright !== lastEx) { external.push([sk.now, bright]); lastEx = bright; }
  }
  sk.stop();
  for (const edges of [gp15, gp25, onboard, external]) {
    assert.ok(edges.length >= 4, 'edges ' + JSON.stringify(edges));
    for (let i = 1; i < edges.length; i++) assert.ok(Math.abs(edges[i][0] - edges[i - 1][0] - 1) < 0.05, 'period ' + (edges[i][0] - edges[i - 1][0]));
    assert.ok(edges.some((e) => e[1] === 1) && edges.some((e) => e[1] === 0));
  }
  const off = Parts.T.pico.svg(pico, { led: 0 });
  const on = Parts.T.pico.svg(pico, { led: 1 });
  assert.match(off, /class="pico-led"/);
  assert.match(off, /data-on="0"/);
  assert.match(on, /data-on="1"/);
});

test('every Pico example seats its pins in breadboard holes and the wires conduct', async () => {
  const picoBox = { x0: -10, y0: 52, x1: 226, y1: 138 };
  function overlaps(p) {
    if (p.type === 'pico' || p.type === 'breadboard') return false;
    const pins = Parts.T[p.type].pins(p).map((pin) => Parts.pinWorld(p, pin));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const w of pins) {
      x0 = Math.min(x0, w.x); y0 = Math.min(y0, w.y); x1 = Math.max(x1, w.x); y1 = Math.max(y1, w.y);
    }
    const extra = { led: [-4, -32, 4, 8], resistor: [0, -10, 0, 8], pushbutton: [-6, 0, 6, 10], potentiometer: [-8, -34, 8, 4] };
    const pad = extra[p.type] || [0, 0, 0, 0];
    x0 += pad[0]; y0 += pad[1]; x1 += pad[2]; y1 += pad[3];
    return x0 < picoBox.x1 && picoBox.x0 < x1 && y0 < picoBox.y1 && picoBox.y0 < y1;
  }
  const expectNets = {
    'pico-blink': [
      ['pico', 'GP15', 'R1', '1'],
      ['R1', '2', 'LED1', 'A'],
      ['LED1', 'C', 'pico', 'GND'],
    ],
    'pico-button': [
      ['pico', 'GP15', 'BTN1', '1.r'],
      ['BTN1', '2.r', 'pico', 'GND'],
      ['pico', 'GP16', 'R1', '1'],
      ['R1', '2', 'LED1', 'A'],
      ['LED1', 'C', 'pico', 'GND.3'],
    ],
    'pico-pot': [
      ['POT1', '2', 'pico', '3V3'],
      ['POT1', '1', 'pico', 'GND'],
      ['POT1', 'W', 'pico', 'GP26'],
      ['pico', 'GP15', 'R1', '1'],
      ['R1', '2', 'LED1', 'A'],
      ['LED1', 'C', 'pico', 'GND'],
    ],
  };
  for (const key of ['pico-blink', 'pico-button', 'pico-pot']) {
    const proj = Examples.EX[key]();
    const pins = seatedPins(proj);
    const seen = new Set();
    for (const pin of pins) {
      assert.match(pin.hole, /^[a-j]\d+$/, key + ' ' + pin.id + ' ' + pin.pin + ' at ' + pin.x + ',' + pin.y);
      const mark = pin.hole;
      assert.equal(seen.has(mark), false, key + ' shares ' + mark);
      seen.add(mark);
    }
    assert.equal(proj.parts.some(overlaps), false, key + ' overlaps the Pico');
    const sim = new Sim(JSON.parse(JSON.stringify(proj)));
    sim.advance(0.01);
    assert.equal(sim.warnings.some((w) => /did not converge|SHORT/.test(w.msg)), false, key + ' ' + sim.warnings.map((w) => w.msg).join('; '));
    const byId = Object.fromEntries(proj.parts.map((p) => [p.id, p]));
    const net = (id, name) => sim.pinNet.get(id + ':' + name);
    for (const [a, ap, b, bp] of expectNets[key]) {
      assert.equal(net(a, ap), net(b, bp), key + ' ' + a + '.' + ap + ' != ' + b + '.' + bp);
      assert.ok(net(a, ap) >= 0, key + ' open ' + a + '.' + ap);
    }
    assert.ok(byId.pico);
  }
});

test('the seated Pico button lights the LED, and a released button leaves it dark', async () => {
  const proj = Examples.EX['pico-button']();
  const pico = proj.parts.find((p) => p.type === 'pico');
  const btn = proj.parts.find((p) => p.type === 'pushbutton');
  const led = proj.parts.find((p) => p.type === 'led');
  const sim = new Sim(proj);
  const sk = new JsSketch(proj.code, { sim, espPart: pico, serial() {} });
  await sk.start();
  await sk.runUntil(0.08, (dt) => sim.advance(dt));
  assert.equal(sim.espRuntime(pico).pins[16].level, 0);
  assert.ok((sim.partState(led).bright || 0) < 0.05, 'dark ' + sim.partState(led).bright);
  sim.partState(btn).pressed = true;
  sim.dirty = true;
  await sk.runUntil(0.2, (dt) => sim.advance(dt));
  sk.stop();
  assert.equal(sim.espRuntime(pico).pins[15].level, 0);
  assert.equal(sim.espRuntime(pico).pins[16].level, 1);
  assert.ok(sim.partState(led).bright > 0.2, 'lit ' + sim.partState(led).bright);
});

test('a button on GP15 and analogRead on GP26 follow arduino-pico', async () => {
  const part = picoPart();
  const key = { id: 'k', type: 'key', x: 400, y: 200, rot: 0, props: {} };
  const pot = { id: 'pot', type: 'potentiometer', x: 400, y: 300, rot: 0, props: { r: 10000, pos: 0.5 } };
  const wires = [
    { id: 'w1', a: { x: 190, y: 70 }, b: { x: 400, y: 200 }, color: 'yellow' },
    { id: 'w2', a: { x: 20, y: 70 }, b: { x: 430, y: 200 }, color: 'black' },
    { id: 'w3', a: { x: 40, y: 0 }, b: { x: 400, y: 300 }, color: 'red' },
    { id: 'w4', a: { x: 90, y: 0 }, b: { x: 410, y: 300 }, color: 'yellow' },
    { id: 'w5', a: { x: 20, y: 70 }, b: { x: 420, y: 300 }, color: 'black' },
  ];
  const sim = new Sim({ parts: [part, key, pot], wires });
  const out = [];
  const code = `function setup(){ pinMode(15, INPUT_PULLUP); pinMode(16, OUTPUT); }
function loop(){
  const pressed = digitalRead(15) === 0;
  digitalWrite(16, pressed ? HIGH : LOW);
  globalThis.__btn = digitalRead(15);
  globalThis.__led = 0;
  globalThis.__a = analogRead(26);
  globalThis.__dead = analogRead(15);
  analogReadResolution(12);
  globalThis.__a12 = analogRead(26);
  analogReadResolution(10);
  delay(50);
}`;
  const sk = new JsSketch(code, { sim, espPart: part, serial: (s) => out.push(s) });
  await sk.start();
  await sk.runUntil(0.12, (dt) => sim.advance(dt));
  assert.equal(globalThis.__btn, 1);
  assert.equal(sim.espRuntime(part).pins[16].level, 0);
  assert.equal(globalThis.__dead, 0);
  assert.ok(Math.abs(globalThis.__a - 512) <= 2, '10-bit ' + globalThis.__a);
  assert.ok(Math.abs(globalThis.__a12 - 2048) <= 4, '12-bit ' + globalThis.__a12);
  sim.partState(key).pressed = true; sim.dirty = true;
  await sk.runUntil(0.4, (dt) => sim.advance(dt));
  sk.stop();
  assert.equal(globalThis.__btn, 0);
  assert.equal(sim.espRuntime(part).pins[16].level, 1);
});

test('pico-pot clockwise max reads high and drives the LED', async () => {
  async function sample(pos) {
    const proj = Examples.EX['pico-pot']();
    proj.parts.find((p) => p.type === 'potentiometer').props.pos = pos;
    const pico = proj.parts.find((p) => p.type === 'pico');
    const sim = new Sim(proj);
    const code = `function setup(){ pinMode(15, OUTPUT); }
function loop(){
  globalThis.__raw = analogRead(26);
  analogWrite(15, globalThis.__raw >> 2);
  delay(50);
}`;
    const sk = new JsSketch(code, { sim, espPart: pico, serial() {} });
    await sk.start();
    await sk.runUntil(0.12, (dt) => sim.advance(dt));
    const raw = globalThis.__raw;
    const pwm = sim.espRuntime(pico).pins[15].pwm;
    sk.stop();
    return { raw, pwm };
  }
  const hi = await sample(1);
  const lo = await sample(0);
  assert.ok(hi.raw > 1000, 'clockwise max ' + hi.raw);
  assert.ok(hi.pwm > 0.95, 'LED drive ' + hi.pwm);
  assert.ok(lo.raw < 20, 'counter-clockwise ' + lo.raw);
  assert.ok(lo.pwm < 0.05, 'LED off ' + lo.pwm);
});

test('Pico W lights pin 64 and leaves GP25 dark', async () => {
  const part = picoPart({ variant: 'picow' });
  const sim = new Sim({ parts: [part], wires: [] });
  const sk = new JsSketch('function setup(){ pinMode(LED_BUILTIN, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); }\nfunction loop(){ delay(1000); }', { sim, espPart: part, serial() {} });
  await sk.start();
  await sk.runUntil(0.05, (dt) => sim.advance(dt));
  const rt = sim.espRuntime(part);
  assert.equal(rt.wlLed, 1);
  assert.equal(rt.pins[25].level, 0);
  assert.equal(sim.partState(part).led, 1);
  sk.stop();
  const direct = new Sim({ parts: [part], wires: [] });
  const sk2 = new JsSketch('function setup(){ pinMode(25, OUTPUT); digitalWrite(25, HIGH); }\nfunction loop(){ delay(1000); }', { sim: direct, espPart: part, serial() {} });
  await sk2.start();
  await sk2.runUntil(0.05, (dt) => direct.advance(dt));
  sk2.stop();
  assert.equal(direct.espRuntime(part).pins[25].level, 1);
  assert.equal(direct.espRuntime(part).wlLed, 0);
  assert.equal(direct.partState(part).led, 0);
});

test('an ESP32 sketch still uses GPIO2 when the Pico module is loaded', async () => {
  const esp = { id: 'esp', type: 'esp32', x: 0, y: 0, rot: 0, props: { power: 'usb' } };
  const sim = new Sim({ parts: [esp], wires: [] });
  const sk = new JsSketch('function setup(){ pinMode(LED_BUILTIN, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); }\nfunction loop(){ delay(10); }', { sim, espPart: esp, serial() {} });
  await sk.start();
  assert.equal(sim.espRuntime(esp).pins[2].level, 1);
  assert.equal(sim.espRuntime(esp).pins[25].level, 0);
  sk.stop();
});

test('Pico projects keep their board through save and load, and tidy can draw the symbol', () => {
  const blank = Examples.newBlank('pico');
  assert.equal(blank.mode, 'js');
  assert.equal(blank.board, 'pico');
  assert.deepEqual(blank.parts.map((q) => q.type).sort(), ['breadboard', 'pico']);
  const store = new ProjectStore(mem(), null);
  const saved = store.importJson(JSON.parse(JSON.stringify(blank)));
  const got = store.get(saved.id);
  assert.equal(got.board, 'pico');
  assert.equal(got.mode, 'js');
  assert.equal(got.parts.find((q) => q.type === 'pico').props.variant, 'pico');
  const espSaved = store.importJson(JSON.parse(JSON.stringify(Examples.newBlank('esp32'))));
  const espGot = store.get(espSaved.id);
  assert.equal(espGot.board, undefined);
  assert.equal(espGot.mode, 'qemu');
  for (const key of ['pico-blink', 'pico-button', 'pico-pot']) {
    const proj = Examples.EX[key]();
    assert.equal(proj.board, 'pico');
    assert.equal(proj.mode, 'js');
    const model = Schematic.layout(proj);
    const sym = model.symbols.find((s) => s.part && s.part.type === 'pico');
    assert.ok(sym, key);
    assert.equal(sym.kind, 'BOX');
    assert.ok(sym.terms.some((t) => t.dir === 'l'), key + ' left');
    assert.ok(sym.terms.some((t) => t.dir === 'r'), key + ' right');
    assert.ok(sym.terms.some((t) => t.name === 'GND'), key + ' gnd');
    assert.equal(model.sheetFallback, false);
    const sim = new Sim(JSON.parse(JSON.stringify(proj)));
    sim.advance(0.02);
    assert.equal(sim.warnings.some((w) => /did not converge/.test(w.msg)), false, key);
  }
  const rows = Bom.list(Examples.EX['pico-blink']());
  assert.ok(rows.some((r) => /Raspberry Pi Pico/.test(r.name)));
  assert.equal(rows.some((r) => /ESP32 dev board/.test(r.name)), false);
  const espRows = Bom.list(Examples.newBlank('esp32'));
  assert.ok(espRows.some((r) => /ESP32 dev board/.test(r.name)));
});

test('switching a Pico project between the emulator and JavaScript rewrites only the lab\'s own starter sketches', () => {
  for (const key of ['pico-blink', 'pico-button']) {
    const js = Examples.EX[key]().code;
    const cpp = Pico.counterpart(js, 'qemu');
    assert.match(cpp, /^void setup\(\) \{/m, key);
    assert.match(cpp, /^void loop\(\) \{/m, key);
    assert.doesNotMatch(cpp, /\bfunction\b|===/, key);
    assert.equal(Pico.counterpart(cpp, 'js'), js, key);
  }
  assert.match(Pico.counterpart(Examples.EX['pico-blink']().code, 'qemu'), /^const int LED_PIN = 15;$/m);
  const blank = Pico.blank().code;
  assert.equal(Pico.counterpart(blank, 'qemu'), 'void setup() {\n}\n\nvoid loop() {\n}\n');
  // Anything the user has written, and the analog example (analog input is not emulated), is left alone.
  assert.equal(Pico.counterpart(blank + '// mine\n', 'qemu'), null);
  assert.equal(Pico.counterpart(Examples.EX['pico-pot']().code, 'qemu'), null);
  assert.equal(Pico.counterpart(blank, 'js'), null);
  assert.equal(Pico.counterpart(blank, 'circuit'), null);
});
