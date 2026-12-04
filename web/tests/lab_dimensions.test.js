'use strict';
// The dimension lines drawn round the 3D board: every figure must come from the board definition.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

globalThis.Lab3D = {};
require(path.join(__dirname, '../js/lab3d/schema.js'));
require(path.join(__dirname, '../js/lab3d/boards/esp32-devkit-v1.js'));
require(path.join(__dirname, '../js/lab3d/boards/pico.js'));
const D = require(path.join(__dirname, '../js/lab3d/dimensions.js'));
const schema = (id) => globalThis.Lab3D.schema.get(id);

test('figures are the board definition\'s own numbers', () => {
  for (const id of ['esp32', 'pico']) {
    const s = schema(id), dims = D.plan(s), by = Object.fromEntries(dims.map((d) => [d.id, d]));
    assert.equal(by.length.text, D.figure(s.pcb.w));
    assert.equal(by.width.text, D.figure(s.pcb.d));
    const zs = s.headers.map((h) => h.z);
    assert.equal(by.rows.text, D.figure(Math.max(...zs) - Math.min(...zs)));
  }
  assert.equal(D.plan(schema('pico')).find((d) => d.id === 'rows').text, '17.78 mm');
  assert.equal(D.plan(schema('esp32')).find((d) => d.id === 'length').text, '51.5 mm');
});

test('each dimension line is as long as the figure on it, and lies outside the board', () => {
  for (const id of ['esp32', 'pico']) {
    const s = schema(id);
    for (const d of D.plan(s)) {
      const len = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]);
      assert.ok(Math.abs(len - parseFloat(d.text)) < 1e-9, id + ' ' + d.id);
      for (const p of [d.a, d.b]) assert.ok(Math.abs(p[0]) > s.pcb.w / 2 || Math.abs(p[1]) > s.pcb.d / 2, id + ' ' + d.id + ' is off the board');
      assert.equal(Math.hypot(d.out[0], d.out[1]), 1);
    }
  }
});

test('a dimension is its line, two extension lines and two ticks; no extension line touches the outline', () => {
  const s = schema('pico'), dims = D.plan(s), seg = D.segments(dims);
  assert.equal(seg.length, dims.length * 5 * 4);
  assert.ok(seg.every(Number.isFinite));
  // The length dimension's first extension line starts clear of the board edge.
  const z0 = seg[4 + 1];
  assert.ok(z0 > s.pcb.d / 2 && z0 < s.pcb.d / 2 + D.OFFSET_MM);
});

test('the summary sentence carries the same figures in words', () => {
  assert.equal(D.summary(schema('pico')), 'Board 51 × 21 mm, 1 mm thick. Pin rows 17.78 mm apart, pins every 2.54 mm.');
  const one = Object.assign({}, schema('pico'), { headers: schema('pico').headers.slice(0, 1) });
  assert.equal(D.plan(one).length, 2, 'one row of pins has no row spacing to show');
  assert.equal(D.summary(one), 'Board 51 × 21 mm, 1 mm thick.');
});

test('figures drop trailing zeros and rounding noise', () => {
  assert.equal(D.figure(28), '28 mm');
  assert.equal(D.figure(8.89 * 2), '17.78 mm');
  assert.equal(D.figure(1.6), '1.6 mm');
});
