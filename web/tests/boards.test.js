// Board tags and the welcome picker. One list, read by both shells.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Examples, Parts } = require('./tools/load-parts');
const Boards = require('../js/boards.js');
const Pico = require('../js/parts/pico.js');

test('every current example is tagged esp32', () => {
  Boards.tagAll();
  assert.equal(Examples.LIST.length, 42);
  const esp = Examples.LIST.filter((row) => Boards.boardOf(row[0], row) === 'esp32');
  assert.equal(esp.length, 42);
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
  assert.equal(Examples.LIST.filter((row) => row[3] === 'esp32').length, 42);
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
  assert.equal(Boards.count('esp32'), 42);
  assert.equal(Boards.count('pico'), 3);
  const html = Boards.cardsHtml('board-choice');
  assert.match(html, /data-board="esp32"[\s\S]*42 examples/);
  assert.match(html, /data-board="pico"[\s\S]*3 examples/);
  assert.equal(Boards.runAsLabel('pico'), 'Arduino C++ (Pico)');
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
test('the Home catalog includes every existing board and the Pico W variant, but no new board family', () => {
  const html = Boards.catalogHtml('board-choice');
  assert.equal((html.match(/data-catalog-id=/g) || []).length, 3);
  assert.match(html, /data-board="esp32"/);
  assert.match(html, /data-board="pico"/);
  assert.match(html, /data-blank="picow"/);
  assert.match(html, /radio is not emulated/);
  assert.deepEqual(Boards.available(), ['esp32', 'pico']);
  const prior = Pico.enabled;
  try {
    Pico.enabled = () => false;
    const disabled = Boards.catalogHtml('board-choice');
    assert.equal((disabled.match(/data-catalog-id=/g) || []).length, 1);
    assert.doesNotMatch(disabled, /data-blank="picow"|data-board="pico"/);
    assert.throws(() => Boards.blankProject('picow'), /disabled/);
  } finally { Pico.enabled = prior; }
});
test('the Pico W catalog action creates the supported variant without changing its electrical model', () => {
  const project = Boards.blankProject('picow');
  assert.equal(project.mode, 'js');
  const board = project.parts.find(part => part.type === 'pico');
  assert.equal(board.props.variant, 'picow');
  assert.equal(project.parts.filter(part => part.type === 'pico').length, 1);
  assert.ok(!project.parts.some(part => part.type === 'picow'));
  assert.throws(() => Boards.blankProject('uno'), /Unsupported/);
});

test('circuit previews render the complete circuit in layer order without changing it', () => {
  const project = Examples.EX.blink();
  const original = JSON.stringify(project);
  const preview = Boards.circuitPreview(project);
  assert.equal((preview.match(/class="example-preview-part"/g) || []).length, project.parts.length);
  assert.equal((preview.match(/class="example-preview-wire"/g) || []).length, project.wires.length);
  assert.ok(preview.indexOf('data-preview-type="breadboard"') < preview.indexOf('data-preview-type="esp32"'));
  assert.doesNotMatch(preview, /data-pin=/);
  assert.equal(JSON.stringify(project), original);
});

test('circuit previews include rotated parts and all wire bends in their frame', () => {
  const project = {
    parts: [{ id: 'R', type: 'resistor', x: -80, y: -40, rot: 1, props: { r: 220 } }],
    wires: [{ a: { x: -80, y: -40 }, b: { x: 700, y: 800 }, pts: [{ x: -150, y: -200 }], color: 'green' }],
  };
  const frame = Boards.circuitPreview(project).match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);
  assert.ok(frame[0] < -150 && frame[1] < -200);
  assert.ok(frame[0] + frame[2] > 700 && frame[1] + frame[3] > 800);
  assert.throws(() => Boards.circuitPreview({ parts: [{ type: 'not-a-part' }] }), /Missing artwork/);
  assert.ok(Parts.T.resistor);
});

test('example tables filter by board and query and retain tab and table semantics', () => {
  const gallery = Boards.galleryHtml('pico', '', 'button');
  assert.match(gallery, /role="tablist"/);
  assert.match(gallery, /role="table"/);
  assert.match(gallery, /data-board-tab="pico" aria-selected="true"/);
  assert.equal((gallery.match(/data-ex=/g) || []).length, 1);
  assert.match(gallery, /data-ex="pico-button"/);
  assert.doesNotMatch(gallery, /data-ex="blink"/);
  assert.match(Boards.galleryHtml('pico', '', 'no-such-example'), /No examples match/);
});

test('every registered example has a complete finite circuit preview', () => {
  for (const [key] of Examples.LIST) {
    const project = Examples.EX[key]();
    const preview = Boards.circuitPreview(project);
    assert.doesNotMatch(preview, /NaN|Infinity/, key);
    assert.equal((preview.match(/class="example-preview-part"/g) || []).length, project.parts.length, key);
    assert.equal((preview.match(/class="example-preview-wire"/g) || []).length, project.wires.length, key);
  }
});
