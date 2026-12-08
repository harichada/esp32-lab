// Home page decisions: when it is the landing view, what the featured studio offers, and the lists.
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../js/home/state.js');

test('the home is the landing view only when its switch is on, in the two looks, with no link to a circuit', () => {
  const base = { on: true, ui: '6', search: '', hash: '' };
  assert.equal(H.isLanding(base), true);
  assert.equal(H.isLanding({ ...base, ui: '' }), true);
  assert.equal(H.isLanding({ ...base, on: false }), false);
  for (const ui of ['2', '3', '4']) assert.equal(H.isLanding({ ...base, ui }), false, ui);
  for (const search of ['?ex=blink', '?missions=1', '?ui=6&ex=fade']) assert.equal(H.isLanding({ ...base, search }), false, search);
  assert.equal(H.isLanding({ ...base, search: '?ui=6&resume=0' }), true);
  // The editor writes ?p= for the visitor's own project, so it must not keep them off the home.
  assert.equal(H.isLanding({ ...base, search: '?p=abc' }), true);
  // A fresh tab lands on the home even with the editor's own hash; a reload in the middle of work does not.
  assert.equal(H.isLanding({ ...base, hash: '#workbench', search: '?p=abc', fresh: true }), true);
  assert.equal(H.isLanding({ ...base, hash: '#workbench', fresh: false }), false);
  assert.equal(H.isLanding({ ...base, hash: '#learn', fresh: true }), false);
  assert.equal(H.isLanding({ ...base, hash: '#workbench', search: '?ex=fade', fresh: true }), false);
  assert.equal(H.isLanding({ ...base, hash: '#home' }), true);
  for (const hash of ['#workbench', '#boards', '#learn', '#main']) assert.equal(H.isLanding({ ...base, hash }), false, hash);
  assert.equal(H.isLanding({ ...base, hash: '#home', search: '?ex=blink' }), true);
  assert.equal(H.isLanding(null), false);
});

test('a new visitor is offered the starter of the chosen board', () => {
  const esp = H.featured({ picoOn: true });
  assert.deepEqual([esp.mode, esp.board, esp.starter, esp.action, esp.title], ['starter', 'esp32', 'blink', 'Start with Blink', 'It starts with a little light.']);
  assert.equal(esp.runtime, 'ESP32 DevKit · Arduino C++');
  const pico = H.featured({ picked: 'pico', picoOn: true });
  assert.deepEqual([pico.board, pico.starter, pico.action, pico.title], ['pico', 'pico-blink', 'Start with Pico Blink', 'A small circuit. A bright beginning.']);
  assert.equal(H.featured({ picked: 'pico', picoOn: false }).board, 'esp32');
});

test('a returning visitor is offered their own project until they pick a board', () => {
  const current = { id: 'p1', name: 'Night light', kind: 'pico' };
  const f = H.featured({ current, picoOn: true });
  assert.deepEqual([f.mode, f.title, f.action, f.project, f.board], ['continue', 'Night light', 'Continue building', 'p1', 'pico']);
  assert.match(f.text, /just as you left it/);
  assert.equal(H.featured({ current, picked: 'esp32', picoOn: true }).mode, 'starter');
  assert.equal(H.featured({ current: { id: '', name: 'x', kind: 'esp32' } }).mode, 'starter');
  assert.equal(H.featured({ current: { id: 'p2', name: '', kind: 'esp32' } }).title, 'Your project');
});

test('a starter an admin switched off leaves only the blank project', () => {
  const f = H.featured({ blocked: (k) => k === 'blink' });
  assert.deepEqual([f.mode, f.starter, f.action], ['blank', '', '']);
});

test('parts and wires are counted the way a person would', () => {
  const proj = { parts: [{ type: 'breadboard' }, { type: 'esp32' }, { type: 'led' }, { type: 'resistor' }, { type: 'ground' }, { type: 'label' }, null], wires: [{}, {}, {}] };
  assert.deepEqual(H.counts(proj), { parts: 3, wires: 3 });
  assert.equal(H.countLine(H.counts(proj)), '3 parts · 3 wires');
  assert.equal(H.countLine({ parts: 1, wires: 1 }), '1 part · 1 wire');
  assert.deepEqual(H.counts(null), { parts: 0, wires: 0 });
  assert.deepEqual(H.counts({ parts: 'x' }), { parts: 0, wires: 0 });
});

test('the saved list is the three newest device projects with a short date', () => {
  const list = [{ id: 'a', name: 'A', updated: 5 }, { id: 'b', name: '', updated: 9 }, { id: 'c', name: 'C', updated: 1 }, { id: 'd', name: 'D', updated: 7 }, { name: 'no id' }, null];
  assert.deepEqual(H.recent(list).map((p) => p.id), ['b', 'd', 'a']);
  assert.equal(H.recent(list)[0].name, 'Untitled project');
  assert.deepEqual(H.recent(null), []);
  assert.equal(H.savedLine(Date.UTC(2026, 2, 3, 12), 'en-GB'), 'Saved on this device · 3 Mar 2026');
  assert.equal(H.savedLine(0), 'Saved on this device');
});

test('inspiration is Blink, the weather station and Simon, minus any that are missing or switched off', () => {
  const list = [['blink', 'Blink'], ['simon', 'Simon memory game'], ['weather', 'OLED weather station'], ['fade', 'LED fade']];
  assert.deepEqual(H.inspiration(list).map((e) => e.key), ['blink', 'weather', 'simon']);
  assert.deepEqual(H.inspiration(list, (k) => k === 'simon').map((e) => e.key), ['blink', 'weather']);
  assert.deepEqual(H.inspiration([['blink', 'Blink']]).map((e) => e.name), ['Blink']);
  assert.deepEqual(H.inspiration(null), []);
});

test('a Pico W project is a blank Pico project with the variant set, and the blank is left alone', () => {
  const blank = { name: 'New Pico project', mode: 'js', parts: [{ type: 'breadboard', props: {} }, { type: 'pico', props: { variant: 'pico', x: 1 } }], wires: [] };
  const w = H.asPicoW(blank);
  assert.equal(w.name, 'New Pico W project');
  assert.deepEqual(w.parts[1].props, { variant: 'picow', x: 1 });
  assert.equal(blank.parts[1].props.variant, 'pico');
  assert.equal(blank.name, 'New Pico project');
  assert.equal(w.mode, 'js');
});
