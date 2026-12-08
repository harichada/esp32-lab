// The home page's circuit picture: real part art and wires composed into one SVG.
const test = require('node:test');
const assert = require('node:assert/strict');

globalThis.Parts = {
  T: {
    led: { layer: 3, svg: (p) => '<circle id="glow" cx="0" cy="0" r="5" fill="url(#grad)" data-pin="A"/>' },
    breadboard: { layer: 0, svg: () => '<rect width="100" height="40"/>' },
    broken: { svg: () => { throw new Error('no art'); } },
  },
  gfxBox: (p) => (p.type === 'breadboard' ? { x: p.x, y: p.y, w: 100, h: 40 } : p.type === 'led' ? { x: p.x - 5, y: p.y - 5, w: 10, h: 10 } : null),
  partTransform: (p) => 'translate(' + p.x + ' ' + p.y + ')',
};
globalThis.WIRE_COLORS = { red: '#ff4d4d' };
const V = require('../js/home/preview.js');

const proj = {
  parts: [{ type: 'led', x: 120, y: 10 }, { type: 'breadboard', x: 0, y: 0 }, { type: 'unknown', x: 900, y: 900 }, { type: 'broken', x: 1, y: 1 }, null],
  wires: [{ a: { x: 10, y: 10 }, pts: [{ x: 10, y: 80 }], b: { x: 120, y: 80 }, color: 'red' }, { a: { x: 1, y: 1 }, b: { x: NaN, y: 2 } }, { a: { x: 0, y: 0 }, b: { x: 5, y: 5 }, color: '"/><script>' }],
};

test('the picture frames every drawable part and wire, and nothing else', () => {
  const b = V.bounds(proj, Parts);
  assert.deepEqual(b, { x: -18, y: -18, w: 125 + 36, h: 80 + 36 });
  assert.equal(V.bounds({ parts: [], wires: [] }, Parts), null);
});

test('parts are drawn bottom layer first, with unknown or failing parts left out', () => {
  const svg = V.circuitSvg(proj, { label: 'Blink <1>' });
  assert.ok(svg.indexOf('<rect width="100"') < svg.indexOf('<circle'));
  assert.match(svg, /viewBox="-18 -18 161 116"/);   // the small test circuit fills its board, so nothing is cropped
  assert.match(svg, /role="img" aria-label="Blink &lt;1&gt;"/);
  assert.equal((svg.match(/<g transform=/g) || []).length, 2);
  assert.ok(!svg.includes('data-pin'));
});

test('ids are made unique per picture so two pictures do not share gradients', () => {
  const one = V.circuitSvg(proj), two = V.circuitSvg(proj);
  const id = (s) => /id="(home-pv-\d+-glow)"/.exec(s)[1];
  assert.notEqual(id(one), id(two));
  assert.ok(one.includes('url(#' + id(one).replace('glow', 'grad') + ')'));
  assert.match(one, /aria-hidden="true"/);
});

test('a wire with a broken point is skipped and a wire colour can never carry markup', () => {
  const svg = V.circuitSvg(proj);
  assert.equal((svg.match(/stroke-width="2.8"/g) || []).length, 2);
  assert.ok(svg.includes('stroke="#ff4d4d"'));
  assert.ok(!svg.includes('<script>'));
  assert.equal(V.wireColor('#abc'), '#abc');
  assert.equal(V.wireColor('url(x)'), '#3ddc84');
  assert.equal(V.wireColor('constructor'), '#3ddc84');
});

test('a long, mostly empty breadboard is cropped to the circuit on it', () => {
  const wide = { parts: [{ type: 'breadboard', x: 0, y: 0 }, { type: 'led', x: 20, y: 20 }], wires: [] };
  const real = Parts.gfxBox;
  Parts.gfxBox = (p) => (p.type === 'breadboard' ? { x: 0, y: 0, w: 2000, h: 400 } : real(p));
  const f = V.focusBox(wide, Parts);
  Parts.gfxBox = real;
  assert.deepEqual(f, { x: -18, y: -18, w: 107, h: 107 });
  assert.deepEqual(V.focusBox({ parts: [{ type: 'breadboard', x: 0, y: 0 }], wires: [] }, Parts), { x: -18, y: -18, w: 136, h: 76 });
});

test('a part whose position is not a number is left out, so it can never be written into the markup', () => {
  const bad = { parts: [{ type: 'breadboard', x: 0, y: 0 }, { type: 'led', x: '0)"><img src=x onerror=alert(1)>', y: 5 }, { type: 'led', x: 5, y: 5, rot: 'x' }], wires: [] };
  const svg = V.circuitSvg(bad);
  assert.ok(!svg.includes('<img'));
  assert.equal((svg.match(/<g transform=/g) || []).length, 1);
});

test('nothing drawable gives an empty string, not a broken picture', () => {
  assert.equal(V.circuitSvg(null), '');
  assert.equal(V.circuitSvg({ parts: [{ type: 'unknown' }], wires: [] }), '');
});
