const test = require('node:test'); const assert = require('node:assert');
const M = require('../js/projects/model.js');

const rows = () => [
  { id: 'a', name: 'Weather station', updated: 30, proj: { parts: [{ type: 'esp32' }] } },
  { id: 'b', name: 'blink', updated: 50, proj: { parts: [{ type: 'pico' }, { type: 'led' }] } },
  { id: 'c', name: 'Servo sweep', updated: 10, proj: { parts: [{ type: 'led' }] } },
];

test('rows are newest first by default and the input is not changed', () => {
  const input = rows(); const copy = JSON.stringify(input);
  assert.deepStrictEqual(M.view(input, {}).map((r) => r.id), ['b', 'a', 'c']);
  assert.strictEqual(JSON.stringify(input), copy);
});

test('sorting by name ignores case; ties keep the newest first', () => {
  assert.deepStrictEqual(M.view(rows(), { sort: 'name' }).map((r) => r.id), ['b', 'c', 'a']);
  const same = [{ id: 'x', name: 'Same', updated: 1 }, { id: 'y', name: 'same', updated: 2 }];
  assert.deepStrictEqual(M.view(same, { sort: 'name' }).map((r) => r.id), ['y', 'x']);
});

test('search matches any part of the name, ignoring case and outer spaces', () => {
  assert.deepStrictEqual(M.view(rows(), { query: '  SERVO ' }).map((r) => r.id), ['c']);
  assert.deepStrictEqual(M.view(rows(), { query: 'e' }).map((r) => r.id), ['a', 'c']);
  assert.deepStrictEqual(M.view(rows(), { query: 'zzz' }), []);
});

test('damaged rows are left out', () => {
  const input = [null, { name: 'no id' }, { id: 'ok', name: 7, updated: 'x' }];
  const out = M.view(input, {});
  assert.deepStrictEqual(out.map((r) => r.id), ['ok']);
  assert.strictEqual(out[0].name, 'Untitled');
  assert.strictEqual(out[0].updated, 0);
});

test('the board of a project is read from its parts', () => {
  const [a, b, c] = rows();
  assert.strictEqual(M.boardOf(a.proj), 'esp32');
  assert.strictEqual(M.boardOf(b.proj), 'pico');
  assert.strictEqual(M.boardOf(c.proj), '');
  assert.strictEqual(M.boardOf({ board: 'pico', parts: [] }), 'pico');
  assert.strictEqual(M.boardOf(null), '');
  assert.strictEqual(M.boardLabel('esp32'), 'ESP32');
  assert.strictEqual(M.boardLabel('pico'), 'Raspberry Pi Pico');
  assert.strictEqual(M.boardLabel(''), '');
});

test('toggle adds and removes one id and returns a new list', () => {
  const sel = ['a'];
  const more = M.toggle(sel, 'b');
  assert.deepStrictEqual(more, ['a', 'b']);
  assert.deepStrictEqual(sel, ['a']);
  assert.deepStrictEqual(M.toggle(more, 'a'), ['b']);
});

test('a range selects everything between the anchor and the target, in either direction', () => {
  const order = ['a', 'b', 'c', 'd', 'e'];
  assert.deepStrictEqual(M.range(['a'], order, 'b', 'd'), ['a', 'b', 'c', 'd']);
  assert.deepStrictEqual(M.range([], order, 'd', 'b'), ['b', 'c', 'd']);
  assert.deepStrictEqual(M.range(['e'], order, 'gone', 'c'), ['e', 'c'], 'no anchor on screen: only the target is added');
  assert.deepStrictEqual(M.range(['e'], order, 'a', 'gone'), ['e']);
});

test('prune drops ids that are no longer shown; all selects what is shown', () => {
  assert.deepStrictEqual(M.prune(['a', 'x', 'c'], ['c', 'a', 'b']), ['a', 'c']);
  assert.deepStrictEqual(M.all(['c', 'a']), ['c', 'a']);
});

test('the selection summary reads naturally', () => {
  assert.strictEqual(M.countLabel(0), 'No projects selected');
  assert.strictEqual(M.countLabel(1), '1 project selected');
  assert.strictEqual(M.countLabel(4), '4 projects selected');
});

test('the days-left label', () => {
  assert.strictEqual(M.daysLabel(30), 'Removed in 30 days');
  assert.strictEqual(M.daysLabel(1), 'Removed in 1 day');
  assert.strictEqual(M.daysLabel(0), 'Removed today');
});

test('download file names are safe, end in .json and never repeat', () => {
  assert.deepStrictEqual(M.fileNames(['My project', 'My project', 'a/b\\c:d', '', '..', 'my PROJECT']),
    ['My_project.json', 'My_project-2.json', 'a_b_c_d.json', 'project.json', 'project-2.json', 'my_PROJECT-3.json']);
  assert.strictEqual(M.fileNames(['x'.repeat(200)])[0].length, 80 + '.json'.length);
});

test('download file names avoid device names and a leading dash', () => {
  assert.deepStrictEqual(M.fileNames(['CON', 'nul.txt', '-rf', 'console']), ['CON_.json', 'nul.txt_.json', 'rf.json', 'console.json']);
});

test('a stored "__proto__" field does not become the row prototype', () => {
  const out = M.view([JSON.parse('{"id":"a","name":"A","updated":1,"__proto__":{"archived":5}}')], {});
  assert.strictEqual(Object.getPrototypeOf(out[0]), Object.prototype);
});
