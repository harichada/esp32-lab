// Schematic editing, phase 5: the corners clicked while drawing a wire are saved on the wire (wire.sch) and the
// schematic draws the wire through them. With nothing saved the layout is exactly the automatic one.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
for (const f of ['solver.js', 'parts.js', 'parts-art.js', 'sim.js', 'remote_logic.js', 'examples.js', 'basic.js', 'bom.js', 'parts/registry.js', 'parts/sensors.js', 'parts/displays.js', 'parts/examples-sensors-displays.js', 'parts/ics.js', 'parts/passives.js', 'parts/examples-ics.js', 'parts/actuators.js', 'parts/power.js', 'parts/semis.js', 'parts/examples-actuators.js', 'parts/pico.js', 'netlist.js', 'schematic.js', 'projects.js', 'schedit/model.js', 'schedit/place.js', 'schedit/ops.js', 'schedit/partops.js', 'schedit/route.js']) require('../js/' + f);
const { layout } = globalThis.Schematic;
const Ops = globalThis.SchEditOps, PartOps = globalThis.SchEditParts, Model = globalThis.SchEditModel, Place = globalThis.SchEditPlace, Route = globalThis.SchEditRoute;
const Netlist = globalThis.Netlist;
const E = globalThis.Examples;

const clone = (p) => JSON.parse(JSON.stringify(p));
/** The layout the page makes with the switch on. */
const draw = (proj) => { Netlist.syncFromWires(proj); return layout(proj, { match: false, place: Place.placer(proj) || undefined, routes: Route.router(proj) || undefined }); };
const sym = (m, id) => m.symbols.find((s) => s.id === id);
const term = (m, pid, pin) => sym(m, pid).terms.find((t) => t.name === pin);
const same = (a, b) => a.x === b.x && a.y === b.y;
/** A board with a resistor and an LED added from the schematic and every symbol pinned where Tidy drew it. */
function bench() {
  const proj = clone(E.EX.blank());
  const r = PartOps.addPart(proj, 'resistor'), led = PartOps.addPart(proj, 'led');
  Model.pinAll(proj, draw(proj));
  return { proj, r, led, esp: proj.parts.find((p) => p.type === 'esp32') };
}
const square = (pts) => pts.every((p, i) => i === 0 || p.x === pts[i - 1].x || p.y === pts[i - 1].y);

test('with no saved route there is no router and the layout is the automatic one', () => {
  const { proj, r, esp } = bench();
  Ops.connect(proj, { pid: esp.id, pin: 'D2' }, { pid: r.id, pin: '1' });
  assert.equal(Route.router(proj), null);
  assert.equal(Route.hasRoutes(proj), false);
  const drawn = draw(proj);
  const auto = layout(proj, { match: false, place: Place.placer(proj) });
  assert.deepEqual(drawn.polys, auto.polys);
});

test('a wire drawn with corners is drawn through them, end to end, with square corners', () => {
  const { proj, r, esp } = bench();
  const w = Ops.connect(proj, { pid: esp.id, pin: 'D2' }, { pid: r.id, pin: '1' });
  const auto = draw(proj);
  const a = term(auto, esp.id, 'D2'), b = term(auto, r.id, '1');
  const corners = [{ x: a.x + 40, y: a.y - 60 }, { x: b.x - 30, y: b.y + 50 }];
  Route.setCorners(w, corners);
  assert.deepEqual(w.sch, corners.map((p) => ({ x: Model.snap(p.x), y: Model.snap(p.y) })));
  const m = draw(proj);
  const mine = m.polys.filter((pl) => pl.net === term(m, r.id, '1').net);
  assert.equal(mine.length, 1);
  const pts = mine[0].pts;
  assert.ok(same(pts[0], term(m, esp.id, 'D2')) && same(pts[pts.length - 1], term(m, r.id, '1')), 'it starts and ends on the two pins');
  for (const c of w.sch) assert.ok(pts.some((p) => same(p, c)), 'through ' + JSON.stringify(c));
  assert.ok(square(pts));
  assert.equal(term(m, esp.id, 'D2').net, term(m, r.id, '1').net, 'and it is still one connection');
  // Other nets are routed as before.
  const others = (mm) => JSON.stringify(mm.polys.filter((pl) => pl.net !== term(mm, r.id, '1').net));
  assert.equal(others(m), others(auto));
});

test('the route follows a part that is moved, and Re-tidy forgets it', () => {
  const { proj, r, esp } = bench();
  const w = Ops.connect(proj, { pid: esp.id, pin: 'D2' }, { pid: r.id, pin: '1' });
  Route.setCorners(w, [{ x: 0, y: -200 }]);
  Model.moveBy(proj, [r.id], 60, 40);
  const m = draw(proj);
  const pl = m.polys.find((q) => q.net === term(m, r.id, '1').net);
  assert.ok(same(pl.pts[pl.pts.length - 1], term(m, r.id, '1')), 'the end went with the pin');
  assert.ok(pl.pts.some((p) => p.x === 0 && p.y === -200), 'the corner stayed');
  assert.ok(square(pl.pts));
  // Re-tidy: positions and routes go together (a route is a place on a sheet that no longer exists).
  Model.clearPositions(proj);
  assert.equal(Route.router(proj), null, 'no hand-set positions: routes are not used');
  assert.equal(Route.clearRoutes(proj), 1);
  assert.equal(w.sch, undefined);
});

test('a connection of three pins is drawn from saved routes only when they reach every pin', () => {
  const { proj, r, led, esp } = bench();
  const w1 = Ops.connect(proj, { pid: esp.id, pin: 'D2' }, { pid: r.id, pin: '1' });
  const w2 = Ops.connect(proj, { pid: r.id, pin: '1' }, { pid: led.id, pin: 'A' });
  Route.setCorners(w1, [{ x: 500, y: -100 }]);
  let m = draw(proj);
  const net = term(m, r.id, '1').net;
  assert.ok(!m.polys.some((pl) => pl.net === net && pl.laid), 'one of the two wires has no route: the net is routed automatically');
  Route.setCorners(w2, [{ x: 520, y: 300 }]);
  m = draw(proj);
  const mine = m.polys.filter((pl) => pl.net === term(m, r.id, '1').net);
  assert.equal(mine.length, 2);
  assert.ok(mine.every((pl) => pl.laid && square(pl.pts)));
  for (const pin of [[esp.id, 'D2'], [r.id, '1'], [led.id, 'A']]) assert.ok(mine.some((pl) => pl.pts.some((p) => same(p, term(m, pin[0], pin[1])))), pin.join('.') + ' is on the drawn line');
});

test('routes that cannot be believed are ignored, never thrown on', () => {
  const { proj, r, esp } = bench();
  const w = Ops.connect(proj, { pid: esp.id, pin: 'D2' }, { pid: r.id, pin: '1' });
  const auto = JSON.stringify(draw(proj).polys);
  for (const bad of ['x', {}, [], [null], [{ x: 1 }], [{ x: NaN, y: 0 }], [{ x: 1e9, y: 0 }], [{ x: '1', y: 2 }], new Array(Route.MOST + 1).fill({ x: 0, y: 0 })]) {
    w.sch = bad;
    assert.equal(Route.cornersOf(w), null, JSON.stringify(bad));
    assert.equal(JSON.stringify(draw(proj).polys), auto);
  }
  Route.setCorners(w, new Array(200).fill({ x: 12, y: 18 }));
  assert.equal(w.sch.length, Route.MOST);
  assert.deepEqual(w.sch[0], { x: 10, y: 20 }, 'corners sit on the grid');
  Route.setCorners(w, []);
  assert.equal(w.sch, undefined, 'no corners: no field');
});

test('a ground connection is still drawn as a ground symbol, whatever is saved on its wire', () => {
  const { proj, led, esp } = bench();
  const w = Ops.connect(proj, { pid: led.id, pin: 'C' }, { pid: esp.id, pin: 'GND.1' });
  const before = JSON.stringify(draw(proj).polys);
  Route.setCorners(w, [{ x: 100, y: 100 }]);
  const m = draw(proj);
  assert.equal(term(m, led.id, 'C').net, 0);
  assert.equal(JSON.stringify(m.polys), before);
});

test('routes are saved with the project, pass the import check, and an old project is saved unchanged', () => {
  const { ProjectStore, checkImport } = require('../js/projects.js');
  const { proj, r, esp } = bench();
  const w = Ops.connect(proj, { pid: esp.id, pin: 'D2' }, { pid: r.id, pin: '1' });
  Route.setCorners(w, [{ x: 300, y: -40 }, { x: 340, y: 90 }]);
  const text = JSON.stringify(proj);
  assert.equal(checkImport(JSON.parse(text)), '', 'the import check accepts it');
  const back = JSON.parse(text);
  assert.deepEqual(back.wires.find((q) => q.id === w.id).sch, w.sch);
  assert.deepEqual(draw(back).polys, draw(proj).polys);
  const mem = new Map();
  const store = new ProjectStore({ getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: (k) => { mem.delete(k); } }, null);
  const id = store.save(Object.assign(clone(proj), { name: 'Routes' }));
  assert.deepEqual(store.get(id).wires.find((q) => q.id === w.id).sch, w.sch);
  const old = clone(E.EX.blink());
  const oid = store.save(Object.assign(clone(old), { name: 'Old' }));
  assert.ok(store.get(oid).wires.every((q) => !('sch' in q)), 'nothing new appears on an old project');
});

test('the page loads the route script before the view that uses it', () => {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  assert.match(html, /<script src="js\/schedit\/route\.js\?v=\d+"><\/script>/);
  assert.ok(html.indexOf('js/schedit/route.js') < html.indexOf('js/schedit/view.js'));
});
