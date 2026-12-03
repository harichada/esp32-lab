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

test('the kit covers the board: every real part and both header rows, passives pre-fitted, lowest parts first', () => {
  for (const board of [esp, pico]) {
    const items = asm.items(board), pre = asm.prefitted(board);
    const want = board.components.filter((c) => c.kind !== 'antenna' && c.kind !== 'pad' && c.kind !== 'passive').map((c) => c.id).concat(['header-top', 'header-bottom']);
    assert.deepEqual(items.map((i) => i.id).sort(), want.slice().sort());
    assert.deepEqual(pre, board.components.filter((c) => c.kind === 'passive').map((c) => c.id), 'the small passives are on the board already');
    assert.ok(pre.length > 0);
    // Build order: never a taller part before a lower one, and the two headers last.
    const parts = items.filter((i) => i.kind !== 'header');
    for (let k = 1; k < parts.length; k++) assert.ok(parts[k].h >= parts[k - 1].h, parts[k].id + ' comes after ' + parts[k - 1].id);
    assert.deepEqual(items.slice(-2).map((i) => i.id), ['header-top', 'header-bottom']);
    for (const it of items) {
      assert.ok(it.pads.length >= 2, it.id);
      assert.ok(it.about.length > 10, it.id + ' says what it is for');
      for (const p of it.pads) assert.ok(Math.abs(p.x) <= board.pcb.w / 2 + 0.01 && Math.abs(p.z) <= board.pcb.d / 2 + 0.01, it.id + ' pad is on the board');
    }
    // A header has one joint per pin, in pin order, at the pin's own position.
    for (const row of ['top', 'bottom']) {
      const h = items.find((i) => i.id === 'header-' + row), src = board.headers.find((q) => q.id === row);
      assert.equal(h.pads.length, src.pins.length);
      assert.deepEqual(h.pads.map((p) => p.pins[0]), src.pins);
      h.pads.forEach((p, k) => { assert.ok(Math.abs(p.x - (src.x0 + k * src.pitch)) < 1e-9); assert.equal(p.z, src.z); });
    }
  }
  const items = asm.items(esp);
  assert.equal(items.find((i) => i.id === 'shield').needs, 'module');
  assert.ok(items.findIndex((i) => i.id === 'shield') > items.findIndex((i) => i.id === 'module'), 'the shield comes after the module it sits on');
  assert.deepEqual(items.filter((i) => i.polar).map((i) => i.id).sort(), ['led-d2', 'led-power', 'module', 'regulator', 'usb', 'usb-uart']);
});

test('the tray has a slot for every kit part, and no two slots overlap', () => {
  for (const board of [esp, pico]) {
    const items = asm.items(board), tray = asm.trayLayout(items);
    assert.deepEqual(Object.keys(tray.slots).sort(), items.map((i) => i.id).sort());
    const list = Object.values(tray.slots);
    for (const q of list) assert.ok(Math.abs(q.x) + q.w / 2 <= tray.w / 2 + 1e-6 && Math.abs(q.z) + q.d / 2 <= tray.d / 2 + 1e-6, 'a slot is inside the tray');
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
      const p = list[a], q = list[b];
      assert.ok(Math.abs(p.x - q.x) >= (p.w + q.w) / 2 - 1e-6 || Math.abs(p.z - q.z) >= (p.d + q.d) / 2 - 1e-6, 'slots ' + a + ' and ' + b + ' overlap');
    }
    // A header lies on its side, so its slot is as deep as its pins are long.
    assert.equal(tray.slots['header-top'].d, asm.HEADER_LIE);
    assert.ok(tray.w < 120 && tray.d < 60, 'the tray stays a sensible size: ' + tray.w + ' x ' + tray.d);
  }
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
  // A part with no polarity fits either way round along its footprint, but not across it.
  m.pick('en');
  while (m.stateOf('en').rot !== 90) m.rotate();
  assert.match(m.placePicked().reason, /quarter turn/);
  m.rotate();
  assert.equal(m.stateOf('en').rot, 180);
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

test('the guided steps follow the kit order: pick, place, solder, then the final check', () => {
  const m = asm.create(esp), first = m.items[0];
  assert.deepEqual([m.step().index, m.step().total, m.step().phase, m.step().item.id], [0, m.items.length, 'pick', first.id]);
  m.pick(first.id);
  assert.equal(m.step().phase, 'place');
  while (!asm.fits(first, m.stateOf(first.id).rot)) m.rotate();
  assert.equal(m.placePicked().ok, true);
  assert.deepEqual([m.step().phase, m.step().pad], ['solder', 0]);
  assert.equal(m.nextPad(first.id), 0);
  m.solder(first.id, 0);
  assert.deepEqual([m.step().index, m.step().pad, m.nextPad(first.id)], [0, 1, 1]);
  m.solder(first.id, 1);
  assert.equal(m.nextPad(first.id), -1);
  assert.deepEqual([m.step().index, m.step().phase, m.step().item.id], [1, 'pick', m.items[1].id]);
  assert.equal(m.progress().complete, 1);
  // Working out of order is allowed. The step still points at the first unfinished part.
  const usb = m.item('usb');
  m.pick('usb'); while (!asm.fits(usb, m.stateOf('usb').rot)) m.rotate();
  assert.equal(m.placePicked().ok, true);
  assert.equal(m.step().item.id, m.items[1].id);
  assert.equal(m.progress().mistakes, 0);
  // nextPad walks on from a given pad and wraps, so an iron held on a header moves along the row.
  const h = m.item('header-top');
  m.pick(h.id); while (!asm.fits(h, m.stateOf(h.id).rot)) m.rotate(); m.placePicked();
  m.solder(h.id, 3);
  assert.equal(m.nextPad(h.id, 3), 4);
  assert.equal(m.nextPad(h.id, h.pads.length - 1), 0);
  assert.equal(m.nextPad('shield'), -1, 'nothing to solder on a part that is not placed');
});

test('hints and auto-place are counted, and auto-place does one whole step the right way round', () => {
  const m = asm.create(pico);
  assert.match(m.hint(), /ringed in the tray/);
  m.pick(m.items[0].id);
  assert.match(m.hint(), /Rotate|right way round/);
  assert.equal(m.progress().hints, 2);
  const r = m.auto();
  assert.equal(r.ok, true); assert.equal(r.id, m.items[0].id);
  const s0 = m.stateOf(m.items[0].id);
  assert.deepEqual([s0.placed, s0.rot, s0.soldered.every(Boolean)], [true, 0, true]);
  assert.equal(m.picked(), null);
  assert.equal(m.progress().assisted, 1);
  assert.equal(m.progress().mistakes, 0, 'help is not a slip');
  // Auto-place finishes a part the learner has placed but not soldered.
  const next = m.items[1];
  m.pick(next.id); while (!asm.fits(next, m.stateOf(next.id).rot)) m.rotate(); m.placePicked();
  assert.equal(m.auto().id, next.id);
  assert.ok(m.stateOf(next.id).soldered.every(Boolean));
  // Run to the end: the build finishes, and auto has nothing left to do.
  while (m.step().item) assert.equal(m.auto().ok, true);
  assert.equal(m.progress().done, true);
  assert.equal(m.step().phase, 'qc');
  assert.equal(m.auto().ok, false);
  assert.match(m.hint(), /Power On QC/);
  assert.equal(m.passQc(), true);
  assert.equal(m.step().phase, 'done');
  m.reset();
  assert.deepEqual([m.progress().hints, m.progress().assisted, m.step().index], [0, 0, 0]);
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
  for (const f of ['js/lab3d/quizbank.js', 'js/lab3d/assemblymodel.js', 'js/lab3d/fx.js', 'js/hud/quiz.js', 'js/hud/assemble.js', 'js/hud/assemblepanel.js', 'js/hud/assembleinput.js', 'js/lab3d/assemblybench.js']) {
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
