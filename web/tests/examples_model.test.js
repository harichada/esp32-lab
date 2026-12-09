// The Examples dialog's decisions: what a row says, and how search, board and level combine.
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../js/examples/model.js');

const proj = (o) => Object.assign({ name: 'X', mode: 'qemu', notes: '', parts: [{ type: 'esp32' }], wires: [] }, o);
const ROWS = [
  M.row({ key: 'blink', name: 'Blink', level: 'Beginner' }, proj({ notes: 'Blinks the LED on GPIO2.', parts: [{ type: 'breadboard' }, { type: 'esp32' }, { type: 'led' }, { type: 'resistor' }], wires: [{}, {}, {}] }), false),
  M.row({ key: 'snake', name: '🎮 Snake game (OLED)', level: 'Advanced' }, proj({ mode: 'js', notes: 'A game on the SSD1306 OLED.' }), true),
  M.row({ key: 'rc', name: 'RC charge curve', level: 'Intermediate' }, proj({ mode: 'circuit', notes: 'R and C only.', parts: [{ type: 'resistor' }, { type: 'capacitor' }], wires: [{}] }), false),
];

test('a row carries the example\'s own name and notes, how it runs, and real counts', () => {
  const [blink, snake, rc] = ROWS;
  assert.deepEqual({ name: blink.name, notes: blink.notes, runtime: blink.runtime, counts: blink.counts, level: blink.level, locked: blink.locked, ok: blink.ok },
    { name: 'Blink', notes: 'Blinks the LED on GPIO2.', runtime: 'Arduino C++', counts: '3 parts · 3 wires', level: 'Beginner', locked: false, ok: true });
  assert.equal(snake.runtime, 'Browser JavaScript');
  assert.equal(snake.locked, true);
  assert.equal(snake.name, '🎮 Snake game (OLED)');   // markers in the name are kept
  assert.equal(rc.runtime, 'Circuit only');
  assert.equal(rc.counts, '2 parts · 1 wire');
});

test('an example with no microcontroller is circuit only, whatever its mode says', () => {
  assert.equal(M.runtimeOf(proj({ mode: 'qemu', parts: [{ type: 'led' }] })), 'Circuit only');
  assert.equal(M.runtimeOf(proj({ mode: 'js', parts: [{ type: 'pico' }] })), 'Browser JavaScript');
  assert.equal(M.runtimeOf(proj({ mode: 'qemu', parts: [{ type: 'pico' }] })), 'Arduino C++');
});

test('an example that cannot be built still gets a row, with no invented text', () => {
  const r = M.row({ key: 'bad', name: 'Broken', level: 'Beginner' }, null, false);
  assert.deepEqual({ name: r.name, notes: r.notes, runtime: r.runtime, counts: r.counts, ok: r.ok }, { name: 'Broken', notes: '', runtime: '', counts: '', ok: false });
});

test('search matches the name and the notes, ignoring case and extra spaces', () => {
  const keys = (q, level) => M.filter(ROWS, { query: q, level: level }).map((r) => r.key);
  assert.deepEqual(keys('', 'all'), ['blink', 'snake', 'rc']);
  assert.deepEqual(keys('  BLINK ', 'all'), ['blink']);
  assert.deepEqual(keys('oled', 'all'), ['snake']);          // in the name
  assert.deepEqual(keys('ssd1306', 'all'), ['snake']);       // only in the notes
  assert.deepEqual(keys('led gpio2', 'all'), ['blink']);     // every word must match
  assert.deepEqual(keys('nothing-like-this', 'all'), []);
});

test('search and the level filter combine', () => {
  const keys = (q, level) => M.filter(ROWS, { query: q, level: level }).map((r) => r.key);
  assert.deepEqual(keys('', 'Beginner'), ['blink']);
  assert.deepEqual(keys('oled', 'Beginner'), []);
  assert.deepEqual(keys('oled', 'Advanced'), ['snake']);
  assert.deepEqual(keys('', 'Unknown level'), ['blink', 'snake', 'rc']);   // an unknown level is treated as all
});

test('a Blank row tagged Start shows under All levels only, and search finds it like any other row', () => {
  const blank = M.row({ key: 'blank', name: 'Blank', level: M.START }, proj({ name: 'Blank (ESP32 on breadboard)', notes: '' }), false);
  const all = ROWS.concat([blank]);
  const keys = (q, level) => M.filter(all, { query: q, level: level }).map((r) => r.key);
  assert.equal(M.START, 'Start');
  assert.equal(blank.level, 'Start');
  assert.deepEqual(keys('', 'all'), ['blink', 'snake', 'rc', 'blank']);
  for (const level of ['Beginner', 'Intermediate', 'Advanced']) assert.equal(keys('', level).includes('blank'), false, level);
  assert.deepEqual(keys('blank', 'all'), ['blank']);
  assert.deepEqual(keys('blank', 'Beginner'), []);
  assert.equal(M.LEVELS.includes('Start'), false);   // no filter button for it
});

test('the count line and the tab labels come from the data', () => {
  assert.equal(M.countLine(12, 35), '12 of 35 circuits');
  assert.equal(M.countLine(1, 1), '1 of 1 circuit');
  assert.equal(M.countLine(0, 7), '0 of 7 circuits');
  assert.deepEqual(M.LEVELS, ['all', 'Beginner', 'Intermediate', 'Advanced']);
  assert.equal(M.levelLabel('all'), 'All levels');
  assert.equal(M.levelLabel('Advanced'), 'Advanced');
});

test('the board choice falls back to one that is available', () => {
  assert.equal(M.pickBoard(['esp32', 'pico'], 'pico', 'esp32'), 'pico');
  assert.equal(M.pickBoard(['esp32'], 'pico', 'esp32'), 'esp32');
  assert.equal(M.pickBoard(['esp32', 'pico'], '', 'pico'), 'pico');
  assert.equal(M.pickBoard(['esp32', 'pico'], 'nonsense', 'also-nonsense'), 'esp32');
  assert.equal(M.pickBoard([], 'pico', ''), 'esp32');
});

test('the arrow keys move between board tabs and wrap', () => {
  assert.equal(M.nextTab(['esp32', 'pico'], 'esp32', 'ArrowRight'), 'pico');
  assert.equal(M.nextTab(['esp32', 'pico'], 'pico', 'ArrowRight'), 'esp32');
  assert.equal(M.nextTab(['esp32', 'pico'], 'esp32', 'ArrowLeft'), 'pico');
  assert.equal(M.nextTab(['esp32', 'pico'], 'pico', 'Home'), 'esp32');
  assert.equal(M.nextTab(['esp32', 'pico'], 'esp32', 'End'), 'pico');
  assert.equal(M.nextTab(['esp32', 'pico'], 'esp32', 'a'), '');
});

test('a board card names the runtime most of its examples use, and counts them', () => {
  const rows = [{ runtime: 'Arduino C++' }, { runtime: 'Browser JavaScript' }, { runtime: 'Arduino C++' }, { runtime: 'Circuit only' }, { runtime: '' }];
  assert.equal(M.boardRuntime(rows), 'Arduino C++');
  assert.equal(M.boardRuntime([{ runtime: 'Browser JavaScript' }, { runtime: 'Circuit only' }, { runtime: 'Circuit only' }]), 'Browser JavaScript');
  // A tie goes to the runtime met first; a board with no code examples, or none at all, names nothing.
  assert.equal(M.boardRuntime([{ runtime: 'Browser JavaScript' }, { runtime: 'Arduino C++' }]), 'Browser JavaScript');
  assert.equal(M.boardRuntime([{ runtime: 'Circuit only' }]), '');
  assert.equal(M.boardRuntime([]), '');
  assert.equal(M.boardRuntime(null), '');
  assert.equal(M.examplesLine(35), '35 examples');
  assert.equal(M.examplesLine(1), '1 example');
  assert.equal(M.examplesLine(0), '0 examples');
});
