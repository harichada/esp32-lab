// Board tags and the welcome picker. One list, read by both shells.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Examples } = require('./tools/load-parts');
const Boards = require('../js/boards.js');
const Pico = require('../js/parts/pico.js');

test('every current example is tagged esp32', () => {
  Boards.tagAll();
  assert.equal(Examples.LIST.length, 44);
  const esp = Examples.LIST.filter((row) => Boards.boardOf(row[0], row) === 'esp32');
  assert.equal(esp.length, 44);
  assert.ok(esp.every((row) => row[3] === 'esp32'));
  assert.equal(Boards.levelOf('blank'), 'Start');
  assert.equal(Boards.levelOf('blink'), 'Beginner');
  assert.equal(Boards.levelOf('fade'), 'Intermediate');
  assert.equal(Boards.levelOf('remote'), 'Advanced');
});

test('the three Pico sketches are the only pico examples', () => {
  Pico._force = true;
  try { Pico.install(); }
  finally { Pico._force = false; }
  Boards.tagAll();
  const pico = Examples.LIST.filter((row) => row[3] === 'pico').map((row) => row[0]).sort();
  assert.deepEqual(pico, ['pico-blink', 'pico-button', 'pico-pot']);
  assert.equal(Examples.LIST.filter((row) => row[3] === 'esp32').length, 44);
  assert.equal(Boards.examplesFor('pico').map((row) => row.key).sort().join(','), 'pico-blink,pico-button,pico-pot');
  assert.equal(Boards.examplesFor('esp32').some((row) => row.key === 'pico-blink'), false);
  assert.equal(Boards.levelOf('pico-blink'), 'Beginner');
  assert.deepEqual(Boards.grouped('pico').map((group) => group.level), ['Beginner']);
  assert.equal(Boards.grouped('pico')[0].items.length, 3);
});

test('clearBoardQuery drops board and keeps the other parameters', () => {
  const prevLoc = global.location, prevHist = global.history, seen = [];
  global.location = { href: 'http://lab.test/lab/?board=esp32&resume=0', search: '?board=esp32&resume=0' };
  global.history = { replaceState: (_a, _b, url) => {
    seen.push(String(url));
    global.location.href = 'http://lab.test' + url;
    global.location.search = String(url).includes('?') ? String(url).slice(String(url).indexOf('?')) : '';
  } };
  try {
    Boards.clearBoardQuery();
    assert.deepEqual(seen, ['/lab/?resume=0']);
    Boards.clearBoardQuery();
    assert.equal(seen.length, 1);
  } finally {
    if (prevLoc === undefined) delete global.location; else global.location = prevLoc;
    if (prevHist === undefined) delete global.history; else global.history = prevHist;
  }
});

test('board cards count the shared list, and the run-as label follows the board', () => {
  Pico._force = true;
  try { Pico.install(); }
  finally { Pico._force = undefined; }
  assert.equal(Boards.count('esp32'), 44);
  assert.equal(Boards.count('pico'), 3);
  const html = Boards.cardsHtml('board-choice');
  assert.match(html, /data-board="esp32"[\s\S]*44 examples/);
  assert.match(html, /data-board="pico"[\s\S]*3 examples/);
  assert.equal(Boards.runAsLabel('pico'), 'Arduino C++ (Pico emulator)');
  assert.equal(Boards.runAsLabel('esp32'), 'Arduino C++ (ESP32)');
  assert.equal(Boards.boardKind({ board: 'pico', parts: [{ type: 'pico' }] }), 'pico');
  assert.equal(Boards.boardKind({ board: 'esp32', parts: [{ type: 'esp32' }] }), 'esp32');
  assert.equal(Boards.boardKind({ board: 'pico', parts: [{ type: 'pico' }, { type: 'esp32' }] }), 'esp32');
  assert.equal(Boards.boardKind({ board: 'pico', parts: [] }), 'pico');
});

test('the picker is skipped when Pico is off and follows the link and the memory', () => {
  assert.deepEqual(Boards.choose({ pico: false, query: 'pico', memory: 'pico' }), { step: 'gallery', board: 'esp32', single: true });
  assert.deepEqual(Boards.choose({ pico: true, query: '', memory: '' }), { step: 'pick', board: '', single: false });
  assert.deepEqual(Boards.choose({ pico: true, query: 'pico', memory: 'esp32' }), { step: 'gallery', board: 'pico', single: false });
  assert.deepEqual(Boards.choose({ pico: true, query: 'esp32', memory: 'pico' }), { step: 'gallery', board: 'esp32', single: false });
  assert.deepEqual(Boards.choose({ pico: true, query: '', memory: 'esp32' }), { step: 'gallery', board: 'esp32', single: false });
  assert.deepEqual(Boards.choose({ pico: true, query: 'nope', memory: '' }), { step: 'pick', board: '', single: false });
});
