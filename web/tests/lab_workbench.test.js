// Phase 2: jumper-wire geometry, the stimulus table against the real part library, the bridge's
// command lane, and proof that a stimulus value is what the solver and emulators read.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
for (const f of ['solver.js', 'parts.js', 'parts-art.js', 'sim.js', 'remote_logic.js', 'examples.js', 'basic.js', 'bom.js', 'parts/registry.js', 'parts/sensors.js', 'parts/displays.js', 'parts/examples-sensors-displays.js', 'parts/ics.js', 'parts/passives.js', 'parts/examples-ics.js', 'parts/hwkit.js', 'parts/actuators.js', 'parts/power.js', 'parts/semis.js', 'parts/examples-actuators.js', 'netlist.js', 'schematic.js']) require('../js/' + f);
require('../js/boards.js');
require('../js/lab/diag.js');
const { createBridge } = require('../js/lab/bridge.js');
require('../js/lab/telemetry.js');
const stimuli = require('../js/lab/stimuli.js');
require('../js/lab/adapter.js');
const { colour } = require('../js/lab3d/engine.js');
const wires = require('../js/lab3d/wires.js');
const schema = require('../js/lab3d/schema.js');
const esp = require('../js/lab3d/boards/esp32-devkit-v1.js');
const pico = require('../js/lab3d/boards/pico.js');

const P = globalThis.Parts, { Sim } = globalThis.SimCore;
const web = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(web, p), 'utf8');
const fresh = (type, props) => ({ id: type + '1', type, x: 0, y: 0, rot: 0, props: Object.assign(JSON.parse(JSON.stringify(P.T[type].props || {})), props || {}) });

/** Heights go up once and come down once: no second hump anywhere. @param {number[]} ys */
function oneHump(ys) {
  let falling = false;
  for (let i = 1; i < ys.length; i++) {
    if (ys[i] < ys[i - 1] - 1e-9) falling = true;
    else if (falling && ys[i] > ys[i - 1] + 1e-9) return false;
  }
  return true;
}
/** The sharpest turn between neighbouring steps of the path, in degrees. @param {number[][]} pts */
function sharpestTurn(pts) {
  let worst = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const u = [0, 1, 2].map((k) => pts[i][k] - pts[i - 1][k]), v = [0, 1, 2].map((k) => pts[i + 1][k] - pts[i][k]);
    const lu = Math.hypot(...u), lv = Math.hypot(...v);
    assert.ok(lu > 1e-6 && lv > 1e-6, 'no two control points sit on top of each other');
    worst = Math.max(worst, Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (lu * lv)))) * 180 / Math.PI);
  }
  return worst;
}

test('a cable starts and ends on top of its two connectors, leaves them straight up and makes one arch', () => {
  const a = { x: 0, y: 8.5, z: 0 }, b = { x: 60, y: 8.5, z: 0 };
  const pts = wires.controlPoints(a, b, []);
  assert.deepEqual(pts[0], [0, 8.5 + wires.CONN_H, 0]);
  assert.deepEqual(pts[pts.length - 1], [60, 8.5 + wires.CONN_H, 0]);
  assert.deepEqual([pts[1][0], pts[1][2]], [0, 0], 'the cable leaves housing A straight up');
  assert.deepEqual([pts[pts.length - 2][0], pts[pts.length - 2][2]], [60, 0], 'and enters housing B straight down');
  const ys = pts.map((p) => p[1]);
  assert.ok(Math.max(...ys) > ys[0] + 4, 'the cable arches above the connectors');
  assert.ok(oneHump(ys), 'one arch, no dip in the middle');
  for (const p of pts) assert.ok(p[1] >= 8.5 + wires.CONN_H - 1e-9, 'no point dips into the board');
  for (const p of pts) assert.ok(Math.abs(p[2]) < 1e-9, 'a straight wire stays straight seen from above');
});

test('a cable with bend points follows them with rounded corners and still makes one arch', () => {
  const bend = { x: 40, z: 0 };
  const pts = wires.controlPoints({ x: 0, y: 0, z: 0 }, { x: 40, y: 0, z: 30 }, [bend]);
  const near = Math.min(...pts.map((p) => Math.hypot(p[0] - bend.x, p[2] - bend.z)));
  assert.ok(near < 4, 'the cable passes close to the bend (' + near.toFixed(2) + ' mm)');
  assert.ok(!pts.some((p) => p[0] === bend.x && p[2] === bend.z), 'but rounds the corner instead of turning on the spot');
  assert.ok(oneHump(pts.map((p) => p[1])), 'a bend is not a second peak');
  for (const p of pts) assert.ok(p[0] >= -1e-9 && p[0] <= 40 + 1e-9 && p[2] >= -1e-9 && p[2] <= 30 + 1e-9, 'the cable does not swing outside its route');
});

test('many bends close together neither loop the cable nor make it wave', () => {
  // A staircase like the 2D editor's right-angle routing, with steps shorter than the corner rounding.
  const bends = [{ x: 6, z: 0 }, { x: 6, z: 5 }, { x: 12, z: 5 }, { x: 12, z: 10 }, { x: 50, z: 10 }, { x: 50, z: 12 }, { x: 52, z: 12 }];
  const pts = wires.controlPoints({ x: 0, y: 2, z: 0 }, { x: 52, y: 6, z: 40 }, bends);
  assert.ok(oneHump(pts.map((p) => p[1])), 'one arch over the whole route');
  // Away from the two vertical ends, neighbouring steps never turn sharply: that is what reads as smooth.
  assert.ok(sharpestTurn(pts.slice(1, -1)) < 60, 'no kink');
  // Evenly spaced control points keep the spline from overshooting into loops.
  const inner = pts.slice(2, -2), steps = inner.slice(1).map((p, i) => Math.hypot(p[0] - inner[i][0], p[2] - inner[i][2]));
  assert.ok(Math.max(...steps) / Math.min(...steps) < 1.5, 'control points are evenly spaced along the route');
});

test('a long cable still follows its bends, and odd wire data never breaks the path', () => {
  // However long the wire, the corner is rounded by the same few millimetres.
  for (const span of [120, 500, 1500]) {
    const bend = { x: span, z: 0 };
    const pts = wires.controlPoints({ x: 0, y: 0, z: 0 }, { x: span, y: 0, z: span * 0.6 }, [bend]);
    const near = Math.min(...pts.map((p) => Math.hypot(p[0] - bend.x, p[2] - bend.z)));
    assert.ok(near < 4, 'a ' + span + ' mm wire passes close to its bend (' + near.toFixed(2) + ' mm)');
    assert.ok(oneHump(pts.map((p) => p[1])));
  }
  const a = { x: 0, y: 0, z: 0 }, b = { x: 30, y: 0, z: 0 }, plain = wires.controlPoints(a, b, []);
  // A bend given twice counts once.
  assert.deepEqual(wires.controlPoints(a, b, [{ x: 10, z: 8 }, { x: 10, z: 8 }]), wires.controlPoints(a, b, [{ x: 10, z: 8 }]));
  // Bends that are not numbers are left out, as if they were not there.
  const junk = /** @type {any} */ ([{ x: Infinity, z: 0 }, { x: NaN, z: 3 }, null, { z: 4 }, { x: '12', z: 0 }]);
  assert.deepEqual(wires.controlPoints(a, b, junk), plain);
  // A wire that doubles back on itself, and one with both ends in one place, still give a usable path.
  const back = wires.controlPoints({ x: 0, y: 0, z: 0 }, { x: 60, y: 0, z: 0 }, [{ x: 100, z: 0 }]);
  const spot = wires.controlPoints({ x: 5, y: 0, z: 5 }, { x: 5, y: 0, z: 5 }, []);
  for (const path of [back, spot]) {
    for (const p of path) assert.ok(p.every(Number.isFinite));
    sharpestTurn(path);   // asserts no two neighbouring points coincide
    assert.ok(Math.max(...path.map((p) => p[1])) > wires.CONN_H + 4, 'it still arches');
    assert.ok(Math.min(...path.map((p) => p[1])) >= wires.CONN_H - 1e-9);
  }
  assert.ok(Math.max(...back.map((p) => p[0])) > 90, 'the doubled-back wire still goes out to its bend');
});

test('a cable is drawn in the colour picked in the 2D editor, not a paler one', () => {
  // The renderer lights in linear colour and encodes to sRGB on the way out. A palette value handed over
  // as it is gets encoded twice and comes out washed: red #ff4d4d turns pink.
  const toScreen = (/** @type {number} */ v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
  for (const hex of [0xff4d4d, 0x3ddc84, 0x4d8dff, 0xffd23d, 0x1b1b1b, 0xe8e8e8, 0x000000, 0xffffff]) {
    const lin = wires.cableColor(hex);
    assert.equal(lin.length, 3);
    const back = lin.map((v) => Math.round(toScreen(v) * 255));
    assert.deepEqual(back, [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255], '#' + hex.toString(16).padStart(6, '0') + ' comes back as itself after output encoding');
  }
  const red = wires.cableColor(0xff4d4d);
  assert.ok(red[1] < 0.1 && red[2] < 0.1, 'the green and blue in red stay low, so it reads as red');
});

test('the tone curve keeps a colour as it is, and a bright one keeps its hue instead of going pale', () => {
  // Below the knee the curve changes nothing: after the exposure gain, a colour keeps its hue and saturation.
  for (const c of [[0, 0, 0], [0.5, 0.1, 0.1], [0.8, 0.8, 0.8], [0.02, 0.79, 0.05]]) assert.deepEqual(colour.trueColour(c), c);
  // A strongly lit red: still clearly red, never brighter than the screen can show.
  const red = colour.trueColour([1.4, 0.07, 0.07]);
  assert.ok(red[0] <= 1 && red[0] > 0.9);
  assert.ok(red[1] < 0.35 && red[2] < 0.35, 'green and blue stay well below red: ' + red.map((v) => v.toFixed(2)).join(' '));
  assert.ok(Math.abs(red[1] - red[2]) < 1e-9, 'equal channels stay equal, so the hue does not turn');
  // Brighter in gives brighter out, without a jump at the knee.
  let last = 0;
  for (let v = 0; v <= 6; v += 0.01) { const out = colour.trueColour([v, v / 2, 0])[0]; assert.ok(out >= last - 1e-9 && out <= 1); last = out; }
  assert.ok(Math.abs(colour.trueColour([0.8001, 0, 0])[0] - 0.8) < 1e-3);
  // Far past what the screen can show: a lit red LED stays red, and bare metal under the lamps goes to white, not cream.
  const lit = colour.trueColour([3, 0.07, 0.07]);
  assert.ok(lit[0] > 0.95 && lit[1] < 0.2 && lit[2] < 0.2, 'a very bright red stays red: ' + lit.map((v) => v.toFixed(2)).join(' '));
  const metal = colour.trueColour([1.84, 1.87, 1.65]);
  assert.ok(Math.max(...metal) - Math.min(...metal) < 0.05, 'a bright near-white goes to white: ' + metal.map((v) => v.toFixed(2)).join(' '));
});

test('the tone curve is put into the renderer once, and a renderer without the hook keeps its own curve', () => {
  const stock = 'uniform float toneMappingExposure;\nvec3 CustomToneMapping( vec3 color ) { return color; }\n';
  const T = { CustomToneMapping: 5, ShaderChunk: { tonemapping_pars_fragment: stock } };
  assert.equal(colour.useTrueColour(T), true);
  const once = T.ShaderChunk.tonemapping_pars_fragment;
  assert.ok(once.includes(colour.glsl) && !once.includes('{ return color; }'));
  assert.equal(colour.useTrueColour(T), true);
  assert.equal(T.ShaderChunk.tonemapping_pars_fragment, once, 'a second view does not change the source again');
  assert.equal(colour.useTrueColour({ CustomToneMapping: 5, ShaderChunk: { tonemapping_pars_fragment: 'something else' } }), false);
  assert.equal(colour.useTrueColour({ ShaderChunk: {} }), false);
  assert.equal(colour.useTrueColour(null), false);
  // The vendored renderer really has the hook this relies on.
  const vendored = fs.readFileSync(path.join(__dirname, '..', 'vendor', 'three.min.js'), 'utf8');
  assert.ok(vendored.includes('vec3 CustomToneMapping( vec3 color ) { return color; }'));
});

test('saturated part colours are converted for the renderer and the neutral ones are left as tuned', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'lab3d', 'materials.js'), 'utf8');
  for (const name of ['capRed', 'potBase', 'pcbBlue', 'pcbGreen', 'pcbRed', 'pcbPurple', 'oledPcb', 'dhtBlue', 'cds']) assert.match(src, new RegExp(name + ': \\{ color: 0x[0-9a-f]{6}, hue: true'), name);
  for (const name of ['plastic', 'ic', 'tin', 'gold', 'bbBody', 'white']) assert.doesNotMatch(src, new RegExp(name + ': \\{ color: 0x[0-9a-f]{6}, hue: true'), name);
  assert.deepEqual(colour.linearRgb(0xffffff), [1, 1, 1]);
  assert.deepEqual(colour.linearRgb(0x000000), [0, 0, 0]);
  assert.ok(colour.linearRgb(0xd33333)[1] < 0.04, 'the green in the button-cap red drops, so it reads red and not pink');
});

test('longer cables carry more markers, and more current moves them faster, within limits', () => {
  assert.equal(wires.pulseCount(5), 2);
  assert.equal(wires.pulseCount(45), 5);
  assert.equal(wires.pulseCount(500), 8);
  assert.ok(wires.pulseSpeed(0.05) < wires.pulseSpeed(5));
  assert.ok(wires.pulseSpeed(5) < wires.pulseSpeed(100));
  assert.ok(wires.pulseSpeed(1e9) <= 60 && wires.pulseSpeed(0) >= 12);
  assert.equal(wires.SIGNAL, 0x00f0ff);
  assert.equal(wires.POWER, 0xf59e0b);
});

test('the seated board keeps every pin and moves the two rows to the lab spacing', () => {
  // The lab parts put the ESP32 rows 0.9 inch apart and the Pico rows 0.7 inch apart.
  for (const [board, spacing] of [[esp, 22.86], [pico, 17.78]]) {
    const s = schema.seated(board, spacing);
    assert.deepEqual(schema.validate(s), []);
    assert.equal(s.pcb.headerPins, true);
    assert.deepEqual(s.headers.map((h) => h.z), [-spacing / 2, spacing / 2]);
    assert.deepEqual(s.headers.map((h) => h.pins), board.headers.map((h) => h.pins));
    assert.notEqual(s.headers, board.headers, 'the explorer schema is not mutated');
  }
  assert.equal(esp.headers[0].z, -12.7);
});

test('every stimulus control is an input the part\'s own emulator defines, with the same range', () => {
  for (const type of stimuli.TYPES) {
    const def = P.T[type];
    assert.ok(def, type + ' is in the part library');
    const spec = stimuli.forPart(fresh(type), def);
    assert.ok(spec, type);
    assert.equal(spec.sliders.length, stimuli.TABLE[type].sliders.length, type + ': every listed slider exists on the part');
    for (const s of spec.sliders) {
      const e = def.edit.find((q) => q.k === s.key);
      assert.equal(e.t, 'range', type + '.' + s.key);
      assert.equal(s.min, e.min); assert.equal(s.max, e.max);
      assert.ok(s.key in def.props, type + '.' + s.key + ' is a real property');
    }
    if (stimuli.TABLE[type].toggle) assert.ok(spec.toggle, type + ' toggle');
    if (stimuli.TABLE[type].pulse) assert.ok(spec.pulse && def.interactive, type + ' pulse needs an interactive part');
  }
  assert.equal(stimuli.forPart(fresh('resistor'), P.T.resistor), null);
  assert.equal(stimuli.forPart(fresh('led'), P.T.led), null);
});

test('the ranges the addendum asked for are the library\'s ranges where the library has the part', () => {
  const range = (type, key) => { const s = stimuli.forPart(fresh(type), P.T[type]).sliders.find((q) => q.key === key); return [s.min, s.max]; };
  assert.deepEqual(range('hcsr04', 'cm'), [2, 400]);
  assert.deepEqual(range('sound', 'db'), [30, 110]);
  assert.deepEqual(range('soil', 'moist'), [0, 100]);
  assert.deepEqual(range('ldr', 'lux'), [0.1, 10000]);
  assert.deepEqual(range('tilt', 'tilt'), [0, 180]);
  // Every part in the library's Sensors category that has an adjustable input has controls.
  for (const type of Object.keys(P.T)) {
    const d = P.T[type];
    if (d.cat !== 'Sensors' || type === 'irrecv') continue;   // the IR receiver's input is a remote button, pressed on the part
    assert.ok(stimuli.TABLE[type], type + ' has stimulus controls');
  }
  // These two are not in the part library, so the HUD offers nothing for them.
  for (const missing of ['bh1750', 'waterlevel', 'water', 'level']) assert.equal(P.T[missing], undefined, missing);
});

test('slider positions map onto the range and back, on linear and log scales', () => {
  const lin = { min: 2, max: 400, step: 1, log: false }, log = { min: 0.1, max: 10000, step: 0, log: true };
  assert.equal(stimuli.fromUnit(lin, 0), 2);
  assert.equal(stimuli.fromUnit(lin, 1), 400);
  assert.equal(stimuli.fromUnit(lin, 2), 400);
  assert.ok(Math.abs(stimuli.toUnit(lin, stimuli.fromUnit(lin, 0.5)) - 0.5) < 0.01);
  assert.ok(Math.abs(stimuli.fromUnit(log, 0.5) - Math.sqrt(0.1 * 10000)) < 1e-6);
  assert.ok(Math.abs(stimuli.toUnit(log, 100) - 0.6) < 1e-9);
});

test('gravity and attitude are inverses: level is 1 g on Z, and a tilt round-trips', () => {
  const level = stimuli.gravity(0, 0);
  assert.ok(Math.abs(level.ax) < 1e-12 && Math.abs(level.ay) < 1e-12 && Math.abs(level.az - 1) < 1e-12);
  for (const [pitch, roll] of [[30, 0], [0, -45], [20, 60], [-70, 10]]) {
    const g = stimuli.gravity(pitch, roll), back = stimuli.attitude(g.ax, g.ay, g.az);
    assert.ok(Math.abs(back.pitch - pitch) < 1e-6 && Math.abs(back.roll - roll) < 1e-6, pitch + ',' + roll);
    assert.ok(Math.abs(Math.hypot(g.ax, g.ay, g.az) - 1) < 1e-9, 'the vector stays 1 g long');
  }
});

test('the command lane refuses unknown commands, bad payloads, and commands nobody handles', () => {
  const b = createBridge();
  assert.equal(b.command('setProp', { partId: 'A', key: 'cm', value: 5 }), false, 'no handler yet');
  assert.throws(() => b.handle('rm', () => true), /unknown command/);
  const seen = [];
  const off = b.handle('setProp', (c) => { seen.push(c); return true; });
  assert.equal(b.command('setProp', { partId: 'A', key: 'cm', value: 5 }), true);
  assert.equal(b.command('setProp', { partId: 'A', key: 'cm', value: 'far' }), false);
  assert.equal(b.command('setProp', { partId: 7, key: 'cm', value: 5 }), false);
  assert.equal(b.command('setProp', null), false);
  assert.equal(b.command('eval', { code: '1' }), false);
  assert.equal(seen.length, 1);
  b.handle('press', () => { throw new Error('boom'); });
  assert.equal(b.command('press', { partId: 'A', down: true }), false, 'a throwing handler is a refusal, not a crash');
  off();
  assert.equal(b.command('setProp', { partId: 'A', key: 'cm', value: 5 }), false);
});

function appWith(parts) {
  const proj = { parts, wires: [] };
  const app = { proj, sim: new Sim(proj), calls: [] };
  app.cmd = { setProp: (id, k, v) => { const q = proj.parts.find((x) => x.id === id); if (!q || !(k in q.props)) return false; q.props[k] = v; app.sim.dirty = true; app.calls.push([id, k, v]); return true; } };
  app.editor = { hooks: { press: (p, down) => { app.sim.partState(p).pressed = down; } } };
  globalThis.app = app;
  return app;
}

test('setProp changes only a sensor\'s stimulus inputs, clamps to the range, and reports the change', () => {
  const bridge = globalThis.LabStateBridge;
  const app = appWith([fresh('hcsr04'), fresh('resistor'), fresh('pir')]);
  const events = [];
  const off = bridge.on('stimulus', (e) => events.push(e.payload));
  assert.equal(bridge.command('setProp', { partId: 'hcsr041', key: 'cm', value: 120 }), true);
  assert.equal(app.proj.parts[0].props.cm, 120);
  assert.equal(bridge.command('setProp', { partId: 'hcsr041', key: 'cm', value: 99999 }), true);
  assert.equal(app.proj.parts[0].props.cm, 400, 'clamped to the emulator\'s range');
  assert.equal(bridge.command('setProp', { partId: 'resistor1', key: 'r', value: 1 }), false, 'a resistor value is not a stimulus');
  assert.equal(app.proj.parts[1].props.r, 220);
  assert.equal(bridge.command('setProp', { partId: 'hcsr041', key: 'id', value: 1 }), false);
  assert.equal(bridge.command('setProp', { partId: 'nope', key: 'cm', value: 1 }), false);
  assert.equal(bridge.command('setProp', { partId: 'pir1', key: 'motion', value: true }), true);
  assert.equal(bridge.command('setProp', { partId: 'pir1', key: 'motion', value: 1 }), false, 'the switch takes true or false');
  assert.equal(bridge.command('setProp', { partId: 'pir1', key: 'hold', value: true }), false);
  assert.deepEqual(events, [{ partId: 'hcsr041', key: 'cm', value: 120 }, { partId: 'hcsr041', key: 'cm', value: 400 }, { partId: 'pir1', key: 'motion', value: true }]);
  off();
});

test('press reaches only interactive parts', () => {
  const bridge = globalThis.LabStateBridge;
  const app = appWith([fresh('pir'), fresh('hcsr04')]);
  assert.equal(bridge.command('press', { partId: 'pir1', down: true }), true);
  assert.equal(app.sim.partState(app.proj.parts[0]).pressed, true);
  assert.equal(bridge.command('press', { partId: 'pir1', down: false }), true);
  assert.equal(app.sim.partState(app.proj.parts[0]).pressed, false);
  assert.equal(bridge.command('press', { partId: 'hcsr041', down: true }), false, 'the distance sensor has nothing to press');
  // With no run live, a press is refused, as in the 2D editor. A release always goes through.
  let live = false;
  app.editor.hooks.running = () => live;
  assert.equal(bridge.command('press', { partId: 'pir1', down: true }), false);
  assert.equal(app.sim.partState(app.proj.parts[0]).pressed, false);
  live = true;
  assert.equal(bridge.command('press', { partId: 'pir1', down: true }), true);
  live = false;
  assert.equal(bridge.command('press', { partId: 'pir1', down: false }), true);
  assert.equal(app.sim.partState(app.proj.parts[0]).pressed, false);
});

test('a stimulus is electrically real: more light on the LDR moves the solved divider voltage', () => {
  const G = 10;
  const parts = [
    { id: 'V', type: 'vcc33', x: 0, y: 0, rot: 0, props: { v: 3.3 } },
    { id: 'L', type: 'ldr', x: 100, y: 0, rot: 0, props: { lux: 1 } },
    { id: 'R', type: 'resistor', x: 200, y: 0, rot: 0, props: { r: 10000, w: 0.25 } },
  ];
  const at = (p, name) => P.pinWorld(p, P.T[p.type].pins(p).find((q) => q.name === name));
  const wire = (id, a, b) => ({ id, a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, pts: [], color: 'green' });
  const [V, L, R] = parts;
  const proj = { parts, wires: [wire('w1', at(V, '+'), at(L, '1')), wire('w2', at(L, '2'), at(R, '1')), wire('w3', at(R, '2'), at(V, 'GND'))] };
  const sim = new Sim(proj);
  const mid = () => { sim.dirty = true; sim.advance(0.01); return sim.pinVoltage(R, '1'); };
  const dark = mid();
  L.props.lux = 10000;
  const bright = mid();
  assert.ok(dark >= 0 && dark < 3.3 && bright > 0 && bright <= 3.3);
  assert.ok(bright > dark + 0.5, 'dark ' + dark.toFixed(3) + ' V, bright ' + bright.toFixed(3) + ' V');
  void G;
});

test('a stimulus is electrically real: PIR motion drives OUT, and it falls after the hold time', () => {
  const pir = fresh('pir', { hold: 0.5 });
  const sup = { id: 'V', type: 'vcc5', x: 200, y: 0, rot: 0, props: { v: 5 } };
  const at = (p, name) => P.pinWorld(p, P.T[p.type].pins(p).find((q) => q.name === name));
  const proj = { parts: [pir, sup], wires: [
    { id: 'w1', a: at(sup, '+'), b: at(pir, 'VCC'), pts: [], color: 'red' },
    { id: 'w2', a: at(sup, 'GND'), b: at(pir, 'GND'), pts: [], color: 'black' },
  ] };
  const sim = new Sim(proj);
  const out = (seconds) => { for (let t = 0; t < seconds; t += 0.02) { sim.dirty = true; sim.advance(0.02); } return sim.pinVoltage(pir, 'OUT'); };
  assert.ok(out(0.1) < 0.5, 'idle is low');
  pir.props.motion = true;
  assert.ok(out(0.1) > 2.5, 'motion drives OUT high');
  pir.props.motion = false;
  assert.ok(out(0.2) > 2.5, 'still high inside the hold time');
  assert.ok(out(1.0) < 0.5, 'low again after the hold time');
});

test('every sensor with stimulus controls also has a 3D model, and both new stylesheets stay behind the flag', () => {
  const sensors = read('js/lab3d/sensors3d.js');
  for (const type of stimuli.TYPES) assert.match(sensors, new RegExp("reg\\('" + type + "'"), type + ' has a model');
  const index = read('index.html');
  assert.match(index, /css\/hud-workbench\.css\?v=6/);
  for (const f of ['js/lab3d/wires.js', 'js/lab3d/parts3d.js', 'js/lab3d/sensors3d.js', 'js/lab3d/bench.js', 'js/hud/bench3d.js', 'js/hud/stimulus.js', 'js/hud/workbench.js', 'js/lab/stimuli.js']) {
    const line = index.split('\n').find((l) => l.includes(f));
    assert.ok(line, f);
    assert.match(line, /if\(window\.__UI6\)/, f);
  }
  const css = read('css/hud-workbench.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const flat = css.replace(/@media[^{]+\{/g, '');
  for (const rule of flat.split('}')) {
    const sel = rule.split('{')[0].trim();
    if (!sel) continue;
    for (const part of sel.split(/,(?![^(]*\))/)) assert.match(part.trim(), /^html\[data-ui="6"\]/, part.trim());
  }
  assert.doesNotMatch(read('js/view3d.js'), /Lab3D|LabStateBridge|LabAdapter/);
  assert.doesNotMatch(read('js/sim.js'), /Lab3D|LabStateBridge|LabAdapter/);
  assert.doesNotMatch(read('js/missions.js'), /Lab3D|LabStateBridge|LabAdapter/);
});
