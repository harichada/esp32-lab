// Phase 3: quiz rounds come only from the board schema.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const schema = require('../js/lab3d/schema.js');
const bank = require('../js/lab3d/quizbank.js');
const { createBridge } = require('../js/lab/bridge.js');
const esp = require('../js/lab3d/boards/esp32-devkit-v1.js');
const pico = require('../js/lab3d/boards/pico.js');
const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');

test('every scenario is answerable from the schema: its targets exist on that board', () => {
  for (const board of [esp, pico]) {
    assert.deepEqual(schema.validate(board), []);
    const rounds = bank.all(board);
    assert.ok(rounds.length >= 12, board.id + ' has ' + rounds.length);
    const ids = new Set();
    for (const r of rounds) {
      assert.ok(!ids.has(r.id), r.id); ids.add(r.id);
      assert.ok(r.prompt.length > 20 && /[.?]$/.test(r.prompt), r.id);
      assert.ok(r.accept.length >= 1, r.id);
      for (const t of r.accept) {
        if (t.kind === 'pin') assert.ok(board.pins.some((p) => p.name === t.id), r.id + ' ' + t.id);
        else assert.ok(board.components.some((c) => c.id === t.id && c.callout), r.id + ' ' + t.id);
      }
    }
    // Every part that can be clicked on the board has a scenario, so none is only ever a wrong answer.
    for (const c of board.components) if (c.callout) assert.ok(c.callout.ask && rounds.some((r) => r.id === 'part-' + c.id), board.id + ' ' + c.id);
  }
});

test('pin scenarios accept exactly the pins the schema says fit', () => {
  const round = (board, id) => bank.all(board).find((r) => r.id === id);
  const names = (r) => r.accept.map((a) => a.id).sort();
  assert.deepEqual(names(round(esp, 'pin-input-only')), ['D34', 'D35', 'VN', 'VP']);
  assert.deepEqual(names(round(esp, 'pin-strapping')), ['D12', 'D15', 'D2', 'D5']);
  assert.deepEqual(names(round(esp, 'pin-adc1')), ['D32', 'D33', 'D34', 'D35', 'VN', 'VP']);
  assert.deepEqual(names(round(esp, 'pin-sda')), ['D21']);
  assert.deepEqual(names(round(esp, 'pin-reset')), ['EN']);
  assert.deepEqual(names(round(esp, 'pin-uart-tx')), ['TX0']);
  assert.deepEqual(names(round(pico, 'pin-adc')), ['GP26', 'GP27', 'GP28']);
  assert.deepEqual(names(round(pico, 'pin-reset')), ['RUN']);       // 3V3_EN is a control pin too, but it does not reset the chip
  assert.equal(round(pico, 'pin-ground').accept.length, 8);
  assert.equal(round(pico, 'pin-input-only'), undefined);           // the Pico has no input-only pins, so it is never asked
  assert.equal(round(pico, 'pin-adc1'), undefined);
  assert.equal(round(esp, 'pin-adc'), undefined);
});

test('a game is a seeded shuffle: the same seed replays, another seed differs', () => {
  const a = bank.build(esp, { seed: 7, count: 8 }), b = bank.build(esp, { seed: 7, count: 8 }), c = bank.build(esp, { seed: 8, count: 8 });
  assert.equal(a.length, 8);
  assert.deepEqual(a.map((r) => r.id), b.map((r) => r.id));
  assert.notDeepEqual(a.map((r) => r.id), c.map((r) => r.id));
  assert.equal(new Set(a.map((r) => r.id)).size, 8);
  assert.equal(bank.build(pico, { seed: 1, count: 99 }).length, bank.all(pico).length);
});

test('a wrong click is explained in the schema\'s own words, and hints give more each time', () => {
  const led = bank.all(esp).find((r) => r.id === 'part-led-d2');
  assert.equal(bank.isRight(led, { kind: 'component', id: 'led-d2' }), true);
  assert.equal(bank.isRight(led, { kind: 'component', id: 'usb' }), false);
  assert.equal(bank.isRight(led, { kind: 'pin', id: 'D2' }), false);
  const usb = esp.components.find((c) => c.id === 'usb');
  assert.equal(bank.describe(esp, { kind: 'component', id: 'usb' }), 'That is the ' + usb.callout.title + '. ' + usb.callout.body);
  assert.match(bank.describe(esp, { kind: 'pin', id: 'D34' }), /^That is D34 \(GPIO34\)\. .*Input only/);
  assert.match(bank.describe(esp, { kind: 'pin', id: 'GND.1' }), /^That is GND\. Ground\.$/);
  const h = bank.hints(esp, led);
  assert.equal(h.length, 3);
  assert.match(h[0], /smallest/);
  assert.match(h[1], /USB end.*bottom-row side/);
  const pinHints = bank.hints(esp, bank.all(esp).find((r) => r.id === 'pin-sda'));
  assert.match(pinHints[0], /header pin/);
  assert.match(pinHints[1], /bottom header row/);
});

test('points: 100 only for a first try with no hint, less after slips or hints, never under 10', () => {
  assert.equal(bank.points(0, 0), 100);
  assert.equal(bank.points(1, 0), 40);
  assert.equal(bank.points(0, 1), 45);
  assert.equal(bank.points(2, 2), 10);
  assert.equal(bank.points(9, 3), 10);
  assert.ok(bank.points(0, 3) < bank.points(0, 1));
});

test('the bridge carries quiz state, refuses a malformed one, and no longer knows the removed assembly topic', () => {
  const b = createBridge();
  assert.ok(b.emit('quiz', { board: 'esp32', round: 1, total: 8, score: 100, streak: 1, done: false }));
  assert.equal(b.emit('assembly', { board: 'pico', placed: 2, soldered: 3, parts: 12, pads: 28, qc: 'locked' }), null);
  assert.equal(b.emit('quiz', { board: 'uno', round: 1, total: 8, score: 0, streak: 0, done: false }), null);
});

test('the quiz files load only behind the flag, and the quiz stylesheet is scoped to it', () => {
  const index = read('index.html');
  for (const f of ['js/lab3d/quizbank.js', 'js/lab3d/fx.js', 'js/hud/quiz.js']) {
    const line = index.split('\n').find((l) => l.includes(f));
    assert.ok(line, f);
    assert.match(line, /if\(window\.__UI6\)/, f);
  }
  // The Assemble and solder exercise was removed: none of its files are loaded or left on disk.
  for (const f of ['js/lab3d/assemblymodel.js', 'js/lab3d/assemblybench.js', 'js/hud/assemble.js', 'js/hud/assemblepanel.js', 'js/hud/assembleinput.js']) {
    assert.ok(!index.includes(f), f);
    assert.ok(!fs.existsSync(path.resolve(__dirname, '..', f)), f);
  }
  assert.doesNotMatch(read('js/hud/quiz.js') + read('js/hud/shell.js'), /Assemble/);
  assert.match(index, /css\/hud-quiz\.css\?v=\d+/);
  const css = read('css/hud-quiz.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]+\{/g, '');
  for (const rule of css.split('}')) {
    const sel = rule.split('{')[0].trim();
    if (!sel) continue;
    for (const part of sel.split(/,(?![^(]*\))/)) assert.match(part.trim(), /^html\[data-ui="6"\]/, part.trim());
  }
});
