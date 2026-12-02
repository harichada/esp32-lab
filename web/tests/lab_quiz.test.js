// Phase 3: quiz rounds come only from the board schema, and the assembly rules never accept
// a joint or a pass that has not been earned.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const schema = require('../js/lab3d/schema.js');
const bank = require('../js/lab3d/quizbank.js');
const asm = require('../js/lab3d/assemblymodel.js');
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

test('the assembly list covers the board: every real part, the header rows, and no bare-copper features', () => {
  for (const board of [esp, pico]) {
    const items = asm.items(board);
    const want = board.components.filter((c) => c.kind !== 'antenna' && c.kind !== 'pad').map((c) => c.id).concat(['header-top', 'header-bottom']);
    assert.deepEqual(items.map((i) => i.id), want);
    for (const it of items) {
      assert.ok(it.pads.length >= 2, it.id);
      for (const p of it.pads) assert.ok(Math.abs(p.x) <= board.pcb.w / 2 + 0.01 && Math.abs(p.z) <= board.pcb.d / 2 + 0.01, it.id + ' pad is on the board');
    }
    for (const row of ['top', 'bottom']) {
      const h = items.find((i) => i.id === 'header-' + row), src = board.headers.find((q) => q.id === row);
      assert.equal(h.pads.length, asm.HEADER_RUNS);
      assert.deepEqual(h.pads.reduce((a, p) => a.concat(p.pins), []), src.pins, 'every pin is in exactly one run, in order');
    }
  }
  const items = asm.items(esp);
  assert.equal(items.find((i) => i.id === 'shield').needs, 'module');
  assert.deepEqual(items.filter((i) => i.polar).map((i) => i.id), ['module', 'usb', 'usb-uart', 'regulator', 'led-power', 'led-d2']);
});

test('placement rules: polarity, quarter turns, stacking order, and the right footprint', () => {
  const m = asm.create(esp);
  assert.equal(m.placePicked().ok, false);
  // The shield cannot go down before the module it sits on.
  m.pick('shield');
  while (m.stateOf('shield').rot !== 0) m.rotate();
  assert.match(m.placePicked().reason, /sits on top of the ESP32-WROOM-32 module/);
  // A polarised part only fits at 0 degrees.
  m.pick('led-d2');
  for (const rot of [90, 180, 270]) { while (m.stateOf('led-d2').rot !== rot) m.rotate(); const r = m.placePicked(); assert.equal(r.ok, false, String(rot)); assert.match(r.reason, /cathode/); }
  while (m.stateOf('led-d2').rot !== 0) m.rotate();
  assert.equal(m.placePicked().ok, true);
  assert.equal(m.picked(), null);
  assert.equal(m.pick('led-d2'), null, 'a placed part cannot be picked up again');
  // A two-lead part fits either way round along its footprint, but not across it.
  m.pick('caps');
  while (m.stateOf('caps').rot !== 90) m.rotate();
  assert.match(m.placePicked().reason, /quarter turn/);
  m.rotate();
  assert.equal(m.stateOf('caps').rot, 180);
  assert.equal(m.placePicked().ok, true);
  // Dropping on another part's footprint names whose it is; dropping on its own places it.
  const usb = m.item('usb'), reg = m.item('regulator');
  m.pick('usb');
  while (m.stateOf('usb').rot !== 0) m.rotate();
  assert.match(m.dropAt(reg.x, reg.z).reason, /footprint is for the AMS1117/);
  assert.equal(m.stateOf('usb').placed, false);
  assert.match(m.dropAt(0, 99).reason, /outlined footprint/);
  assert.equal(m.dropAt(usb.x + 1, usb.z - 1).ok, true);
  // A drop squarely on a neighbour is never taken as the held part's own, however close the two footprints are.
  const m2 = asm.create(esp), d2 = m2.item('led-d2'), near = asm.items(esp).find((i) => i.id !== 'led-d2' && Math.hypot(i.x - d2.x, i.z - d2.z) < 12);
  if (near) { m2.pick('led-d2'); assert.equal(m2.dropAt(near.x, near.z).ok, false); assert.equal(m2.stateOf('led-d2').placed, false); }
  // Picking, turning, and putting a part back are not mistakes.
  const m3 = asm.create(esp);
  m3.pick('usb'); m3.rotate(); m3.rotate(); m3.pick('en');
  assert.equal(m3.progress().mistakes, 0);
});

test('a joint needs a part under it, and the final check passes only when everything is done', () => {
  const m = asm.create(pico);
  assert.equal(m.qcState(), 'locked');
  assert.match(m.solder('rp2040', 0).reason, /Place the RP2040 microcontroller first/);
  assert.equal(m.solder('rp2040', 9).ok, false);
  assert.equal(m.solderRest(), 0, 'nothing is placed, so there is nothing to solder');
  assert.equal(m.qc().ok, false);
  for (const it of m.items) { m.pick(it.id); while (!asm.fits(it, m.stateOf(it.id).rot)) m.rotate(); assert.equal(m.placePicked().ok, true, it.id); }
  assert.equal(m.progress().placed, m.items.length);
  const q0 = m.qc();
  assert.equal(q0.ok, false, 'all placed but nothing soldered');
  assert.equal(q0.checks[0].ok, true); assert.equal(q0.checks[2].ok, false);
  assert.equal(m.qcState(), 'locked');
  assert.equal(m.solder('rp2040', 0).ok, true);
  assert.equal(m.solder('rp2040', 0).ok, false, 'a joint is made once');
  const before = m.progress().soldered;
  assert.equal(m.solderRest(), m.progress().pads - before);
  assert.equal(m.qcState(), 'ready');
  const q1 = m.qc();
  assert.equal(q1.ok, true);
  assert.ok(q1.checks.every((c) => c.ok));
  assert.equal(m.qcState(), 'ready');       // the checks held, but nothing has been powered yet
  assert.equal(m.passQc(), true);
  assert.equal(m.qcState(), 'passed');
  // A pass cannot be recorded on an unfinished board.
  const half = asm.create(esp);
  assert.equal(half.passQc(), false);
  assert.equal(half.qcState(), 'locked');
  m.reset();
  assert.deepEqual([m.progress().placed, m.progress().soldered, m.qcState()], [0, 0, 'locked']);
});

test('the bridge carries quiz and assembly state, and refuses a malformed one', () => {
  const b = createBridge();
  assert.ok(b.emit('quiz', { board: 'esp32', round: 1, total: 8, score: 100, streak: 1, done: false }));
  assert.ok(b.emit('assembly', { board: 'pico', placed: 2, soldered: 3, parts: 12, pads: 28, qc: 'locked' }));
  assert.equal(b.emit('assembly', { board: 'pico', placed: 2, soldered: 3, parts: 12, pads: 28, qc: 'yes' }), null);
  assert.equal(b.emit('quiz', { board: 'uno', round: 1, total: 8, score: 0, streak: 0, done: false }), null);
});

test('the quiz files load only behind the flag, and the quiz stylesheet is scoped to it', () => {
  const index = read('index.html');
  for (const f of ['js/lab3d/quizbank.js', 'js/lab3d/assemblymodel.js', 'js/lab3d/fx.js', 'js/hud/quiz.js', 'js/hud/assemble.js']) {
    const line = index.split('\n').find((l) => l.includes(f));
    assert.ok(line, f);
    assert.match(line, /if\(window\.__UI6\)/, f);
  }
  assert.match(index, /css\/hud-quiz\.css\?v=\d+/);
  const css = read('css/hud-quiz.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]+\{/g, '');
  for (const rule of css.split('}')) {
    const sel = rule.split('{')[0].trim();
    if (!sel) continue;
    for (const part of sel.split(/,(?![^(]*\))/)) assert.match(part.trim(), /^html\[data-ui="6"\]/, part.trim());
  }
});
