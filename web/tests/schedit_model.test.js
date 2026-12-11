// Schematic editing, phase 1: hand-set positions live on the part (part.sch), Tidy is untouched without them,
// and they survive saving, importing and undo. See web/js/schedit/model.js and place.js.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..');
for (const f of ['solver.js', 'parts.js', 'parts-art.js', 'sim.js', 'remote_logic.js', 'examples.js', 'basic.js', 'bom.js', 'parts/registry.js', 'parts/sensors.js', 'parts/displays.js', 'parts/examples-sensors-displays.js', 'parts/ics.js', 'parts/passives.js', 'parts/examples-ics.js', 'parts/actuators.js', 'parts/power.js', 'parts/semis.js', 'parts/examples-actuators.js', 'parts/pico.js', 'netlist.js', 'schematic.js', 'schedit/model.js', 'schedit/place.js']) require('../js/' + f);
const { layout, signature, toSvg } = globalThis.Schematic;
const Model = globalThis.SchEditModel;
const Place = globalThis.SchEditPlace;
const E = globalThis.Examples;

const clone = (p) => JSON.parse(JSON.stringify(p));
const build = (key) => clone(typeof E.EX[key] === 'function' ? E.EX[key]() : E.EX[key]);
const shape = (m) => JSON.stringify({
  s: m.symbols.map((s) => [s.id, s.x, s.y, s.w, s.h, s.terms.map((t) => [t.name, t.x, t.y, t.dir])]),
  p: m.polys.map((pl) => [pl.net, pl.pts]), r: m.rails.map((r) => [r.kind, r.px, r.py, r.dir]), b: m.bounds,
});
const withPlace = (proj) => layout(proj, { match: false, place: Place.placer(proj) || undefined });
const fakeDoc = (content) => ({ querySelector: () => (content == null ? null : { getAttribute: () => content }) });

test('off by default; the server switch turns it on; the address wins for that page load', () => {
  assert.equal(Model.enabled(fakeDoc(null), ''), false);
  assert.equal(Model.enabled(fakeDoc('home=1,schedit=0'), ''), false);
  assert.equal(Model.enabled(fakeDoc('home=1,schedit=1'), ''), true);
  assert.equal(Model.enabled(fakeDoc('schedit=1'), '?schedit=0'), false);
  assert.equal(Model.enabled(fakeDoc(null), '?schedit=1'), true);
  assert.equal(Model.enabled(fakeDoc('xschedit=1'), '?schedit=maybe'), false);
});

test('the grid is the schematic\'s own', () => {
  assert.equal(Model.GRID, globalThis.Schematic.GRID);
});

test('with no hand-set positions there is no placer and the Tidy layout is exactly the one from before', () => {
  for (const key of ['blink', 'button', 'pot', 'i2c', 'rc']) {
    const proj = build(key), untouched = JSON.stringify(proj);
    assert.equal(Model.hasPositions(proj), false, key);
    assert.equal(Place.placer(proj), null, key);
    assert.equal(shape(withPlace(proj)), shape(layout(proj, { match: false })), key);
    assert.equal(JSON.stringify(proj), untouched, key + ': the project is not written to');
  }
});

test('pinning every symbol where Tidy drew it moves nothing', () => {
  const proj = build('blink');
  const before = layout(proj, { match: false });
  const n = Model.pinAll(proj, before);
  assert.equal(n, before.symbols.length);
  assert.ok(Model.hasPositions(proj));
  const after = withPlace(proj);
  assert.deepEqual(after.symbols.map((s) => [s.id, s.x, s.y, s.w, s.h]), before.symbols.map((s) => [s.id, s.x, s.y, s.w, s.h]));
  assert.equal(Model.pinAll(proj, after), 0, 'a second pin writes nothing');
});

test('a moved symbol is drawn at its new place, its pins move with it, and every net is still routed to it', () => {
  const proj = build('blink');
  const before = layout(proj, { match: false });
  Model.pinAll(proj, before);
  const sym = before.symbols.find((s) => s.kind === 'R' || s.kind === 'LED');
  assert.ok(sym);
  assert.equal(Model.moveBy(proj, [sym.id], 203, -98), 1);
  const after = withPlace(proj);
  const moved = after.symbols.find((s) => s.id === sym.id);
  assert.deepEqual([moved.x, moved.y], [sym.x + 200, sym.y - 100]);          // whole grid steps
  for (const t of moved.terms) assert.deepEqual([t.x, t.y], [moved.x + t.lx, moved.y + t.ly]);
  for (const other of after.symbols) if (other.id !== sym.id) {
    const was = before.symbols.find((s) => s.id === other.id);
    assert.deepEqual([other.x, other.y], [was.x, was.y], other.id + ' stayed');
  }
  // Each wired pin of the moved part is the end of a drawn wire or carries its own ground/supply mark.
  const ends = new Set();
  for (const pl of after.polys) { ends.add(pl.pts[0].x + ',' + pl.pts[0].y); ends.add(pl.pts[pl.pts.length - 1].x + ',' + pl.pts[pl.pts.length - 1].y); }
  const onPath = (t) => after.polys.some((pl) => pl.pts.some((p, i) => i > 0 && between(pl.pts[i - 1], p, t)));
  for (const t of moved.terms) if (!t.nc && !t.rail) assert.ok(ends.has(t.x + ',' + t.y) || onPath(t), 'pin ' + t.name + ' is wired');
  assert.doesNotThrow(() => toSvg(after, null));
});
function between(a, b, t) {
  if (a.x === b.x) return t.x === a.x && t.y >= Math.min(a.y, b.y) && t.y <= Math.max(a.y, b.y);
  if (a.y === b.y) return t.y === a.y && t.x >= Math.min(a.x, b.x) && t.x <= Math.max(a.x, b.x);
  return false;
}

test('Re-tidy forgets every position and the sheet is the Tidy one again', () => {
  const proj = build('blink'), untouched = JSON.stringify(proj);
  const tidy = shape(layout(proj, { match: false }));
  Model.pinAll(proj, layout(proj, { match: false }));
  Model.moveBy(proj, [proj.parts.find((p) => p.type === 'led').id], 100, 100);
  assert.notEqual(shape(withPlace(proj)), tidy);
  assert.ok(Model.clearPositions(proj) > 0);
  assert.equal(Model.hasPositions(proj), false);
  assert.equal(JSON.stringify(proj), untouched, 'nothing of the edit is left in the project');
  assert.equal(shape(withPlace(proj)), tidy);
});

test('a quarter turn swaps the box, keeps its centre, turns the pins clockwise, and four turns come back', () => {
  const proj = build('blink');
  let m = layout(proj, { match: false });
  Model.pinAll(proj, m);
  const r0 = m.symbols.find((s) => s.kind === 'R');
  const pins0 = r0.terms.map((t) => [t.name, t.x, t.y, t.dir]);
  const centre = (s) => [s.x + s.w / 2, s.y + s.h / 2];
  assert.equal(Model.turn(proj, [r0.id], m), 1);
  m = withPlace(proj);
  const r1 = m.symbols.find((s) => s.id === r0.id);
  assert.deepEqual([r1.w, r1.h], [r0.h, r0.w]);
  assert.deepEqual(centre(r1), centre(r0));
  assert.equal(r1.rot, 1);
  assert.match(r1.turn, /^rotate\(90 /);
  const cw = { l: 't', t: 'r', r: 'b', b: 'l' };
  for (const t of r1.terms) {
    const was = r0.terms.find((q) => q.name === t.name);
    assert.equal(t.dir, cw[was.dir], t.name);
    // (dx, dy) from the centre becomes (-dy, dx)
    const c = centre(r0);
    assert.deepEqual([t.x - c[0], t.y - c[1]], [-(was.y - c[1]), was.x - c[0]], t.name);
    assert.equal(t.x % 10, 0); assert.equal(t.y % 10, 0);
  }
  assert.match(toSvg(m, null), /<g transform="rotate\(90 /);
  for (let i = 0; i < 3; i++) { assert.equal(Model.turn(proj, [r0.id], m), 1); m = withPlace(proj); }
  const back = m.symbols.find((s) => s.id === r0.id);
  assert.deepEqual(back.terms.map((t) => [t.name, t.x, t.y, t.dir]), pins0);
  assert.equal(back.turn, undefined);
  assert.equal(proj.parts.find((p) => p.id === r0.id).sch.r, undefined, 'no turn is stored as no field');
});

test('boards and chips are not turned: their pin names would lie on their side', () => {
  const proj = build('blink');
  const m = layout(proj, { match: false });
  Model.pinAll(proj, m);
  const board = m.symbols.find((s) => s.kind === 'ESP');
  assert.equal(Model.canTurn(board), false);
  assert.equal(Model.turn(proj, [board.id], m), 0);
  // A turn saved by hand in a file is ignored for a board too.
  proj.parts.find((p) => p.id === board.id).sch.r = 1;
  const after = withPlace(proj).symbols.find((s) => s.id === board.id);
  assert.deepEqual([after.w, after.h, after.turn], [board.w, board.h, undefined]);
});

test('a part added after the sheet was arranged is drawn beside it, clear of the placed symbols', () => {
  const proj = build('blink');
  Model.pinAll(proj, layout(proj, { match: false }));
  const led = proj.parts.find((p) => p.type === 'led');
  const extra = clone(led); extra.id = 'ledX'; extra.x += 400; extra.y += 300; delete extra.sch;
  proj.parts.push(extra);
  const m = withPlace(proj);
  const sym = m.symbols.find((s) => s.id === 'ledX');
  assert.ok(sym && sym.loose);
  for (const other of m.symbols) if (other.id !== 'ledX') assert.ok(sym.x >= other.x + other.w + 60, 'right of ' + other.id);
});

test('a part added later is pinned by the next edit and can then be moved like the rest', () => {
  const proj = build('blink');
  Model.pinAll(proj, layout(proj, { match: false }));
  const led = proj.parts.find((p) => p.type === 'led');
  const extra = clone(led); extra.id = 'ledX'; extra.x += 400; extra.y += 300; delete extra.sch;
  proj.parts.push(extra);
  const m = withPlace(proj);
  const loose = m.symbols.find((s) => s.id === 'ledX');
  assert.equal(Model.moveBy(proj, ['ledX'], 50, 0), 0, 'not before it has a place');
  assert.equal(Model.pinAll(proj, m), 1);
  assert.equal(Model.moveBy(proj, ['ledX'], 50, 0), 1);
  const after = withPlace(proj).symbols.find((s) => s.id === 'ledX');
  assert.deepEqual([after.x, after.y, !!after.loose], [loose.x + 50, loose.y, false]);
});

test('a flipped symbol that is turned still flips left-right on screen', () => {
  const at = (flipX, r) => {
    const proj = build('blink');
    let m = layout(proj, { match: false });
    Model.pinAll(proj, m);
    const led = m.symbols.find((s) => s.kind === 'LED');
    const part = proj.parts.find((p) => p.id === led.id);
    for (let i = 0; i < r; i++) { Model.turn(proj, [led.id], m); m = withPlace(proj); }
    if (flipX) part.schFlipX = true;
    const s = withPlace(proj).symbols.find((q) => q.id === led.id);
    return { s, pins: Object.fromEntries(s.terms.map((t) => [t.name, [t.x - s.x, t.y - s.y, t.dir]])) };
  };
  for (const r of [0, 1, 2, 3]) {
    const plain = at(false, r), flipped = at(true, r);
    for (const name of Object.keys(plain.pins)) {
      const [x, y, dir] = plain.pins[name], [fx, fy, fdir] = flipped.pins[name];
      assert.deepEqual([fx, fy], [plain.s.w - x, y], 'turn ' + r + ' pin ' + name + ': mirrored left-right, same height');
      assert.equal(fdir, dir === 'l' ? 'r' : dir === 'r' ? 'l' : dir, 'turn ' + r + ' pin ' + name);
    }
  }
});

test('positions that cannot be believed are ignored, never thrown on', () => {
  const proj = build('blink');
  const tidy = shape(layout(proj, { match: false }));
  const bad = [null, 7, 'x', [], {}, { x: 1 }, { x: '10', y: 10 }, { x: NaN, y: 0 }, { x: Infinity, y: 0 }, { x: 1e9, y: 0 }, { x: 0, y: -1e7 }, { x: 10001, y: 0 }];
  for (const v of bad) {
    const p = clone(proj); p.parts.forEach((q) => { q.sch = v; });
    assert.equal(Model.hasPositions(p), false, JSON.stringify(v));
    assert.equal(shape(withPlace(p)), tidy, JSON.stringify(v));
  }
  assert.deepEqual(Model.posOf({ sch: { x: 14, y: -26, r: 5 } }), { x: 10, y: -30, r: 1 });
  assert.deepEqual(Model.posOf({ sch: { x: 0, y: 0, r: 1.5 } }), { x: 0, y: 0, r: 0 });
  assert.deepEqual(Model.posOf({ sch: { x: 0, y: 0, r: -1 } }), { x: 0, y: 0, r: 3 });
});

test('the layout cache key changes with a position and is the old key without one', () => {
  const proj = build('blink');
  const key0 = signature(proj);
  assert.equal(key0.includes('"sch"'), false);
  Model.pinAll(proj, layout(proj, { match: false }));
  const key1 = signature(proj);
  assert.notEqual(key1, key0);
  Model.moveBy(proj, [proj.parts.find((p) => p.type === 'led').id], 10, 0);
  assert.notEqual(signature(proj), key1);
  Model.clearPositions(proj);
  assert.equal(signature(proj), key0);
});

test('positions are saved with the project, come back on load, and an old project is saved unchanged', () => {
  const store = new Map();
  const ls = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, String(v)); }, removeItem: (k) => { store.delete(k); } };
  const { ProjectStore } = require('../js/projects.js');
  const ps = new ProjectStore(ls, null);
  const old = build('blink'); old.name = 'Old';
  const oldId = ps.save(old);
  const oldBack = ps.get(oldId);
  assert.deepEqual(oldBack.parts, old.parts, 'an old project has no new field after a save');
  assert.equal(JSON.stringify(oldBack).includes('"sch"'), false);

  const proj = build('blink'); proj.name = 'Placed';
  Model.pinAll(proj, layout(proj, { match: false }));
  Model.moveBy(proj, [proj.parts.find((p) => p.type === 'led').id], 50, 20);
  const id = ps.save(proj);
  const back = new ProjectStore(ls, null).get(id);
  assert.deepEqual(back.parts.map((p) => p.sch), proj.parts.map((p) => p.sch));
  assert.deepEqual(back.wires, proj.wires);
  assert.equal(shape(withPlace(back)), shape(withPlace(proj)));
  // Download and import: the positions travel in the file.
  const again = ps.importJson(ps.exportJson(id));
  assert.deepEqual(ps.get(again.id).parts.map((p) => p.sch), proj.parts.map((p) => p.sch));
});

test('the page loads the editing scripts with a version, and the schematic itself stays loaded on demand', () => {
  const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
  for (const f of ['model', 'place', 'ops', 'route', 'wire', 'loose', 'partops', 'add', 'access', 'view']) assert.match(html, new RegExp('<script src="js/schedit/' + f + '\\.js\\?v=\\d+"></script>'));
  assert.match(html, /<link rel="stylesheet" href="css\/schedit\.css\?v=\d+">/);
  assert.ok(html.indexOf('js/schedit/model.js') < html.indexOf('js/schedit/place.js'));
  assert.ok(html.indexOf('js/schedit/place.js') < html.indexOf('js/schedit/view.js'));
  assert.ok(html.indexOf('js/schedit/wire.js') < html.indexOf('js/schedit/view.js'), 'the wiring part registers before the view attaches it');
  assert.ok(html.indexOf('js/app.js') < html.indexOf('js/schedit/view.js'));
});
