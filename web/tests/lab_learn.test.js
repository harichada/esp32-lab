// Learn and Compare data (lab/boardspecs.js): pin filters, the power path, the comparison rows and chips.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
require('../js/lab3d/schema.js');
const specs = require('../js/lab/boardspecs.js');
const caps = require('../js/lab/capabilities.js');
const esp = require('../js/lab3d/boards/esp32-devkit-v1.js');
const pico = require('../js/lab3d/boards/pico.js');
const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');
const names = (list) => list.map((p) => p.name);
const BOARDS = { esp32: esp, pico: pico };

test('the pin filters are the seven asked for, and All is every header pin in header order', () => {
  assert.deepEqual(specs.FILTERS.map((f) => f.label), ['All', 'Power', 'Digital GPIO', 'ADC', 'PWM', 'I2C/SPI/UART', 'Strapping & Boot']);
  for (const s of [esp, pico]) {
    assert.deepEqual(names(specs.pinsFor(s, 'all')), s.headers[0].pins.concat(s.headers[1].pins));
    for (const f of specs.FILTERS) assert.ok(specs.pinsFor(s, f.id).length > 0, s.id + ' ' + f.id);
  }
  assert.deepEqual(specs.pinsFor(esp, 'nonsense'), []);
});

test('ESP32 filters agree with the datasheet facts in the schema', () => {
  assert.deepEqual(names(specs.pinsFor(esp, 'power')).sort(), ['3V3', 'GND.1', 'GND.2', 'VIN']);
  assert.equal(specs.pinsFor(esp, 'digital').length, 25);
  // ADC1 is GPIO 32-36 and 39; ADC2 is on nine more header pins.
  const adc = specs.pinsFor(esp, 'adc');
  assert.equal(adc.length, 15);
  assert.deepEqual(adc.filter((p) => p.roles.some((r) => /^ADC1/.test(r))).map((p) => p.gpio).sort((a, b) => a - b), [32, 33, 34, 35, 36, 39]);
  // The four input-only pins cannot do PWM.
  const pwm = specs.pinsFor(esp, 'pwm');
  assert.equal(pwm.length, 21);
  for (const g of [34, 35, 36, 39]) assert.ok(!pwm.some((p) => p.gpio === g), 'GPIO' + g);
  assert.deepEqual(specs.pinsFor(esp, 'bus').map((p) => p.gpio).sort((a, b) => a - b), [1, 3, 5, 16, 17, 18, 19, 21, 22, 23]);
  // Strapping pins on the header, plus EN.
  assert.deepEqual(names(specs.pinsFor(esp, 'boot')).sort(), ['D12', 'D15', 'D2', 'D5', 'EN']);
});

test('Pico filters agree with the datasheet facts in the schema', () => {
  assert.deepEqual(names(specs.pinsFor(pico, 'adc')), ['GP28', 'GP27', 'GP26']);
  assert.equal(specs.pinsFor(pico, 'digital').length, 26);
  assert.equal(specs.pinsFor(pico, 'pwm').length, 26);
  assert.deepEqual(names(specs.pinsFor(pico, 'boot')).sort(), ['3V3_EN', 'RUN']);
  assert.deepEqual(specs.pinsFor(pico, 'bus').map((p) => p.gpio).sort((a, b) => a - b), [0, 1, 4, 5, 16, 17, 18, 19]);
  assert.equal(specs.pinsFor(pico, 'power').length, 12);     // four supply pins and eight grounds
});

test('every capability a pin, a power path, or a comparison cell points at is a real record for that board', () => {
  for (const id of ['esp32', 'pico']) {
    const s = BOARDS[id];
    for (const p of s.pins) for (const c of specs.pinCapabilities(id, p)) { const rec = caps.get(c); assert.ok(rec && (rec.board === id || rec.board === 'all'), id + ' ' + p.name + ' ' + c); }
    assert.ok(caps.get(specs.POWER[id].capability));
    for (const row of specs.matrix(['esp32', 'pico'], { schemas: BOARDS })) {
      const cell = row.cells[id];
      if (cell.capability) { const rec = caps.get(cell.capability); assert.ok(rec && rec.board === id, row.id + ' ' + cell.capability); }
    }
  }
  assert.equal(caps.get('pico.pwm').status, 'partially_emulated');
});

test('the power path runs from USB at 5 V to the chip at 3.3 V, and each stage is on the board', () => {
  for (const id of ['esp32', 'pico']) {
    const s = BOARDS[id], path = specs.POWER[id];
    assert.equal(path.stages[0].id, 'usb');
    assert.equal(path.stages[0].rail, '5 V');
    assert.equal(path.stages[path.stages.length - 1].rail, '3.3 V');
    const regulator = path.stages.findIndex((x) => x.id === 'regulator');
    assert.ok(regulator > 0);
    // Nothing before the regulator is at 3.3 V; everything from it on is.
    path.stages.forEach((st, i) => assert.equal(st.rail === '3.3 V', i >= regulator, id + ' ' + st.id));
    const ids = new Set();
    for (const st of path.stages.concat([Object.assign({ id: 'control', rail: '' }, path.control)])) {
      assert.ok(!ids.has(st.id)); ids.add(st.id);
      assert.ok(st.note.length > 20 && /\.$/.test(st.note), st.id);
      if (!st.target) { assert.match(st.note, /too small to pick out/); continue; }
      if (st.target.kind === 'pin') assert.ok(s.pins.some((p) => p.name === st.target.id), id + ' ' + st.target.id);
      else assert.ok(s.components.some((c) => c.id === st.target.id), id + ' ' + st.target.id);
    }
  }
  // The control pins do different jobs on the two boards, and the notes say which.
  assert.match(specs.POWER.esp32.control.note, /does not switch the 3\.3 V supply off/);
  assert.match(specs.POWER.pico.control.note, /switches the regulator/);
});

test('the comparison has the eleven rows asked for, with counts read from the schemas and the lists', () => {
  const ctx = { schemas: BOARDS, examples: { esp32: 42, pico: 3 }, easyMissions: { esp32: 3, pico: 2 } };
  const rows = specs.matrix(['esp32', 'pico'], ctx);
  assert.deepEqual(rows.map((r) => r.id), ['cpu', 'cores', 'clock', 'flash', 'sram', 'logic', 'wireless', 'adc', 'pwm', 'pio', 'examples']);
  const cell = (row, b) => rows.find((r) => r.id === row).cells[b].text;
  assert.match(cell('cpu', 'esp32'), /Xtensa LX6/);
  assert.match(cell('cpu', 'pico'), /Cortex-M0\+/);
  assert.deepEqual([cell('cores', 'esp32'), cell('cores', 'pico')], ['2', '2']);
  assert.deepEqual([cell('clock', 'esp32'), cell('clock', 'pico')], ['Up to 240 MHz', 'Up to 133 MHz']);
  assert.match(cell('flash', 'esp32'), /^4 MB/); assert.match(cell('flash', 'pico'), /^2 MB/);
  assert.deepEqual([cell('sram', 'esp32'), cell('sram', 'pico')], ['520 KB', '264 KB']);
  assert.match(cell('logic', 'esp32'), /^3\.3 V/); assert.match(cell('logic', 'pico'), /^3\.3 V/);
  assert.equal(cell('adc', 'esp32'), '12-bit, 15 header pins');
  assert.equal(cell('adc', 'pico'), '12-bit, 3 header pins');
  assert.match(cell('pwm', 'esp32'), /16 channels, on 21 header pins/);
  assert.deepEqual([cell('pio', 'esp32'), cell('pio', 'pico')], ['None', '8']);
  assert.deepEqual([cell('examples', 'esp32'), cell('examples', 'pico')], ['42', '3']);
  // With no example list to read, the count is not invented.
  assert.equal(specs.matrix(['esp32'], { schemas: BOARDS }).find((r) => r.id === 'examples').cells.esp32.text, 'Not available');
  // The lab's own status sits beside the hardware fact where the two differ.
  assert.equal(rows.find((r) => r.id === 'wireless').cells.esp32.capability, 'esp32.wifi');
  assert.equal(rows.find((r) => r.id === 'pio').cells.pico.capability, 'pico.pio');
  assert.equal(rows.find((r) => r.id === 'pio').cells.esp32.capability, undefined);
});

test('the capability chips filter on real hardware facts, and Beginner Friendly on the mission list', () => {
  const ctx = { schemas: BOARDS, easyMissions: { esp32: 3, pico: 2 } };
  const both = ['esp32', 'pico'];
  assert.deepEqual(specs.CHIPS.map((c) => c.label), ['Wi-Fi Built-in', 'Dual-Core', 'PIO State Machines', 'Beginner Friendly']);
  for (const c of specs.CHIPS) assert.ok(specs.ROWS.some((r) => r[0] === c.row) && c.rule.length > 10, c.id);
  assert.deepEqual(specs.matching([], both, ctx), both);
  assert.deepEqual(specs.matching(['wifi'], both, ctx), ['esp32']);
  assert.deepEqual(specs.matching(['dual'], both, ctx), both);
  assert.deepEqual(specs.matching(['pio'], both, ctx), ['pico']);
  assert.deepEqual(specs.matching(['wifi', 'pio'], both, ctx), []);
  assert.deepEqual(specs.matching(['beginner'], both, ctx), both);
  assert.deepEqual(specs.matching(['beginner'], both, { schemas: BOARDS, easyMissions: { esp32: 1, pico: 0 } }), ['esp32']);
  assert.deepEqual(specs.matching(['beginner'], both, { schemas: BOARDS }), []);     // no mission list, no claim
  assert.equal(specs.chipMatches('nonsense', 'esp32', ctx), false);
  // A chip the hardware passes can still be something the lab does not run, and the page can say so.
  assert.equal(caps.get(specs.chipCapability('pio', 'pico')).status, 'unsupported');
  assert.equal(caps.get(specs.chipCapability('wifi', 'esp32')).status, 'partially_emulated');
});

test('the new files load only with the Glass HUD, and their styles touch nothing outside it', () => {
  const html = read('index.html');
  for (const f of ['js/lab/boardspecs.js', 'js/hud/learn.js', 'js/hud/compare.js', 'css/hud-learn.css']) {
    const at = html.indexOf(f);
    assert.ok(at > 0, f);
    const line = html.slice(html.lastIndexOf('\n', at) + 1, html.indexOf('\n', at));
    assert.match(line, /__UI6|hud/, f);
    assert.ok(!new RegExp('<(script|link)[^>]+' + f.replace(/[.\/]/g, '\\$&') + '[^>]*>\\s*$', 'm').test(html.replace(/document\.write\([^\n]*\n?/g, '')), f + ' is written only by the flag-gated loader');
  }
  const css = read('css/hud-learn.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]+\{/g, '');
  for (const rule of css.split('}')) {
    const sel = rule.split('{')[0].trim();
    if (!sel) continue;
    for (const one of sel.split(',')) assert.match(one.trim(), /^html\[data-ui="6"\] #hudBoards/, one);
  }
  for (const f of ['js/hud/learn.js', 'js/hud/compare.js']) {
    const src = read(f);
    assert.ok(!/localStorage|fetch\(|XMLHttpRequest|eval\(/.test(src), f);
  }
});
