// Schematic editing, phase 3: parts added, removed and duplicated from the schematic are ordinary project
// parts. A new part touches nothing until it is wired, and a circuit built this way runs like any other.
const test = require('node:test');
const assert = require('node:assert');
for (const f of ['solver.js', 'parts.js', 'parts-art.js', 'sim.js', 'remote_logic.js', 'examples.js', 'basic.js', 'bom.js', 'parts/registry.js', 'parts/sensors.js', 'parts/displays.js', 'parts/examples-sensors-displays.js', 'parts/ics.js', 'parts/passives.js', 'parts/examples-ics.js', 'parts/actuators.js', 'parts/power.js', 'parts/semis.js', 'parts/examples-actuators.js', 'parts/pico.js', 'netlist.js', 'schematic.js', 'schedit/model.js', 'schedit/place.js', 'schedit/ops.js', 'schedit/partops.js']) require('../js/' + f);
const { JsSketch } = require('../js/jssketch.js');
const { layout } = globalThis.Schematic;
const { Sim } = globalThis.SimCore;
const Ops = globalThis.SchEditOps, PartOps = globalThis.SchEditParts, Model = globalThis.SchEditModel;
const Netlist = globalThis.Netlist;
const P = globalThis.Parts;
const E = globalThis.Examples;

const clone = (p) => JSON.parse(JSON.stringify(p));
const example = (key) => clone(E.EX[key]());
const settle = (proj) => { Netlist.syncFromWires(proj); return layout(proj, { match: false }); };
const sym = (m, id) => m.symbols.find((s) => s.id === id);
const term = (m, pid, pin) => sym(m, pid).terms.find((t) => t.name === pin);
/** Which pins are together, as a sorted list of sorted groups: the circuit, whatever the net numbers are. */
function partition(m, skip) {
  const nets = new Map();
  for (const s of m.symbols) if (!skip || !skip.has(s.id)) for (const t of s.terms) { if (!nets.has(t.net)) nets.set(t.net, []); nets.get(t.net).push(s.id + ':' + t.name); }
  return [...nets.values()].map((g) => g.sort().join(' ')).sort();
}
/** Every pin of the part is on a net of its own. */
function alone(m, id) {
  const all = new Map();
  for (const s of m.symbols) for (const t of s.terms) all.set(t.net, (all.get(t.net) || 0) + 1);
  return sym(m, id).terms.every((t) => t.net !== 0 && all.get(t.net) === 1);
}

test('a part added from the schematic touches nothing, and the rest of the circuit is as it was', () => {
  const proj = example('blink');
  const before = partition(settle(proj));
  const n = proj.parts.length, wires = JSON.stringify(proj.wires);
  const made = PartOps.addPart(proj, 'resistor');
  assert.equal(made.id, (P.T.resistor.prefix || 'RES') + '1', 'named by the breadboard editor\'s rule');
  assert.equal(PartOps.nextId(proj, 'resistor'), (P.T.resistor.prefix || 'RES') + '2');
  assert.equal(proj.parts.length, n + 1);
  assert.equal(JSON.stringify(proj.wires), wires);
  assert.deepEqual(made.props, P.T.resistor.props);
  const m = settle(proj);
  assert.ok(sym(m, made.id), 'it has a symbol');
  assert.ok(alone(m, made.id), 'neither leg is connected');
  assert.deepEqual(partition(m, new Set([made.id])), before);
});

test('twenty parts in a row all find a free place, on a full board and with no board at all', () => {
  for (const proj of [example('blink'), { name: 'Bare', mode: 'js', code: '', parts: [clone(example('blink').parts.find((p) => p.type === 'esp32'))], wires: [] }]) {
    const before = partition(settle(proj));
    const ids = [];
    for (let i = 0; i < 20; i++) ids.push(PartOps.addPart(proj, i % 2 ? 'led' : 'resistor').id);
    assert.equal(new Set(ids).size, 20);
    const m = settle(proj);
    for (const id of ids) assert.ok(alone(m, id), id + ' is on its own in ' + proj.name);
    assert.deepEqual(partition(m, new Set(ids)), before);
  }
});

test('a type with no symbol is not added from the schematic, and an unknown type is refused', () => {
  const proj = example('blink'), n = proj.parts.length;
  assert.equal(PartOps.placeable('breadboard'), false);
  assert.equal(PartOps.placeable('label'), false);
  assert.equal(PartOps.placeable('led'), true);
  assert.equal(PartOps.addPart(proj, 'breadboard'), null);
  assert.equal(PartOps.addPart(proj, 'no-such-part'), null);
  assert.equal(proj.parts.length, n);
});

test('removing a part leaves its wires hanging from the pins they still reach, as the breadboard view does', () => {
  const proj = example('blink');
  const r = PartOps.addPart(proj, 'resistor'), led = PartOps.addPart(proj, 'led');
  // Seat them off the board so their wires end on bare pins.
  r.x = 900; r.y = 0; led.x = 900; led.y = 200;
  let m = settle(proj);
  Ops.connect(proj, { pid: r.id, pin: '2' }, { pid: led.id, pin: 'A' });
  Ops.connect(proj, { pid: 'esp', pin: 'D4' }, { pid: r.id, pin: '1' });
  const n = proj.wires.length;
  assert.equal(Ops.loose(proj).length, 0);
  assert.equal(PartOps.removeParts(proj, [r.id]), 1);
  assert.equal(proj.wires.length, n, 'both wires stay: one hangs from the LED, one from D4');
  assert.equal(Ops.loose(proj).length, 2);
  assert.equal(PartOps.removeParts(proj, [r.id, 'ghost']), 0);
  // The Blink resistor sits in breadboard rows. The jumper from D2 reached only its first leg: it is now loose.
  const held = proj.wires.length;
  assert.equal(PartOps.removeParts(proj, ['R1']), 1);
  assert.equal(proj.wires.length, held);
  assert.equal(Ops.loose(proj).length, 3);
  m = settle(proj);
  assert.equal(term(m, 'LED1', 'C').net, 0, 'the LED is still grounded');
  assert.equal(sym(m, 'R1'), undefined);
  assert.notEqual(term(m, 'esp', 'D2').net, term(m, 'LED1', 'A').net, 'the LED is no longer driven');
  // A second part in the same rows keeps the jumper in use: nothing is loose.
  const two = example('blink'), twin = clone(two.parts.find((p) => p.id === 'R1'));
  twin.id = 'R7'; two.parts.push(twin);                           // same holes as R1
  const n2 = two.wires.length;
  assert.equal(PartOps.removeParts(two, ['R1']), 1);
  assert.equal(two.wires.length, n2);
  assert.equal(Ops.loose(two).length, 0, 'R7 still uses the jumper');
});

test('duplicating wired parts copies the wire between the copies and connects nothing to the originals', () => {
  const proj = { name: 'Pair', mode: 'js', code: '', parts: [clone(example('blink').parts.find((p) => p.type === 'esp32'))], wires: [] };
  const r = PartOps.addPart(proj, 'resistor'), led = PartOps.addPart(proj, 'led');
  r.props.r = 470;
  Ops.connect(proj, { pid: r.id, pin: '2' }, { pid: led.id, pin: 'A' });
  Ops.connect(proj, { pid: 'esp', pin: 'D2' }, { pid: r.id, pin: '1' });
  Model.pinAll(proj, settle(proj));
  const before = partition(settle(proj));
  const made = PartOps.duplicate(proj, [r.id, led.id]);
  assert.equal(made.length, 2);
  const [r2, led2] = made.map((id) => proj.parts.find((p) => p.id === id));
  assert.equal(r2.type, 'resistor'); assert.equal(r2.props.r, 470, 'properties are copied');
  assert.deepEqual([r2.sch.x - r.sch.x, r2.sch.y - r.sch.y], [20, 20], 'drawn beside its original');
  assert.equal(proj.wires.length, 3, 'one wire copied: the one between the two originals');
  const m = settle(proj);
  assert.equal(term(m, r2.id, '2').net, term(m, led2.id, 'A').net);
  assert.notEqual(term(m, r2.id, '2').net, term(m, r.id, '2').net);
  assert.notEqual(term(m, r2.id, '1').net, term(m, 'esp', 'D2').net, 'the wire to the board was not copied');
  assert.deepEqual(partition(m, new Set(made)), before);
  assert.deepEqual(PartOps.duplicate(proj, ['ghost']), []);
});

test('Blink built entirely from the schematic: add a resistor and an LED, wire them, and the LED blinks', async () => {
  const proj = example('blank');
  proj.mode = 'js';
  proj.code = 'function setup(){ pinMode(2, OUTPUT); }\nfunction loop(){ digitalWrite(2, HIGH); delay(500); digitalWrite(2, LOW); delay(500); }';
  const esp = proj.parts.find((p) => p.type === 'esp32');
  const r = PartOps.addPart(proj, 'resistor'), led = PartOps.addPart(proj, 'led');
  for (const [a, b] of [[{ pid: esp.id, pin: 'D2' }, { pid: r.id, pin: '1' }], [{ pid: r.id, pin: '2' }, { pid: led.id, pin: 'A' }], [{ pid: led.id, pin: 'C' }, { pid: esp.id, pin: 'GND.1' }]]) {
    const m = settle(proj);
    assert.deepEqual(Ops.canConnect(proj, m, a, b), { ok: true, why: '' }, JSON.stringify([a, b]));
    assert.ok(Ops.connect(proj, a, b));
  }
  settle(proj);
  const sim = new Sim(proj);
  const sk = new JsSketch(proj.code, { sim, espPart: esp, serial() {} });
  await sk.start();
  const edges = []; let last = null;
  for (let f = 0; f < 150; f++) {
    await sk.runUntil((f + 1) * 0.02, (dt) => sim.advance(dt));
    const on = sim.partState(led).i > 0.003 ? 1 : 0;
    if (on !== last) { edges.push([sk.now, on]); last = on; }
  }
  sk.stop();
  assert.ok(edges.length >= 5, 'the LED toggled ' + edges.length + ' times in 3 s');
  for (let i = 2; i < edges.length; i++) assert.ok(Math.abs(edges[i][0] - edges[i - 1][0] - 0.5) < 0.03, 'half a second apart');
  assert.ok(sim.partState(led).i < 0.02, 'through the resistor, not a short');
});

test('a saved project with schematic-made parts and wires comes back the same', () => {
  const proj = example('blank');
  const r = PartOps.addPart(proj, 'resistor');
  Ops.connect(proj, { pid: proj.parts.find((p) => p.type === 'esp32').id, pin: 'D2' }, { pid: r.id, pin: '1' });
  r.sch = { x: 120, y: 80 };
  const back = JSON.parse(JSON.stringify(proj));
  assert.deepEqual(partition(settle(back)), partition(settle(proj)));
  assert.deepEqual(Model.posOf(back.parts.find((p) => p.id === r.id)), { x: 120, y: 80, r: 0 });
});

test('names that every object has are not part types, and a full project takes no more parts', () => {
  for (const k of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) assert.equal(PartOps.placeable(k), false, k);
  assert.equal(PartOps.placeable(undefined), false);
  const proj = example('blink'), seed = proj.parts.find((p) => p.id === 'R1');
  while (proj.parts.length < PartOps.MOST.parts - 1) proj.parts.push(Object.assign(clone(seed), { id: 'X' + proj.parts.length, x: 5000 + proj.parts.length * 60, y: 3000 }));
  const made = PartOps.duplicate(proj, ['R1', 'LED1']);
  assert.equal(made.length, 1, 'only one more fits');
  assert.equal(proj.parts.length, PartOps.MOST.parts);
  assert.equal(PartOps.addPart(proj, 'led'), null);
  assert.deepEqual(PartOps.duplicate(proj, ['R1']), []);
  assert.equal(proj.parts.length, PartOps.MOST.parts);
});

test('the copy limit is the import limit', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../js/projects.js'), 'utf8');
  const m = /IMPORT_LIMITS = \{[^}]*\bparts: (\d+), wires: (\d+)/.exec(src);
  assert.ok(m, 'projects.js states its limits');
  assert.deepEqual([Number(m[1]), Number(m[2])], [PartOps.MOST.parts, PartOps.MOST.wires]);
});

test('a chain of jumpers left by a removed part is one loose branch; wires left touching no pin go; a second paste lands further on', () => {
  const proj = { name: 'Chain', mode: 'js', code: '', parts: [clone(example('blink').parts.find((p) => p.type === 'esp32'))], wires: [] };
  const r = PartOps.addPart(proj, 'resistor'), r2 = PartOps.addPart(proj, 'resistor');
  const at = Ops.pointOf(proj, { pid: r.id, pin: '1' }), d2 = Ops.pointOf(proj, { pid: 'esp', pin: 'D2' });
  // resistor leg - a - b - c - board pin D2
  proj.wires.push({ id: 'a', a: { ...at }, b: { x: 2000, y: 2000 }, pts: [], color: 'green' });
  proj.wires.push({ id: 'b', a: { x: 2000, y: 2000 }, b: { x: 2100, y: 2000 }, pts: [], color: 'green' });
  proj.wires.push({ id: 'c', a: { x: 2100, y: 2000 }, b: { ...d2 }, pts: [], color: 'green' });
  proj.wires.push({ id: 'keep', a: Ops.pointOf(proj, { pid: 'esp', pin: 'D4' }), b: Ops.pointOf(proj, { pid: 'esp', pin: 'D5' }), pts: [], color: 'green' });
  // the two resistors' other legs joined by one wire, and a jumper between two empty places that was there all along
  proj.wires.push({ id: 'pair', a: Ops.pointOf(proj, { pid: r.id, pin: '2' }), b: Ops.pointOf(proj, { pid: r2.id, pin: '2' }), pts: [], color: 'green' });
  proj.wires.push({ id: 'old', a: { x: 3000, y: 3000 }, b: { x: 3100, y: 3000 }, pts: [], color: 'green' });
  assert.deepEqual(Ops.loose(proj).map((b) => [b.wires.map((w) => w.id), b.adrift]), [[['old'], true]]);
  assert.equal(PartOps.removeParts(proj, [r.id]), 1);
  assert.deepEqual(proj.wires.map((w) => w.id), ['a', 'b', 'c', 'keep', 'pair', 'old']);
  const hang = Ops.loose(proj).filter((b) => !b.adrift);
  assert.deepEqual(hang.map((b) => b.wires.map((w) => w.id).sort()), [['a', 'b', 'c'], ['pair']]);
  assert.deepEqual(hang[0].at, d2, 'the chain hangs from D2');
  assert.deepEqual(hang[1].at, Ops.pointOf(proj, { pid: r2.id, pin: '2' }));
  // Removing the other resistor leaves "pair" touching no pin: it goes. "old" was like that before and stays.
  assert.equal(PartOps.removeParts(proj, [r2.id]), 1);
  assert.deepEqual(proj.wires.map((w) => w.id), ['a', 'b', 'c', 'keep', 'old']);
  // Removing a loose branch takes all of it, by any of its wires, and nothing else.
  assert.equal(Ops.removeLoose(proj, 'keep'), 0);
  assert.equal(Ops.removeLoose(proj, 'b'), 3);
  assert.deepEqual(proj.wires.map((w) => w.id), ['keep', 'old']);

  const two = example('blink');
  Model.pinAll(two, settle(two));
  const r1 = two.parts.find((p) => p.id === 'R1');
  const id1 = PartOps.duplicate(two, ['R1'], 1)[0], id2 = PartOps.duplicate(two, ['R1'], 2)[0];
  const first = two.parts.find((p) => p.id === id1), second = two.parts.find((p) => p.id === id2);
  assert.deepEqual([first.sch.x - r1.sch.x, second.sch.x - r1.sch.x], [20, 40]);
});
