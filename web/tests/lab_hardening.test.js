// Phase 5: the on-board LED telemetry lane, project-file import limits, and where the new code is wired in.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createBridge } = require('../js/lab/bridge.js');
const { createPublisher } = require('../js/lab/telemetry.js');
const schema = require('../js/lab3d/schema.js');
const pico = require('../js/lab3d/boards/pico.js');
const esp = require('../js/lab3d/boards/esp32-devkit-v1.js');
const { checkImport, IMPORT_LIMITS } = require('../js/projects.js');
const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');

function sim(state) {
  return { topoDirty: false, pinNet: new Map(), circuit: { v: () => 0 }, esp: new Map(), espRuntime: () => undefined, _wireFlow: {}, state: state };
}
const deps = { pinsOf: () => [], hasBoardLed: (p) => p.type === 'pico' };
const project = (parts) => ({ parts: parts, wires: [] });

test('the on-board LED lane carries the level the part model computed, per Pico, with no new buffers', () => {
  const b = createBridge(), t = b.telemetry;
  assert.ok(t.boardLeds instanceof Float32Array);
  assert.equal(t.boardLedCount, 0);
  const state = { P1: { ledBright: 1 }, P2: { ledBright: 0.4 } };
  const s = sim(state), p = project([{ id: 'E', type: 'esp32' }, { id: 'P1', type: 'pico' }, { id: 'R', type: 'resistor' }, { id: 'P2', type: 'pico' }]);
  const pub = createPublisher(t, deps);
  pub.publish(s, p);
  assert.equal(t.boardLedCount, 2);
  assert.deepEqual([...t.boardLedIndexMap], [['P1', 0], ['P2', 1]]);
  assert.equal(t.boardLeds[0], 1);
  assert.ok(Math.abs(t.boardLeds[1] - 0.4) < 1e-6);
  const buffer = t.boardLeds, map = t.boardLedIndexMap, rev = t.rev;
  state.P1.ledBright = 0; state.P2.ledBright = 7;           // out of range is clamped
  pub.publish(s, p);
  assert.equal(t.boardLeds, buffer); assert.equal(t.boardLedIndexMap, map); assert.equal(t.rev, rev);
  assert.deepEqual([t.boardLeds[0], t.boardLeds[1]], [0, 1]);
  // A board with no state yet, a negative level, and NaN all read as off.
  state.P1 = undefined; state.P2.ledBright = -3;
  pub.publish(s, p);
  assert.deepEqual([t.boardLeds[0], t.boardLeds[1]], [0, 0]);
  state.P2.ledBright = NaN;
  pub.publish(s, p);
  assert.equal(t.boardLeds[1], 0);
});

test('removing a Pico clears its slot, and more boards than slots does not overflow', () => {
  const b = createBridge(), t = b.telemetry;
  const state = { P1: { ledBright: 1 }, P2: { ledBright: 1 } };
  const s = sim(state), pub = createPublisher(t, deps);
  pub.publish(s, project([{ id: 'P1', type: 'pico' }, { id: 'P2', type: 'pico' }]));
  assert.deepEqual([t.boardLeds[0], t.boardLeds[1]], [1, 1]);
  pub.publish(s, project([{ id: 'P2', type: 'pico' }]));
  assert.equal(t.boardLedCount, 1);
  assert.deepEqual([...t.boardLedIndexMap], [['P2', 0]]);
  assert.equal(t.boardLeds[1], 0);                          // the freed slot does not keep the old level
  const many = Array.from({ length: t.boardLeds.length + 5 }, (_, i) => ({ id: 'Q' + i, type: 'pico' }));
  pub.publish(sim({}), project(many));
  assert.equal(t.boardLedCount, t.boardLeds.length);
  // Without the option, nothing is tracked: the lane is opt-in for the adapter.
  const b2 = createBridge();
  createPublisher(b2.telemetry, { pinsOf: () => [] }).publish(sim(state), project([{ id: 'P1', type: 'pico' }]));
  assert.equal(b2.telemetry.boardLedCount, 0);
});

test('the Pico schema marks its LED as model-driven, and the ESP32 LEDs are unchanged', () => {
  assert.deepEqual(schema.validate(pico), []);
  assert.deepEqual(schema.validate(esp), []);
  const led = pico.components.find((c) => c.id === 'led');
  assert.equal(led.litByState, true);
  assert.equal(led.litBy, undefined);
  assert.match(led.callout.body, /follows what the sketch writes to GP25/);
  assert.ok(!/no live value/.test(led.callout.body));
  assert.equal(esp.components.find((c) => c.id === 'led-d2').litBy, 'D2');
  assert.ok(!esp.components.some((c) => c.litByState));
  // A schema cannot claim two sources for one LED.
  const bad = JSON.parse(JSON.stringify(pico));
  bad.id = 'bad'; bad.components.find((c) => c.id === 'led').litWhenRunning = true;
  assert.ok(schema.validate(bad).some((e) => /litByState/.test(e)));
  assert.match(read('js/lab/adapter.js'), /hasBoardLed: \(.*\) => part\.type === 'pico'/);
});

const wire = (i) => ({ id: 'w' + i, a: { x: 0, y: 0 }, b: { x: 10, y: 20 }, pts: [{ x: 0, y: 20 }], color: 'green' });
const part = (i) => ({ id: 'r' + i, type: 'resistor', x: 10 * i, y: 0, rot: 0, props: { r: '220' } });
const good = () => ({ name: 'Mine', mode: 'js', code: 'void setup(){}', parts: [part(1), part(2)], wires: [wire(1)] });

test('import accepts ordinary projects, at the limits too', () => {
  assert.equal(checkImport(good()), '');
  assert.equal(checkImport({ parts: [] }), '');                                // no wires at all is an empty circuit
  assert.equal(checkImport({ parts: [{ type: 'led' }], wires: [] }), '');      // ids are optional
  const big = { parts: Array.from({ length: IMPORT_LIMITS.parts }, (_, i) => part(i)), wires: Array.from({ length: IMPORT_LIMITS.wires }, (_, i) => wire(i)) };
  assert.equal(checkImport(big), '');
  const bendy = good(); bendy.wires[0].pts = Array.from({ length: IMPORT_LIMITS.bends }, () => ({ x: 1, y: 2 }));
  assert.equal(checkImport(bendy), '');
  // A third-party diagram: parts and connections, converted later.
  assert.equal(checkImport({ parts: [{ id: 'led1', type: 'wokwi-led' }], connections: [['led1:A', 'esp:D2', 'green', []]] }), '');
  assert.ok(IMPORT_LIMITS.parts >= 200 && IMPORT_LIMITS.wires >= 500, 'the limits leave room for real circuits');
});

test('import refuses too many parts, wires, or bends, and says the number', () => {
  const p = good(); p.parts = Array.from({ length: IMPORT_LIMITS.parts + 1 }, (_, i) => part(i));
  assert.match(checkImport(p), new RegExp('has ' + (IMPORT_LIMITS.parts + 1) + ' parts\\. The most that can be imported is ' + IMPORT_LIMITS.parts));
  const w = good(); w.wires = Array.from({ length: IMPORT_LIMITS.wires + 1 }, (_, i) => wire(i));
  assert.match(checkImport(w), new RegExp('has ' + (IMPORT_LIMITS.wires + 1) + ' wires'));
  const c = { parts: [], connections: new Array(IMPORT_LIMITS.wires + 1).fill(['a:1', 'b:1']) };
  assert.match(checkImport(c), /wires/);
  const b = good(); b.wires[0].pts = new Array(IMPORT_LIMITS.bends + 1).fill({ x: 1, y: 1 });
  assert.match(checkImport(b), /Wire 1 in this file has too many bends/);
  const code = good(); code.code = 'x'.repeat(IMPORT_LIMITS.code + 1);
  assert.match(checkImport(code), /sketch in this file is too large/);
});

test('import refuses damaged shapes without throwing', () => {
  for (const o of [null, undefined, 7, 'text', [], [1, 2]]) assert.match(checkImport(o), /not a project/);
  assert.match(checkImport({}), /no parts list/);
  assert.match(checkImport({ parts: 'many' }), /no parts list/);
  assert.match(checkImport({ parts: [], wires: {} }), /wire list is damaged/);
  assert.match(checkImport({ parts: [null] }), /Part 1 in this file is damaged/);
  assert.match(checkImport({ parts: [{ id: 'a' }] }), /Part 1 in this file is damaged/);                 // no type
  assert.match(checkImport({ parts: [{ type: 'x'.repeat(IMPORT_LIMITS.text + 1) }] }), /Part 1/);
  assert.match(checkImport({ parts: [{ id: 5, type: 'led' }] }), /damaged name/);
  assert.match(checkImport({ parts: [{ id: 'a', type: 'led' }, { id: 'a', type: 'led' }] }), /share the name a/);
  assert.match(checkImport({ parts: [{ type: 'led', props: [1] }] }), /damaged settings/);
  for (const bad of [null, {}, { a: { x: 0, y: 0 } }, { a: { x: 0, y: 0 }, b: { x: '1', y: 0 } }, { a: { x: Infinity, y: 0 }, b: { x: 0, y: 0 } }, { a: { x: 1e9, y: 0 }, b: { x: 0, y: 0 } }, { a: { x: 0, y: 0 }, b: { x: 0, y: 0 }, pts: 'none' }, { a: { x: 0, y: 0 }, b: { x: 0, y: 0 }, pts: [{ x: NaN, y: 0 }] }]) {
    assert.match(checkImport({ parts: [], wires: [bad] }), /Wire 1 in this file/, JSON.stringify(bad));
  }
  assert.match(checkImport({ parts: [], code: 42 }), /sketch/);
  assert.match(checkImport({ parts: [], name: 'n'.repeat(IMPORT_LIMITS.text + 1) }), /name in this file is too long/);
  // Settings: shallow, small, and plain.
  const props = (v) => checkImport({ parts: [{ type: 'led', props: v }] });
  assert.equal(props({ color: 'red', r: 220, on: true, list: [1, 2, 3], nested: { a: { b: 1 } } }), '');
  assert.match(props({ text: 'x'.repeat(IMPORT_LIMITS.propText + 1) }), /damaged settings/);
  assert.match(props({ v: Infinity }), /damaged settings/);
  assert.match(props({ f: 1, a: { b: { c: { d: { e: 1 } } } } }), /damaged settings/);                   // too deep
  assert.match(props(Object.fromEntries(Array.from({ length: IMPORT_LIMITS.props + 1 }, (_, i) => ['k' + i, 1]))), /damaged settings/);
  // Keys that could reach an object's prototype are refused wherever they appear.
  assert.match(checkImport(JSON.parse('{"parts":[],"__proto__":{"x":1}}')), /not a project/);
  assert.match(checkImport(JSON.parse('{"parts":[{"type":"led","constructor":{}}]}')), /Part 1 in this file is damaged/);
  assert.match(checkImport(JSON.parse('{"parts":[{"type":"led","props":{"__proto__":{"polluted":true}}}]}')), /damaged settings/);
  assert.equal({}.polluted, undefined);
  assert.match(checkImport({ parts: [{ type: 'led', x: 'left' }] }), /damaged position/);
  assert.match(checkImport({ parts: [{ type: 'led', y: 1e9 }] }), /damaged position/);
  // Extra source files.
  assert.equal(checkImport({ parts: [], files: { 'util.h': 'int x;' } }), '');
  assert.match(checkImport({ parts: [], files: ['a'] }), /extra source files in this file are damaged/);
  assert.match(checkImport({ parts: [], files: { 'a.h': 5 } }), /extra source file in this file is damaged/);
  assert.match(checkImport({ parts: [], files: Object.fromEntries(Array.from({ length: IMPORT_LIMITS.files + 1 }, (_, i) => ['f' + i + '.h', ''])) }), /extra source files\. The most/);
  assert.match(checkImport({ parts: [], files: { 'big.h': 'x'.repeat(IMPORT_LIMITS.code + 1) } }), /too large to import/);
  // The check reads; it never changes the file's object.
  const g = good(), before = JSON.stringify(g);
  checkImport(g);
  assert.equal(JSON.stringify(g), before);
});

test('the file import path checks size before reading and shape before importing', () => {
  const app = read('js/app.js');
  const at = app.indexOf('function openFile(f, onLoaded)');
  const body = app.slice(at, app.indexOf('// ---------------- third-party diagram.json import', at));
  assert.ok(body.indexOf('f.size > limits.bytes') < body.indexOf('new FileReader()'), 'size is checked before the file is read');
  assert.ok(body.indexOf('check(o)') < body.indexOf('importProject('), 'shape is checked before the import');
  assert.match(body, /rd\.onerror/);
});

test('both file inputs go through the one checked import path', () => {
  const app = read('js/app.js');
  assert.match(app, /\$\('#projImp'\)\.onchange = \(e\) => \{[^\n]*openFile\(f, /);
  assert.match(app, /\$\('#fileIn'\)\.onchange = \(e\) => \{ if \(e\.target\.files\[0\]\) openFile\(/);
  // Stop resets the runtime of the board that ran the sketch, Pico included, so its LED does not stay lit.
  assert.match(app, /const e = sketchPart\(\); if \(e\) app\.sim\.espRuntime\(e\)\.reset\(\)/);
});

test('a mission is tagged only after its project is open, including when that takes a promise', () => {
  const src = read('js/missions.js');
  const at = src.indexOf('function begin(id, keepCode)');
  const body = src.slice(at, src.indexOf('function paintSteps()', at));
  const tag = body.indexOf('app.proj.mission = id'), call = body.indexOf('app.importProject(proj)');
  assert.ok(tag > 0 && call > 0);
  assert.ok(body.indexOf('const finish = ') < tag && tag < call, 'the tag lives inside finish(), which is defined before the import is started');
  assert.match(body, /typeof opened\.then === 'function'\) \{\n\s+const promise = opened\.then\(\(ok\) => \(ok \? finish\(\) : false\)\)/);
  assert.match(body, /if \(pending && pending\.id === id\) return pending\.promise;/);
  assert.equal(body.split('app.proj.mission = id').length, 2, 'there is one place that tags');
});

test('the shared server copy is used only where the server allows it', () => {
  const { ProjectStore } = require('../js/projects.js');
  const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
  const calls = [];
  const store = new ProjectStore(mem(), (url, o) => { calls.push((o && o.method || 'GET') + ' ' + url); return Promise.resolve({ ok: true, json: () => Promise.resolve([]) }); });
  store.serverSync = true;
  assert.equal(store.serverSync, true);                       // unset: allowed, as before this change
  // An old browser setting does not push anything once the server has the copy turned off.
  store.serverAllowed = false;
  assert.equal(store.serverSync, false);
  const before = calls.length;
  store.save({ id: 'p1', name: 'One', parts: [], wires: [] });
  store.remove('p1');
  assert.equal(calls.length, before);
  store.serverAllowed = true;
  assert.equal(store.serverSync, true);
  // The page reads the server's answer from a meta tag and offers the controls only then.
  const app = read('js/app.js');
  assert.match(app, /function serverCopyAllowed\(\) \{ const on = !!document\.querySelector\('meta\[name="public-projects"\]\[content="1"\]'\); store\.serverAllowed = on; return on; \}/);
  assert.match(app, /\$\{serverCopyAllowed\(\) \? `<label title="Also keep a copy[^\n]*id="bFromServer"/);
  assert.ok(!/<meta name="public-projects"/.test(read('index.html')), 'the static page does not claim the server copy is on');
});
