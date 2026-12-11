// Schematic editing, phase 6: a wire that leads nowhere is found, so the schematic can show it in red.
const test = require('node:test');
const assert = require('node:assert');
for (const f of ['solver.js', 'parts.js', 'parts-art.js', 'sim.js', 'remote_logic.js', 'examples.js', 'basic.js', 'bom.js', 'parts/registry.js', 'parts/sensors.js', 'parts/displays.js', 'parts/examples-sensors-displays.js', 'parts/ics.js', 'parts/passives.js', 'parts/examples-ics.js', 'parts/actuators.js', 'parts/power.js', 'parts/semis.js', 'parts/examples-actuators.js', 'parts/pico.js', 'netlist.js', 'schematic.js', 'schedit/model.js', 'schedit/place.js', 'schedit/ops.js', 'schedit/partops.js']) require('../js/' + f);
const Ops = globalThis.SchEditOps, PartOps = globalThis.SchEditParts;
const E = globalThis.Examples;
const clone = (p) => JSON.parse(JSON.stringify(p));
const ids = (proj) => Ops.loose(proj).map((b) => b.wires.map((w) => w.id).sort());
const wire = (id, a, b) => ({ id, a: { ...a }, b: { ...b }, pts: [], color: 'green' });
function bench() {
  const proj = { name: 'Bench', mode: 'js', code: '', parts: [clone(E.EX.blink().parts.find((p) => p.type === 'esp32'))], wires: [] };
  const pin = (name) => Ops.pointOf(proj, { pid: 'esp', pin: name });
  return { proj, pin };
}

test('a wire between two pins is not loose; a wire from a pin to nowhere is, and it hangs from that pin', () => {
  const { proj, pin } = bench();
  proj.wires.push(wire('ok', pin('D4'), pin('D5')));
  assert.deepEqual(ids(proj), []);
  proj.wires.push(wire('stub', pin('D2'), { x: 5000, y: 5000 }));
  const found = Ops.loose(proj);
  assert.deepEqual(ids(proj), [['stub']]);
  assert.deepEqual(found[0].at, pin('D2'));
  assert.equal(found[0].adrift, false);
});

test('two loose wires on one pin are two branches; a fork past an empty place is one', () => {
  const { proj, pin } = bench();
  proj.wires.push(wire('s1', pin('D2'), { x: 5000, y: 5000 }), wire('s2', pin('D2'), { x: 5200, y: 5000 }));
  assert.deepEqual(ids(proj), [['s1'], ['s2']]);
  proj.wires.push(wire('f1', { x: 5000, y: 5000 }, { x: 5000, y: 5400 }), wire('f2', { x: 5000, y: 5000 }, { x: 5100, y: 5400 }));
  assert.deepEqual(ids(proj), [['f1', 'f2', 's1'], ['s2']]);
});

test('a branch off a junction that has no pin of its own hangs from a pin the junction is connected to', () => {
  const { proj, pin } = bench();
  const j = { x: 6000, y: 6000 };
  proj.wires.push(wire('in', pin('D4'), j), wire('out', j, pin('D5')), wire('spur', j, { x: 6400, y: 6000 }));
  const found = Ops.loose(proj);
  assert.deepEqual(ids(proj), [['spur']]);
  assert.equal(found[0].adrift, false);
  assert.ok([pin('D4'), pin('D5')].some((p) => p.x === found[0].at.x && p.y === found[0].at.y));
});

test('a loop of wires is not loose, damaged wires are passed over, and an empty project has none', () => {
  const { proj, pin } = bench();
  const a = { x: 7000, y: 7000 }, b = { x: 7100, y: 7000 };
  proj.wires.push(wire('l1', pin('D2'), a), wire('l2', a, b), wire('l3', b, pin('D2')), null, { id: 'bad' }, wire('dot', a, a));
  assert.deepEqual(ids(proj), []);
  assert.deepEqual(Ops.loose({ parts: [], wires: [] }), []);
  assert.deepEqual(Ops.loose({}), []);
});

test('a jumper into a breadboard row with a part leg in it is in use; into an empty row it is loose', () => {
  const proj = clone(E.EX.blink());
  assert.deepEqual(ids(proj), [], 'Blink as shipped has no loose wire');
  PartOps.removeParts(proj, ['R1']);
  const found = Ops.loose(proj);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].at, Ops.pointOf(proj, { pid: 'esp', pin: 'D2' }));
});

test('no shipped example has a wire that leads nowhere', () => {
  const hits = [];
  for (const key of Object.keys(E.EX)) {
    let proj;
    try { proj = clone(E.EX[key]()); } catch (err) { continue; }
    const n = Ops.loose(proj).length;
    if (n) hits.push(key + ':' + n);
  }
  assert.deepEqual(hits, []);
});

test('a thousand wires in one chain are sorted out quickly', () => {
  const { proj, pin } = bench();
  let at = pin('D2');
  for (let i = 0; i < 1000; i++) { const next = { x: 9000 + i * 10, y: 9000 }; proj.wires.push(wire('c' + i, at, next)); at = next; }
  const t = Date.now(), found = Ops.loose(proj);
  assert.equal(found.length, 1);
  assert.equal(found[0].wires.length, 1000);
  assert.ok(Date.now() - t < 500, 'took ' + (Date.now() - t) + ' ms');
});

test('a loose branch is removed by the wire itself or by its id, even when ids are numbers or repeated', () => {
  const { proj, pin } = bench();
  proj.wires.push(Object.assign(wire('x', pin('D2'), { x: 5000, y: 5000 }), { id: 5 }), Object.assign(wire('x', pin('D4'), { x: 5200, y: 5000 }), { id: 5 }));
  assert.equal(Ops.removeLoose(proj, 'nope'), 0);
  assert.equal(Ops.removeLoose(proj, proj.wires[1]), 1, 'the one that was meant, not the first with that id');
  assert.deepEqual(proj.wires.map((w) => w.a), [pin('D2')]);
  assert.equal(Ops.removeLoose(proj, '5'), 1);
  assert.deepEqual(proj.wires, []);
});

test('RC example: both scope probes are on the circuit (a wire end on the middle of another wire joins nothing)', () => {
  const proj = clone(E.EX.rc());
  const sim = new globalThis.SimCore.Sim(proj);
  sim.topology();
  const at = (pid, pin) => { const p = Ops.pointOf(proj, { pid, pin }); return sim.netAt(p.x, p.y); };
  assert.equal(at('CH1', 'P'), at('C1', '+'), 'CH1 reads the capacitor');
  assert.equal(at('CH2', 'P'), at('R1', '1'), 'CH2 reads GPIO4');
  assert.notEqual(at('CH1', 'P'), at('CH2', 'P'));
});
