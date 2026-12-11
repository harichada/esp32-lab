// Schematic editing, phase 2: a connection made in the schematic is an ordinary project wire, so the breadboard
// view, the netlist and the simulator all see it; and a wire made in the breadboard view shows in the schematic.
const test = require('node:test');
const assert = require('node:assert');
for (const f of ['solver.js', 'parts.js', 'parts-art.js', 'sim.js', 'remote_logic.js', 'examples.js', 'basic.js', 'bom.js', 'parts/registry.js', 'parts/sensors.js', 'parts/displays.js', 'parts/examples-sensors-displays.js', 'parts/ics.js', 'parts/passives.js', 'parts/examples-ics.js', 'parts/actuators.js', 'parts/power.js', 'parts/semis.js', 'parts/examples-actuators.js', 'parts/pico.js', 'netlist.js', 'schematic.js', 'schedit/model.js', 'schedit/place.js', 'schedit/ops.js']) require('../js/' + f);
const { layout } = globalThis.Schematic;
const { Sim } = globalThis.SimCore;
const Ops = globalThis.SchEditOps;
const Netlist = globalThis.Netlist;
const P = globalThis.Parts;
const E = globalThis.Examples;

const clone = (p) => JSON.parse(JSON.stringify(p));
const example = (key) => clone(E.EX[key]());
/** What the app does after every edit. */
const settle = (proj) => { Netlist.syncFromWires(proj); return layout(proj, { match: false }); };
/** The simulator's own view of what is connected. */
function simNet(proj, pid, pinName) {
  const sim = new Sim(proj);
  sim.topology();
  return sim.pinNet.get(pid + ':' + pinName);
}
const term = (model, pid, pin) => model.symbols.find((s) => s.id === pid).terms.find((t) => t.name === pin);
/** A board, a resistor and an LED lying loose beside each other: nothing is connected. */
function loose() {
  const proj = { name: 'Loose', mode: 'js', code: '', parts: [], wires: [] };
  const esp = clone(example('blink').parts.find((p) => p.type === 'esp32'));
  esp.x = 0; esp.y = 0;
  proj.parts.push(esp);
  proj.parts.push({ id: 'R1', type: 'resistor', x: 600, y: 40, rot: 0, props: { r: '220' } });
  proj.parts.push({ id: 'LED1', type: 'led', x: 600, y: 200, rot: 0, props: { color: 'red' } });
  for (const p of proj.parts) if (P.T[p.type].defaults) p.props = Object.assign({}, P.T[p.type].defaults, p.props);
  return proj;
}
const pinNames = (proj, id) => P.T[proj.parts.find((p) => p.id === id).type].pins(proj.parts.find((p) => p.id === id)).map((p) => p.name);

test('the loose test circuit starts with nothing connected', () => {
  const proj = loose();
  const m = settle(proj);
  const [r1, r2] = pinNames(proj, 'R1'), [la, lk] = pinNames(proj, 'LED1');
  assert.notEqual(term(m, 'R1', r1).net, term(m, 'R1', r2).net);
  assert.notEqual(term(m, 'LED1', la).net, term(m, 'R1', r2).net);
  assert.equal(proj.wires.length, 0);
});

test('a wire made in the schematic is a project wire on the two pins, and the simulator sees one node', () => {
  const proj = loose();
  let m = settle(proj);
  const [r1] = pinNames(proj, 'R1');
  const a = { pid: 'esp', pin: 'D2' }, b = { pid: 'R1', pin: r1 };
  if (!proj.parts.some((p) => p.id === 'esp')) a.pid = proj.parts[0].id;
  assert.deepEqual(Ops.canConnect(proj, m, a, b), { ok: true, why: '' });
  const wire = Ops.connect(proj, a, b);
  assert.ok(wire && /^w\d+$/.test(wire.id));
  assert.equal(proj.wires.length, 1);
  assert.deepEqual(wire.a, Ops.pointOf(proj, a));
  assert.deepEqual(wire.b, Ops.pointOf(proj, b));
  for (const p of wire.pts) assert.ok(p.x === wire.a.x || p.y === wire.a.y, 'the corner is square');
  assert.equal(simNet(proj, a.pid, 'D2'), simNet(proj, 'R1', r1));
  assert.ok(simNet(proj, a.pid, 'D2') >= 0);
  m = settle(proj);
  assert.equal(term(m, a.pid, 'D2').net, term(m, 'R1', r1).net, 'the schematic draws them on one net');
  assert.deepEqual(Ops.canConnect(proj, m, a, b), { ok: false, why: 'Those pins are already connected.' });
});

test('a wire made in the breadboard view shows in the schematic as one net', () => {
  const proj = loose();
  const [, r2] = pinNames(proj, 'R1'), [la] = pinNames(proj, 'LED1');
  const pa = Ops.pointOf(proj, { pid: 'R1', pin: r2 }), pb = Ops.pointOf(proj, { pid: 'LED1', pin: la });
  proj.wires.push({ id: 'w1', a: pa, b: pb, pts: [], color: 'green' });   // what the breadboard editor writes
  const m = settle(proj);
  assert.equal(term(m, 'R1', r2).net, term(m, 'LED1', la).net);
  assert.ok(m.polys.some((pl) => pl.net === term(m, 'R1', r2).net), 'and draws a line for it');
});

test('pin-connection checks: the same pin, an existing connection, a pin that is not there', () => {
  const proj = loose();
  const m = settle(proj);
  const [r1, r2] = pinNames(proj, 'R1');
  const a = { pid: 'R1', pin: r1 };
  assert.equal(Ops.canConnect(proj, m, a, a).ok, false);
  assert.match(Ops.canConnect(proj, m, a, a).why, /starts from/);
  assert.equal(Ops.canConnect(proj, m, a, { pid: 'R1', pin: 'nope' }).ok, false);
  assert.equal(Ops.canConnect(proj, m, a, { pid: 'ghost', pin: r2 }).ok, false);
  assert.equal(Ops.canConnect(proj, m, a, null).ok, false);
  assert.equal(Ops.connect(proj, a, { pid: 'ghost', pin: r2 }), null);
  assert.equal(proj.wires.length, 0);
  // A resistor's two ends may be joined (a short across it is the user's business), a board's two ground pins are one already.
  assert.equal(Ops.canConnect(proj, m, a, { pid: 'R1', pin: r2 }).ok, true);
  const esp = proj.parts.find((p) => p.type === 'esp32').id;
  const gnds = m.symbols.find((s) => s.id === esp).terms.filter((t) => /^GND/.test(t.name));
  if (gnds.length > 1) assert.equal(Ops.canConnect(proj, m, { pid: esp, pin: gnds[0].name }, { pid: esp, pin: gnds[1].name }).ok, false);
});

test('Blink built from loose parts by schematic connections alone lights the LED from D2', () => {
  const proj = loose();
  const esp = proj.parts.find((p) => p.type === 'esp32').id;
  const [r1, r2] = pinNames(proj, 'R1'), [la, lk] = pinNames(proj, 'LED1');
  const gnd = layout(proj, { match: false }).symbols.find((s) => s.id === esp).terms.find((t) => /^GND/.test(t.name)).name;
  for (const [a, b] of [[{ pid: esp, pin: 'D2' }, { pid: 'R1', pin: r1 }], [{ pid: 'R1', pin: r2 }, { pid: 'LED1', pin: la }], [{ pid: 'LED1', pin: lk }, { pid: esp, pin: gnd }]]) {
    const m = settle(proj);
    assert.equal(Ops.canConnect(proj, m, a, b).ok, true, JSON.stringify([a, b]));
    assert.ok(Ops.connect(proj, a, b));
  }
  assert.equal(proj.wires.length, 3);
  const built = settle(proj);
  // Same nets as the Blink example that was built on a breadboard: D2 - R - LED - GND.
  assert.equal(term(built, esp, 'D2').net, term(built, 'R1', r1).net);
  assert.equal(term(built, 'R1', r2).net, term(built, 'LED1', la).net);
  assert.equal(term(built, 'LED1', lk).net, 0, 'the cathode is on ground');
  assert.equal(new Set([term(built, esp, 'D2').net, term(built, 'R1', r2).net, 0]).size, 3, 'three separate nets');
  // And the simulator agrees.
  assert.equal(simNet(proj, esp, 'D2'), simNet(proj, 'R1', r1));
  assert.equal(simNet(proj, 'R1', r2), simNet(proj, 'LED1', la));
  assert.equal(simNet(proj, 'LED1', lk), 0);
});

test('disconnecting a pin removes the wires on it and nothing else', () => {
  const proj = loose();
  const esp = proj.parts.find((p) => p.type === 'esp32').id;
  const [r1, r2] = pinNames(proj, 'R1'), [la] = pinNames(proj, 'LED1');
  Ops.connect(proj, { pid: esp, pin: 'D2' }, { pid: 'R1', pin: r1 });
  Ops.connect(proj, { pid: 'R1', pin: r2 }, { pid: 'LED1', pin: la });
  assert.equal(Ops.wiresAt(proj, { pid: 'R1', pin: r1 }).length, 1);
  assert.equal(Ops.disconnectPin(proj, { pid: 'R1', pin: r1 }), 1);
  assert.equal(proj.wires.length, 1);
  assert.equal(Ops.disconnectPin(proj, { pid: 'R1', pin: r1 }), 0, 'nothing left on it');
  const m = settle(proj);
  assert.notEqual(term(m, esp, 'D2').net, term(m, 'R1', r1).net);
  assert.equal(term(m, 'R1', r2).net, term(m, 'LED1', la).net, 'the other connection stands');
});

test('deleting a net removes its wires; a joint made by a breadboard row is left and reported', () => {
  const proj = loose();
  const [r1, r2] = pinNames(proj, 'R1'), [la] = pinNames(proj, 'LED1');
  const esp = proj.parts.find((p) => p.type === 'esp32').id;
  Ops.connect(proj, { pid: esp, pin: 'D2' }, { pid: 'R1', pin: r1 });
  Ops.connect(proj, { pid: 'R1', pin: r2 }, { pid: 'LED1', pin: la });
  let m = settle(proj);
  const net = term(m, 'R1', r2).net;
  assert.equal(Ops.netWires(proj, m, net).length, 1);
  assert.deepEqual(Ops.deleteNet(proj, m, net), { removed: 1, stillJoined: false });
  assert.equal(proj.wires.length, 1, 'the D2 wire is on another net');
  m = settle(proj);
  assert.notEqual(term(m, 'R1', r2).net, term(m, 'LED1', la).net);

  // The Blink example joins its parts through breadboard rows as well as wires.
  const blink = example('blink');
  const bm = settle(blink);
  const led = blink.parts.find((p) => p.type === 'led'), res = blink.parts.find((p) => p.type === 'resistor');
  const shared = bm.symbols.find((s) => s.id === led.id).terms.map((t) => t.net).find((n) => bm.symbols.find((s) => s.id === res.id).terms.some((t) => t.net === n));
  assert.notEqual(shared, undefined, 'the LED and the resistor share a net in Blink');
  const before = blink.wires.length;
  const out = Ops.deleteNet(blink, bm, shared);
  assert.equal(blink.wires.length, before - out.removed);
  const after = settle(blink);
  const joined = after.symbols.find((s) => s.id === led.id).terms.some((t) => after.symbols.find((s) => s.id === res.id).terms.some((q) => q.net === t.net));
  assert.equal(out.stillJoined, joined, 'the report matches what the schematic then draws');
});

test('a jumper between two empty breadboard rows belongs to the net it extends', () => {
  const blink = example('blink');
  const bb = blink.parts.find((p) => p.type === 'breadboard');
  const m0 = settle(blink);
  const led = blink.parts.find((p) => p.type === 'led');
  const t = m0.symbols.find((s) => s.id === led.id).terms.find((q) => q.net !== 0);
  const start = Ops.pointOf(blink, { pid: led.id, pin: t.name });
  // A hole on a strip nothing sits on.
  const taken = new Set();
  for (const p of blink.parts) if (p.type !== 'breadboard') for (const pin of P.T[p.type].pins(p)) { const w = P.pinWorld(p, pin); taken.add(Math.round(w.x) + ',' + Math.round(w.y)); }
  for (const w of blink.wires) { taken.add(Math.round(w.a.x) + ',' + Math.round(w.a.y)); taken.add(Math.round(w.b.x) + ',' + Math.round(w.b.y)); }
  const groups = P.T.breadboard.groups(bb), pins = new Map(P.T.breadboard.pins(bb).map((p) => [p.name, P.pinWorld(bb, p)]));
  const free = groups.filter((g) => g.every((n) => !taken.has(Math.round(pins.get(n).x) + ',' + Math.round(pins.get(n).y))));
  assert.ok(free.length >= 2);
  const h1 = pins.get(free[0][0]), h2 = pins.get(free[1][0]);
  const n0 = blink.wires.length;
  blink.wires.push({ id: 'j1', a: { x: start.x, y: start.y }, b: { x: h1.x, y: h1.y }, pts: [], color: 'green' });
  blink.wires.push({ id: 'j2', a: { x: pins.get(free[0][1]).x, y: pins.get(free[0][1]).y }, b: { x: h2.x, y: h2.y }, pts: [], color: 'green' });
  const m = settle(blink);
  const net = m.symbols.find((s) => s.id === led.id).terms.find((q) => q.name === t.name).net;
  const ids = Ops.netWires(blink, m, net).map((w) => w.id);
  assert.ok(ids.includes('j1') && ids.includes('j2'), 'both jumpers: ' + ids.join(','));
  assert.equal(blink.wires.length, n0 + 2);
});

test('on a breadboard, the wires that reach a pin are the ones in its row; taking them off separates it', () => {
  const blink = example('blink');
  let m = settle(blink);
  assert.equal(term(m, 'esp', 'D2').net, term(m, 'R1', '1').net);
  assert.equal(Ops.wiresAt(blink, { pid: 'R1', pin: '1' }).length, 1);
  assert.deepEqual(Ops.wiresAt(blink, { pid: 'R1', pin: '2' }), [], 'the resistor meets the LED in a row, with no wire');
  assert.equal(Ops.disconnectPin(blink, { pid: 'R1', pin: '1' }), 1);
  m = settle(blink);
  assert.notEqual(term(m, 'esp', 'D2').net, term(m, 'R1', '1').net);
  assert.equal(term(m, 'R1', '2').net, term(m, 'LED1', 'A').net);
  // Connect them again from the schematic: the wire lands on the two pins and the nets are as before.
  assert.equal(Ops.canConnect(blink, m, { pid: 'esp', pin: 'D2' }, { pid: 'R1', pin: '1' }).ok, true);
  Ops.connect(blink, { pid: 'esp', pin: 'D2' }, { pid: 'R1', pin: '1' });
  m = settle(blink);
  assert.equal(term(m, 'esp', 'D2').net, term(m, 'R1', '1').net);
  assert.equal(simNet(blink, 'esp', 'D2'), simNet(blink, 'R1', '1'));
});
