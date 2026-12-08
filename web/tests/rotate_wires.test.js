// Rotate must keep wires on the pins they were attached to. The tester's circuit
// is GPIO2 -> 220Ω -> LED -> GND. One press of R used to leave the wire ends on
// the old pin coordinates, so the next run left the LED dark with no warning.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { WEB, Parts: P, Sim, Netlist, Examples } = require('./tools/load-parts');

function pinAt(part, name) {
  return P.pinWorld(part, P.T[part.type].pins(part).find((q) => q.name === name));
}
function copy(pt) { return { x: pt.x, y: pt.y }; }
function groups(proj) {
  return Netlist.extract(proj).nets.map((n) => n.pins.slice().sort().join(',')).sort();
}
function key(x, y) { return Math.round(x) + ',' + Math.round(y); }
function attached(proj, part) {
  const at = new Map();
  for (const pin of P.T[part.type].pins(part)) {
    const w = P.pinWorld(part, pin);
    const k = key(w.x, w.y);
    if (!at.has(k)) at.set(k, []);
    at.get(k).push(pin.name);
  }
  const hits = [];
  for (const w of proj.wires) {
    for (const end of ['a', 'b']) {
      const names = at.get(key(w[end].x, w[end].y));
      if (names) hits.push({ id: w.id, end, name: names[0] });
    }
  }
  return hits;
}
function ledCurrent(proj) {
  const sim = new Sim(proj);
  const esp = proj.parts.find((p) => p.type === 'esp32');
  const led = proj.parts.find((p) => p.type === 'led');
  const rt = sim.espRuntime(esp);
  rt.pinMode(2, 'OUTPUT'); rt.write(2, 1); sim.advance(0.01);
  return sim.partState(led).i;
}

function DomNode() {
  this.attrs = {}; this.dataset = {}; this.children = []; this.style = {}; this.className = '';
  this.classList = { toggle() {}, add() {}, remove() {}, contains() { return false; } };
}
DomNode.prototype.setAttribute = function (k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = String(v); };
DomNode.prototype.getAttribute = function (k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; };
DomNode.prototype.appendChild = function (c) { this.children.push(c); return c; };
Object.defineProperty(DomNode.prototype, 'innerHTML', { set() { this.children = []; }, get() { return ''; } });
DomNode.prototype.querySelector = function () { return null; };
DomNode.prototype.querySelectorAll = function () { return []; };
DomNode.prototype.addEventListener = function () {};
DomNode.prototype.getBoundingClientRect = function () { return { width: 800, height: 600, left: 0, top: 0 }; };
DomNode.prototype.remove = function () {};

function editorHarness(ui = '') {
  const g = globalThis;
  g.window = g;
  g.addEventListener = () => {};
  g.document = {
    body: { classList: { contains: () => false } },
    documentElement: { dataset: { ui } },
    createElementNS: () => new DomNode(),
    getElementById: () => null,
    addEventListener: () => {},
  };
  delete g.ResizeObserver;
  require('../js/editor.js');
  const layers = { '#lParts': new DomNode(), '#lWires': new DomNode(), '#lOver': new DomNode() };
  const svg = new DomNode();
  svg.querySelector = (sel) => layers[sel] || null;
  svg.parentElement = new DomNode();
  const box = { hidden: true, text: '' };
  const ed = new g.Editor(svg, {
    beforeEdit() {}, changed() {}, selected() {}, hover() {},
    state() { return null; }, running() { return false; }, press() {},
    warnings(list) {
      box.hidden = !list.length;
      box.text = list.map((x) => (x.id ? x.id + ' ' : '') + x.msg).join('\n');
    },
  });
  ed.ovHl = new DomNode(); ed.ovWire = new DomNode();
  return { ed, box };
}

function drag(ed, id, offset = { x: 0, y: 0 }) {
  ed.view = { x: 0, y: 0, s: 1 };
  const part = ed.part(id), start = { x: part.x + offset.x, y: part.y + offset.y };
  const target = { closest: (selector) => selector === '.part' ? { dataset: { id } } : null };
  const event = (dx, dy) => ({ target, button: 0, clientX: start.x + dx, clientY: start.y + dy, pointerType: 'mouse' });
  ed._down(event(0, 0));
  assert.equal(ed.mode.k, 'drag');
  return {
    move(dx, dy) { ed._move(event(dx, dy)); },
    end(dx, dy) { ed._up(event(dx, dy)); },
  };
}

// GPIO2 -> 220Ω -> LED anode, LED cathode -> GND. No shared junctions.
function blink(espY = 0) {
  const esp = { id: 'ESP1', type: 'esp32', x: 0, y: espY, rot: 0, props: { power: 'usb' } };
  const r = { id: 'R1', type: 'resistor', x: 120, y: 90, rot: 0, props: { r: 220 } };
  const led = { id: 'LED1', type: 'led', x: 220, y: 90, rot: 0, props: { color: 'red', vf: 1.9, imax: 0.03 } };
  const wires = [
    { id: 'w1', a: copy(pinAt(esp, 'D2')), b: copy(pinAt(r, '1')), color: 'yellow' },
    { id: 'w2', a: copy(pinAt(r, '2')), b: copy(pinAt(led, 'A')), color: 'green' },
    { id: 'w3', a: copy(pinAt(led, 'C')), b: copy(pinAt(esp, 'GND.1')), color: 'black' },
  ];
  return { parts: [esp, r, led], wires };
}

test('GPIO2 -> 220R -> LED -> GND: one rotate keeps the wires, the netlist and the LED current', () => {
  const { ed, box } = editorHarness();
  const proj = blink();
  ed.setProject(proj);
  const beforeNets = groups(proj);
  const beforeI = ledCurrent(proj);
  assert.ok(beforeI > 0.004, 'LED lights before rotate, i=' + beforeI);
  const led = () => ed.part('LED1');
  ed.select({ part: 'LED1' });
  const snap = JSON.parse(JSON.stringify({ rot: led().rot, wires: proj.wires }));
  ed.rotateSel();
  assert.equal(led().rot, 1);
  assert.equal(ed.warnings.length, 0);
  assert.equal(box.hidden, true);
  for (const hit of attached(proj, led())) {
    const w = proj.wires.find((q) => q.id === hit.id);
    assert.deepEqual(w[hit.end], copy(pinAt(led(), hit.name)), hit.id + ' ' + hit.end + ' follows ' + hit.name);
  }
  assert.deepEqual(groups(proj), beforeNets);
  const afterI = ledCurrent(proj);
  assert.ok(afterI > 0.004, 'LED still lights after one rotate, i=' + afterI);
  assert.ok(Math.abs(afterI - beforeI) / beforeI < 0.05, 'current stays with the same circuit, before=' + beforeI + ' after=' + afterI);
  ed.undo();
  assert.equal(led().rot, snap.rot);
  assert.deepEqual(proj.wires, snap.wires);
  assert.deepEqual(groups(proj), beforeNets);
});

test('rotating the same LED two and three times still leaves every wire end on the new pin', () => {
  const { ed } = editorHarness();
  const proj = blink();
  ed.setProject(proj);
  const beforeNets = groups(proj);
  ed.select({ part: 'LED1' });
  for (let n = 1; n <= 3; n++) {
    ed.rotateSel();
    assert.equal(ed.part('LED1').rot, n);
    assert.equal(ed.warnings.length, 0, 'rotate ' + n);
    for (const hit of attached(proj, ed.part('LED1'))) {
      const w = proj.wires.find((q) => q.id === hit.id);
      assert.deepEqual(w[hit.end], copy(pinAt(ed.part('LED1'), hit.name)));
    }
    assert.deepEqual(groups(proj), beforeNets);
  }
  ed.undo(); ed.undo(); ed.undo();
  assert.equal(ed.part('LED1').rot, 0);
  assert.deepEqual(groups(proj), beforeNets);
});

test('a wire that shares its point with another part stays put and a warning is shown', () => {
  const { ed, box } = editorHarness();
  const esp = { id: 'ESP1', type: 'esp32', x: 0, y: 0, rot: 0, props: { power: 'usb' } };
  const r = { id: 'R1', type: 'resistor', x: 120, y: 90, rot: 0, props: { r: 220 } };
  const led = { id: 'LED1', type: 'led', x: 220, y: 90, rot: 0, props: { color: 'red', vf: 1.9 } };
  const cathode = pinAt(led, 'C');
  const gnd = { id: 'GND1', type: 'ground', x: cathode.x, y: cathode.y, rot: 0, props: {} };
  const proj = { parts: [esp, r, led, gnd], wires: [
    { id: 'w1', a: copy(pinAt(esp, 'D2')), b: copy(pinAt(r, '1')), color: 'yellow' },
    { id: 'w2', a: copy(pinAt(r, '2')), b: copy(pinAt(led, 'A')), color: 'green' },
    { id: 'w3', a: copy(cathode), b: copy(pinAt(esp, 'GND.1')), color: 'black' },
  ] };
  ed.setProject(proj);
  const stuck = copy(proj.wires[2].a);
  ed.select({ part: 'LED1' });
  ed.rotateSel();
  assert.deepEqual(proj.wires[2].a, stuck, 'shared endpoint is not dragged off the other part');
  assert.deepEqual(proj.wires[1].b, copy(pinAt(ed.part('LED1'), 'A')), 'the free anode wire still follows');
  assert.ok(ed.warnings.length >= 1);
  assert.equal(box.hidden, false);
  assert.match(box.text, /w3/);
  assert.match(box.text, /cannot follow/);
  assert.match(box.text, /GND1/);
  const appjs = fs.readFileSync(path.join(WEB, 'js/app.js'), 'utf8');
  assert.match(appjs, /editor\.warnings/);
  assert.match(appjs, /#warnBox/);
});

test('dragging a rotated LED keeps its wires attached live, with the same circuit and reversible movement', () => {
  const { ed } = editorHarness();
  const proj = blink();
  proj.wires[1].pts = [{ x: 190, y: 90 }, { x: 190, y: 130 }];
  ed.setProject(proj);
  ed.select({ part: 'LED1' }); ed.rotateSel();
  const before = JSON.parse(JSON.stringify(proj)), nets = groups(proj), current = ledCurrent(proj);
  const gesture = drag(ed, 'LED1');
  for (const [dx, dy] of [[30, 20], [90, 100]]) {
    gesture.move(dx, dy);
    assert.deepEqual(proj.wires[1].b, copy(pinAt(ed.part('LED1'), 'A')));
    assert.deepEqual(proj.wires[2].a, copy(pinAt(ed.part('LED1'), 'C')));
    assert.deepEqual(proj.wires[1].a, before.wires[1].a, 'the stationary resistor end stays put');
    assert.deepEqual(proj.wires[1].pts, before.wires[1].pts, 'manual bends stay put when only one end moves');
  }
  gesture.end(90, 100);
  assert.deepEqual(groups(proj), nets);
  assert.ok(Math.abs(ledCurrent(proj) - current) / current < 0.05);
  const after = JSON.parse(JSON.stringify(proj));
  ed.undo();
  assert.deepEqual(proj, before);
  ed.redo();
  assert.deepEqual(proj, after);
});

test('moving a selection keeps internal wires and bends together without moving external ends twice', () => {
  const { ed } = editorHarness('2');
  const proj = blink(-200);
  proj.wires[1].pts = [{ x: 180, y: 90 }, { x: 180, y: 130 }];
  ed.setProject(proj);
  ed.multi = new Set(['R1', 'LED1']); ed.sel = { part: 'R1' };
  const before = JSON.parse(JSON.stringify(proj)), nets = groups(proj);
  ed.nudge(100, 0);
  const gesture = drag(ed, 'R1');
  gesture.move(20, 30); gesture.move(40, 60); gesture.end(40, 60);
  for (const id of ['R1', 'LED1']) {
    const old = before.parts.find(p => p.id === id);
    assert.equal(ed.part(id).x, old.x + 140);
    assert.equal(ed.part(id).y, old.y + 60);
  }
  assert.deepEqual(proj.wires[0].a, before.wires[0].a);
  assert.deepEqual(proj.wires[2].b, before.wires[2].b);
  assert.deepEqual(proj.wires[0].b, copy(pinAt(ed.part('R1'), '1')));
  assert.deepEqual(proj.wires[1].a, copy(pinAt(ed.part('R1'), '2')));
  assert.deepEqual(proj.wires[1].b, copy(pinAt(ed.part('LED1'), 'A')));
  assert.deepEqual(proj.wires[2].a, copy(pinAt(ed.part('LED1'), 'C')));
  assert.deepEqual(proj.wires[1].pts, before.wires[1].pts.map(p => ({ x: p.x + 140, y: p.y + 60 })));
  assert.deepEqual(groups(proj), nets);
  assert.equal(ed.warnings.length, 0);
});

test('a drag does not pick up an unrelated wire as the component passes its endpoint', () => {
  const { ed } = editorHarness();
  const proj = blink(), anode = pinAt(proj.parts[2], 'A');
  const unrelated = { id: 'loose', a: { x: anode.x + 30, y: anode.y + 20 }, b: { x: 900, y: 900 }, color: 'blue' };
  proj.wires.push(unrelated);
  ed.setProject(proj);
  const before = JSON.parse(JSON.stringify(unrelated));
  const gesture = drag(ed, 'LED1');
  gesture.move(30, 20); gesture.move(60, 40); gesture.end(60, 40);
  assert.deepEqual(unrelated, before);
  assert.deepEqual(proj.wires[1].b, copy(pinAt(ed.part('LED1'), 'A')));
});

test('turning follow off leaves the wiring in place; turning it on only moves ends still attached', () => {
  const { ed } = editorHarness();
  const proj = blink();
  proj.wires[1].pts = [{ x: 190, y: 120 }];
  ed.setProject(proj);
  const wires = structuredClone(proj.wires), nets = groups(proj);
  ed.followConnections = false;
  const gesture = drag(ed, 'LED1');
  gesture.move(50, 80);
  assert.deepEqual(proj.wires, wires);
  gesture.end(50, 80);
  assert.equal(attached(proj, ed.part('LED1')).length, 0);
  assert.notDeepEqual(groups(proj), nets);
  ed.select({ part: 'R1' }); ed.rotateSel(); ed.flipSel('x');
  assert.deepEqual(proj.wires, wires, 'rotation and physical flip also leave the wire geometry alone');
  ed.undo(); ed.undo();

  ed.followConnections = true;
  ed.select({ part: 'LED1' }); ed.nudge(0, 20);
  assert.deepEqual(proj.wires, wires, 'a detached end does not snap back to the LED');
  ed.select({ part: 'R1' }); ed.nudge(30, 0);
  assert.deepEqual(proj.wires[1].a, copy(pinAt(ed.part('R1'), '2')));
  assert.notDeepEqual(proj.wires[1].a, wires[1].a);
  assert.deepEqual(proj.wires[1].b, wires[1].b);
  assert.deepEqual(proj.wires[1].pts, wires[1].pts);
});

test('moving a component preserves shared stationary joints and reports the ambiguous connection', () => {
  const { ed, box } = editorHarness();
  const proj = blink(), cathode = copy(pinAt(proj.parts[2], 'C'));
  proj.parts.push({ id: 'GND1', type: 'ground', x: cathode.x, y: cathode.y, rot: 0, props: {} });
  ed.setProject(proj); ed.select({ part: 'LED1' });
  ed.nudge(40, 20);
  assert.deepEqual(proj.wires[2].a, cathode);
  assert.deepEqual(proj.wires[1].b, copy(pinAt(ed.part('LED1'), 'A')));
  assert.equal(box.hidden, false);
  assert.match(box.text, /cannot follow.*GND1/);
});

test('direct component wires follow a seated part while other breadboard-hole wiring stays put', () => {
  const { ed } = editorHarness();
  const proj = Examples.EX.blink(), led = proj.parts.find(p => p.type === 'led');
  const boardWires = JSON.parse(JSON.stringify(proj.wires));
  const direct = { id: 'direct', a: copy(pinAt(led, 'A')), b: { x: 800, y: 400 }, color: 'blue' };
  proj.wires.push(direct);
  ed.setProject(proj); ed.select({ part: led.id });
  ed.nudge(30, 20);
  assert.deepEqual(direct.a, copy(pinAt(led, 'A')));
  assert.deepEqual(proj.wires.slice(0, -1), boardWires);
  assert.equal(ed.warnings.length, 0);
});

test('moving the breadboard carries its attached wires and bends without moving unrelated circuit content', () => {
  const { ed } = editorHarness();
  const proj = Examples.EX.blink(), board = proj.parts.find(p => p.type === 'breadboard');
  proj.wires.push({ id: 'loose', a: { x: 900, y: 400 }, b: { x: 950, y: 500 }, pts: [{ x: 920, y: 450 }], color: 'blue' });
  ed.setProject(proj); ed.select({ part: board.id });
  const before = JSON.parse(JSON.stringify(proj));
  const shifted = (dx, dy) => before.wires.map(wire => wire.id === 'loose' ? wire : {
    ...wire,
    a: { x: wire.a.x + dx, y: wire.a.y + dy },
    b: { x: wire.b.x + dx, y: wire.b.y + dy },
    pts: wire.pts.map(point => ({ x: point.x + dx, y: point.y + dy })),
  });
  ed.nudge(-20, -20);
  assert.deepEqual(proj.wires, shifted(-20, -20), 'keyboard movement keeps the wiring attached');
  const gesture = drag(ed, board.id, { x: 500, y: 105 });
  gesture.move(-30, -20);
  assert.deepEqual(proj.wires, shifted(-50, -40), 'wires and internal bends follow during the drag');
  gesture.end(-30, -20);
  assert.deepEqual(proj.wires, shifted(-50, -40));
  assert.equal(ed.warnings.length, 0);
  assert.notEqual(ed.part(board.id).x, before.parts.find(p => p.id === board.id).x);
  assert.deepEqual(proj.parts.filter(p => p.id !== board.id), before.parts.filter(p => p.id !== board.id));
  const after = JSON.parse(JSON.stringify(proj));
  ed.undo(); ed.undo();
  assert.deepEqual(proj, before);
  ed.redo(); ed.redo();
  assert.deepEqual(proj, after);
});

test('with follow off, nudging and dragging a breadboard leave both wire ends and all bends fixed', () => {
  const { ed } = editorHarness();
  const proj = Examples.EX.blink(), board = proj.parts.find(p => p.type === 'breadboard');
  ed.setProject(proj); ed.select({ part: board.id });
  const before = structuredClone(proj);
  ed.followConnections = false;
  ed.nudge(-20, -20);
  const gesture = drag(ed, board.id, { x: 500, y: 105 });
  gesture.move(-30, -20);
  assert.deepEqual(proj.wires, before.wires);
  gesture.end(-30, -20);
  assert.equal(board.x, before.parts.find(p => p.id === board.id).x - 50);
  assert.deepEqual(proj.wires, before.wires);
  ed.undo(); ed.undo();
  assert.deepEqual(proj, before);
  assert.equal(ed.followConnections, false);
});
