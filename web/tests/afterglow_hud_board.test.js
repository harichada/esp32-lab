'use strict';
// The Afterglow corner readout on the workbench names the board the project has, not the board last picked
// in the Boards explorer (#hudBoard). The explorer's board is only for the Learn / Boards 3D scene.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SKIN = fs.readFileSync(path.join(__dirname, '..', 'js', 'afterglow', 'skin.js'), 'utf8');

function load() {
  const html = { getAttribute: () => 'dark', setAttribute() {}, classList: { add() {}, remove() {}, toggle() {} } };
  const doc = {
    documentElement: html, readyState: 'complete', currentScript: { src: 'https://x.test/js/afterglow/skin.js?v=9' },
    querySelector: (s) => (s === 'meta[name="skin"]' ? { getAttribute: () => 'afterglow' } : null),
    querySelectorAll: () => [],
    getElementById: () => null, addEventListener() {}, body: {}, createElement: () => ({ getContext: () => null }),
  };
  const win = { document: doc, location: { search: '' }, URLSearchParams, URL, matchMedia: () => ({ matches: false }), navigator: {}, performance: { now: () => 0 }, setTimeout, clearInterval, setInterval };
  vm.runInNewContext(SKIN, { window: win, globalThis: win, URLSearchParams, URL });
  return win.AfterglowSkin;
}
const plain = (l2) => Array.from(l2, (p) => p[0]);

test('the workbench board comes from the project parts', () => {
  const S = load();
  assert.deepEqual(JSON.parse(JSON.stringify(S.projectBoard({ parts: [{ type: 'breadboard' }, { type: 'esp32' }, { type: 'led' }] }))), { kind: 'esp32', label: 'ESP32-WROOM-32 DevKit' });
  assert.deepEqual(JSON.parse(JSON.stringify(S.projectBoard({ parts: [{ type: 'pico' }, { type: 'led' }] }))), { kind: 'pico', label: 'RP2040 Raspberry Pi Pico' });
  assert.equal(S.projectBoard({ parts: [{ type: 'pico', props: { variant: 'picow' } }] }).label, 'Raspberry Pi Pico W');
  // an ESP32 wins when both are on the board, as Boards.boardKind decides it
  assert.equal(S.projectBoard({ parts: [{ type: 'pico' }, { type: 'esp32' }] }).kind, 'esp32');
});

test('no board part means no board name, and proj.board alone does not invent one', () => {
  const S = load();
  assert.equal(S.projectBoard({ parts: [{ type: 'breadboard' }, { type: 'led' }] }), null);
  assert.equal(S.projectBoard({ parts: [], board: 'pico' }), null);
  assert.equal(S.projectBoard(null), null);
  assert.deepEqual(plain(S.hudLine2(null, 'Idle', false)), ['VCC 3.3 V', 'Idle']);
});

test('clock and the second line follow the project board', () => {
  const S = load();
  const esp = S.projectBoard({ parts: [{ type: 'esp32' }] });
  const pico = S.projectBoard({ parts: [{ type: 'pico' }] });
  assert.deepEqual(plain(S.hudLine2(esp, 'Running · QEMU', false)), ['ESP32-WROOM-32 DevKit', 'VCC 3.3 V', 'CLK 240 MHz', 'Running · QEMU']);
  assert.deepEqual(plain(S.hudLine2(pico, 'Running', false)), ['RP2040 Raspberry Pi Pico', 'VCC 3.3 V', 'CLK 133 MHz', 'Running']);
});

test('the workbench readout never reads the explorer selector; the Learn / Boards scene still may', () => {
  assert.match(SKIN, /var wb2 = hudLine2\(projectBoard\(lab && lab\.proj\), st, running\);/);
  assert.match(SKIN, /h\[0\] === wrap \? wb2 : ex2/);
  // #hudBoard is read in exactly one place, explorerBoard(), which feeds only the explorer line
  assert.equal((SKIN.match(/getElementById\('hudBoard'\)/g) || []).length, 1);
  const ex = SKIN.slice(SKIN.indexOf('function explorerBoard()'), SKIN.indexOf('function gpioText(kind)'));
  assert.match(ex, /getElementById\('hudBoard'\)/);
  assert.match(SKIN, /var ex2 = hudLine2\(explorerBoard\(\), st, running\);/);
});
