// Board3DSchema data, the capability map, routes, and the Glass HUD flag.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const web = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(web, p), 'utf8');
const schema = require('../js/lab3d/schema.js');
const esp = require('../js/lab3d/boards/esp32-devkit-v1.js');
const pico = require('../js/lab3d/boards/pico.js');
const caps = require('../js/lab/capabilities.js');
const router = require('../js/hud/router.js');
const cam = require('../js/lab3d/camera.js');

function list(src, name) {
  const m = new RegExp('const ' + name + ' = \\[([^\\]]+)\\]').exec(src);
  assert.ok(m, name + ' not found');
  return m[1].split(',').map((s) => s.trim().replace(/^'|'$/g, ''));
}

test('both boards pass validation', () => {
  assert.deepEqual(schema.validate(esp), []);
  assert.deepEqual(schema.validate(pico), []);
});

test('the header pins are the same lists, in the same order, as the lab parts', () => {
  const parts = read('js/parts.js'), picoPart = read('js/parts/pico.js');
  assert.deepEqual(esp.headers[0].pins, list(parts, 'ESP_TOP'));
  assert.deepEqual(esp.headers[1].pins, list(parts, 'ESP_BOT'));
  assert.deepEqual(pico.headers[0].pins, list(picoPart, 'TOP'));
  assert.deepEqual(pico.headers[1].pins, list(picoPart, 'BOT'));
});

test('ESP32 pin facts match the lab tables and the Espressif datasheet', () => {
  const by = Object.fromEntries(esp.pins.map((p) => [p.name, p]));
  assert.equal(esp.pins.length, 30);
  assert.equal(by.VP.gpio, 36); assert.equal(by.VN.gpio, 39);
  assert.equal(by.TX0.gpio, 1); assert.equal(by.RX0.gpio, 3);
  assert.equal(by.TX2.gpio, 17); assert.equal(by.RX2.gpio, 16);
  for (const n of ['D34', 'D35', 'VP', 'VN']) {
    assert.ok(by[n].roles.includes('Input only'), n);
    assert.ok(!by[n].roles.includes('PWM'), n);
  }
  for (const n of ['D2', 'D5', 'D12', 'D15']) assert.ok(by[n].roles.includes('Strapping'), n);
  assert.ok(by.D34.roles.includes('ADC1 ch 6'));
  assert.ok(by.D32.roles.includes('ADC1 ch 4'));
  assert.ok(by.D4.roles.includes('ADC2 ch 0'));
  assert.ok(by.D25.roles.includes('ADC2 ch 8'));
  assert.ok(by.D21.roles.includes('I2C SDA') && by.D22.roles.includes('I2C SCL'));
  assert.equal(by['3V3'].kind, 'power'); assert.equal(by['GND.1'].kind, 'ground'); assert.equal(by.EN.kind, 'control');
  // The lab's own tables agree.
  const parts = read('js/parts.js');
  assert.match(parts, /INPUT_ONLY = new Set\(\[34, 35, 36, 39\]\)/);
  assert.match(parts, /STRAPPING = new Set\(\[0, 2, 5, 12, 15\]\)/);
});

test('Pico pin facts match the datasheet pinout', () => {
  const by = Object.fromEntries(pico.pins.map((p) => [p.name, p]));
  assert.equal(pico.pins.length, 40);
  assert.equal(pico.pins.filter((p) => p.kind === 'gpio').length, 26);
  assert.equal(pico.pins.filter((p) => p.kind === 'ground').length, 8);
  assert.ok(by.GP26.roles.includes('ADC0') && by.GP27.roles.includes('ADC1') && by.GP28.roles.includes('ADC2'));
  assert.equal(by.GP25, undefined);                 // the LED GPIO is not on the header
  assert.equal(pico.pcb.w, 51); assert.equal(pico.pcb.d, 21); assert.equal(pico.pcb.t, 1);
  assert.equal(pico.headers[0].pitch, 2.54);
  assert.ok(Math.abs((pico.headers[1].z - pico.headers[0].z) - 17.78) < 1e-9);
  assert.equal(pico.holes.length, 4);
});

test('validate reports each kind of mistake', () => {
  const clone = (s) => JSON.parse(JSON.stringify(s));
  let bad = clone(esp); bad.headers[0].pins[0] = 'NOPE';
  assert.ok(schema.validate(bad).some((m) => /NOPE/.test(m)));
  bad = clone(esp); bad.components.push(clone(bad.components[0]));
  assert.ok(schema.validate(bad).some((m) => /listed twice/.test(m)));
  bad = clone(esp); bad.pcb.color = 'green';
  assert.ok(schema.validate(bad).some((m) => /#rrggbb/.test(m)));
  bad = clone(esp); bad.headers[0].x0 = 500;
  assert.ok(schema.validate(bad).some((m) => /runs off the board/.test(m)));
  bad = clone(esp); bad.components[0].kind = 'teapot';
  assert.ok(schema.validate(bad).some((m) => /unknown kind/.test(m)));
  bad = clone(esp); bad.copperTarget = 'missing';
  assert.ok(schema.validate(bad).some((m) => /copperTarget/.test(m)));
  bad = clone(esp); delete bad.sources;
  assert.ok(schema.validate(bad).some((m) => /sources/.test(m)));
  assert.deepEqual(schema.validate(null), ['schema is not an object']);
  assert.equal(schema.register(bad), false);
});

test('every callout names a capability that exists, with a known status', () => {
  for (const board of [esp, pico]) {
    for (const c of board.components) {
      if (!c.callout || !c.callout.capability) continue;
      const cap = caps.get(c.callout.capability);
      assert.ok(cap, board.id + ' ' + c.id + ' -> ' + c.callout.capability);
      assert.ok(cap.board === board.id || cap.board === 'all');
    }
  }
  for (const cap of caps.LIST) {
    assert.ok(caps.STATUSES.includes(cap.status), cap.id);
    assert.ok(cap.note.length > 10, cap.id);
  }
  assert.deepEqual(caps.STATUSES, ['fully_implemented', 'partially_emulated', 'visual_only', 'unsupported']);
  // The Pico runs the in-browser runtime, so it must never be listed as real firmware.
  assert.equal(caps.get('pico.firmware').status, 'partially_emulated');
  assert.equal(caps.get('esp32.bluetooth').status, 'unsupported');
});

test('both boards say their copper is an illustration and cite their sources', () => {
  for (const board of [esp, pico]) {
    assert.equal(board.illustrativeCopper, true);
    assert.ok(board.sources.length >= 3);
  }
});

test('routes: the hash wins, a circuit link opens the workbench, anything else opens the boards', () => {
  assert.deepEqual(router.MODES, ['boards', 'workbench', 'learn', 'quiz', 'compare']);
  assert.equal(router.parse('#Learn'), 'learn');
  assert.equal(router.parse('#nope'), '');
  assert.equal(router.initialMode('#quiz', '?ex=blink'), 'quiz');
  assert.equal(router.initialMode('', '?ui=6&ex=blink'), 'workbench');
  assert.equal(router.initialMode('', '?p=abc'), 'workbench');
  assert.equal(router.initialMode('', '?ui=6&resume=0'), 'boards');
  assert.equal(router.initialMode('#bogus', ''), 'boards');
});

test('camera fit distance grows with the board and with a narrow view', () => {
  const wide = cam.fitDistance(10, 35, 16 / 9), tall = cam.fitDistance(10, 35, 0.5);
  assert.ok(wide > 10 && tall > wide);
  assert.ok(Math.abs(cam.fitDistance(20, 35, 16 / 9) - 2 * wide) < 1e-9);
  assert.equal(cam.easeInOutCubic(0), 0); assert.equal(cam.easeInOutCubic(1), 1); assert.equal(cam.easeInOutCubic(0.5), 0.5);
});

test('index.html offers ui=6 behind the flag and does not set it in the markup', () => {
  const index = read('index.html');
  assert.equal(index.includes('data-ui="6"'), false);
  assert.match(index, /q==='6'/);
  assert.match(index, /metaOn\('ui6'\)/);
  assert.match(index, /window\.__UI6/);
  assert.match(index, /css\/hud\.css\?v=\d+/);
  for (const f of ['js/lab/bridge.js', 'js/lab/telemetry.js', 'js/lab/adapter.js', 'js/lab3d/engine.js', 'js/lab3d/boardbuilder.js', 'js/hud/router.js', 'js/hud/explorer.js', 'js/hud/shell.js']) {
    assert.ok(index.includes(f), f);
    // Each one is written only inside an `if(window.__UI6)` script.
    const line = index.split('\n').find((l) => l.includes(f));
    assert.match(line, /if\(window\.__UI6\)/, f);
  }
  // The other interfaces keep their switches.
  assert.match(index, /q==='4'/); assert.match(index, /q==='3'/); assert.match(index, /q==='2'/);
  assert.match(index, /q==='0'\|\|q==='1'\|\|q==='off'/);
});

test('every HUD style rule is scoped to data-ui="6"', () => {
  for (const file of ['css/hud.css', 'css/hud/tokens.css']) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
    const flat = css.replace(/@media[^{]+\{/g, '').replace(/@import[^;]+;/g, '').replace(/@font-face\{[^}]*\}/g, '')
      .replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');   // a keyframes block styles nothing until a scoped rule names it
    for (const rule of flat.split('}')) {
      const sel = rule.split('{')[0].trim();
      if (!sel) continue;
      for (const part of sel.split(/,(?![^(]*\))/)) assert.match(part.trim(), /^html\[data-ui="6"\]/, file + ': ' + part.trim());
    }
  }
});

test('app.js calls the bridge only through a guarded adapter, and view3d.js is untouched', () => {
  const app = read('js/app.js');
  const calls = app.match(/LabAdapter\.\w+\(/g) || [];
  assert.equal(calls.length, 5);
  for (const line of app.split('\n').filter((l) => /LabAdapter\./.test(l))) assert.match(line, /if \(window\.LabAdapter\)/);
  assert.doesNotMatch(read('js/view3d.js'), /Lab3D|LabStateBridge|LabAdapter/);
});

test('the underside: the Pico lists its pin labels and six test points, and a malformed underside is refused', () => {
  assert.equal(pico.bottom.pinLabels, true);
  assert.deepEqual(pico.bottom.pads.map((p) => p.label), ['TP1', 'TP2', 'TP3', 'TP4', 'TP5', 'TP6']);
  for (const p of pico.bottom.pads) assert.ok(Math.abs(p.x) + p.r < pico.pcb.w / 2 && Math.abs(p.z) + p.r < pico.pcb.d / 2, p.label + ' is on the board');
  assert.equal(esp.bottom, undefined, 'the DevKit carrier has no maker drawing, so nothing is claimed for its underside');
  const clone = (o) => JSON.parse(JSON.stringify(o));
  let bad = clone(pico); bad.bottom.pads[0].r = 0;
  assert.ok(schema.validate(bad).some((m) => /underside pad/.test(m)));
  bad = clone(pico); bad.bottom.silk[0].text = '';
  assert.ok(schema.validate(bad).some((m) => /underside silk/.test(m)));
  bad = clone(pico); bad.bottom.pads = 5;
  assert.ok(schema.validate(bad).some((m) => /must be arrays/.test(m)));
  bad = clone(pico); bad.bottom = 3;
  assert.ok(schema.validate(bad).some((m) => /bottom must be an object/.test(m)));
});

test('the underside vias come from the same routing as the X-ray copper', () => {
  const tex = read('js/lab3d/textures.js');
  assert.equal((tex.match(/routes\(s\)/g) || []).length >= 3, true, 'routes() is defined once and used by both textures');
  assert.match(read('js/lab3d/boardbuilder.js'), /bottomTexture\(engine, s/);
});
