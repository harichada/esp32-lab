// Pinch zoom: the world point under the finger midpoint stays put, the scale
// clamps, and a second finger undoes a wire or a part drag.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { WEB, Parts: P } = require('./tools/load-parts');
const Pinch = require(path.join(WEB, 'js/pinch.js'));

function viewAt(anchor, mid, dist, rect) {
  return Pinch.applyView(anchor, mid, dist, rect, { min: 0.15, max: 4 });
}
function world(view, client, rect) {
  return Pinch.worldAt(view, client, rect);
}

test('pinch keeps the world point under the midpoint while zooming', () => {
  const rect = { left: 10, top: 20, width: 390, height: 700 };
  const start = { x: -40, y: 80, s: 1 };
  const mid0 = { x: 180, y: 360 };
  const anchorWorld = world(start, mid0, rect);
  const anchor = { s: start.s, dist: 80, wx: anchorWorld.x, wy: anchorWorld.y };
  const zoomed = viewAt(anchor, mid0, 200, rect);
  assert.ok(Math.abs(zoomed.s - 2.5) < 1e-9);
  const back = world(zoomed, mid0, rect);
  assert.ok(Math.abs(back.x - anchorWorld.x) < 1e-6);
  assert.ok(Math.abs(back.y - anchorWorld.y) < 1e-6);
});

test('two-finger pan keeps that same world point under the moving midpoint', () => {
  const rect = { left: 0, top: 0, width: 400, height: 800 };
  const start = { x: 20, y: -15, s: 1.25 };
  const mid0 = { x: 140, y: 300 };
  const anchorWorld = world(start, mid0, rect);
  const anchor = { s: start.s, dist: 90, wx: anchorWorld.x, wy: anchorWorld.y };
  const mid1 = { x: mid0.x + 48, y: mid0.y - 30 };
  const panned = viewAt(anchor, mid1, 90, rect);
  assert.ok(Math.abs(panned.s - start.s) < 1e-9, 'distance unchanged so scale stays');
  const back = world(panned, mid1, rect);
  assert.ok(Math.abs(back.x - anchorWorld.x) < 1e-6);
  assert.ok(Math.abs(back.y - anchorWorld.y) < 1e-6);
  assert.ok(Math.abs(panned.x - start.x) > 1, 'the view itself scrolls with the fingers');
});

test('zoom and pan together stay anchored, and the scale clamps at both ends', () => {
  const rect = { left: 5, top: 8, width: 375, height: 600 };
  const start = { x: 0, y: 0, s: 1 };
  const mid0 = { x: 100, y: 220 };
  const anchorWorld = world(start, mid0, rect);
  const anchor = { s: 1, dist: 40, wx: anchorWorld.x, wy: anchorWorld.y };
  const mid1 = { x: 160, y: 250 };
  const both = viewAt(anchor, mid1, 100, rect);
  assert.ok(Math.abs(both.s - 2.5) < 1e-9);
  const back = world(both, mid1, rect);
  assert.ok(Math.abs(back.x - anchorWorld.x) < 1e-6);
  assert.ok(Math.abs(back.y - anchorWorld.y) < 1e-6);

  const hi = viewAt(anchor, mid0, 10000, rect);
  assert.equal(hi.s, 4);
  const hiBack = world(hi, mid0, rect);
  assert.ok(Math.abs(hiBack.x - anchorWorld.x) < 1e-6);
  assert.ok(Math.abs(hiBack.y - anchorWorld.y) < 1e-6);

  const lo = viewAt(anchor, mid1, 0.01, rect);
  assert.equal(lo.s, 0.15);
  const loBack = world(lo, mid1, rect);
  assert.ok(Math.abs(loBack.x - anchorWorld.x) < 1e-6);
  assert.ok(Math.abs(loBack.y - anchorWorld.y) < 1e-6);
});

test('the gesture does not move the view until the fingers actually move', () => {
  const rect = { left: 0, top: 40, width: 390, height: 800 };
  const start = { x: -70, y: -700, s: 0.5 };
  const mid = { x: 200, y: 400 };
  const anchorWorld = world(start, mid, rect);
  const anchor = { s: start.s, dist: 70, wx: anchorWorld.x, wy: anchorWorld.y };
  const same = viewAt(anchor, mid, 70, rect);
  assert.equal(same.s, start.s);
  assert.ok(Math.abs(same.x - start.x) < 1e-9);
  assert.ok(Math.abs(same.y - start.y) < 1e-9);
});

function rebuild(target, r, ndc, right, up, fov, aspect) {
  const halfH = r * Math.tan(fov / 2), halfW = halfH * aspect;
  return {
    x: target.x + right.x * ndc.x * halfW + up.x * ndc.y * halfH,
    y: target.y + right.y * ndc.x * halfW + up.y * ndc.y * halfH,
    z: target.z + right.z * ndc.x * halfW + up.z * ndc.y * halfH,
  };
}
function near(a, b) {
  assert.ok(Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6 && Math.abs(a.z - b.z) < 1e-6);
}

test('3D pinch anchors at the finger midpoint and clamps the camera radius', () => {
  const right = { x: 0.8018, y: 0.1002, z: -0.5893 };
  const up = { x: -0.1604, y: 0.9836, z: 0.0810 };
  const fov = 40 * Math.PI / 180, aspect = 390 / 700;
  const target = { x: 30, y: 8, z: -12 };
  const ndc0 = { x: 0.22, y: -0.18 };
  const base = { r0: 280, dist0: 100, ndc0, target, right, up, fov, aspect, minR: 60, maxR: 1400 };
  const held = Pinch.orbit(Object.assign({ dist: 100, ndc: ndc0 }, base));
  assert.ok(Math.abs(held.r - 280) < 1e-9);
  assert.ok(Math.abs(held.target.x - target.x) < 1e-6);
  assert.ok(Math.abs(held.target.y - target.y) < 1e-6);
  assert.ok(Math.abs(held.target.z - target.z) < 1e-6);

  const zoomed = Pinch.orbit(Object.assign({ dist: 250, ndc: ndc0 }, base));
  assert.ok(Math.abs(zoomed.r - 112) < 1e-9);
  near(rebuild(zoomed.target, zoomed.r, ndc0, right, up, fov, aspect), zoomed.world);

  const ndc1 = { x: -0.35, y: 0.4 };
  const panned = Pinch.orbit(Object.assign({ dist: 250, ndc: ndc1 }, base));
  near(rebuild(panned.target, panned.r, ndc1, right, up, fov, aspect), panned.world);
  assert.ok(Math.abs(panned.target.x - target.x) + Math.abs(panned.target.y - target.y) > 1);

  const tiny = Pinch.orbit(Object.assign({ dist: 10000, ndc: ndc0 }, base));
  assert.equal(tiny.r, 60);
  near(rebuild(tiny.target, tiny.r, ndc0, right, up, fov, aspect), tiny.world);
  const far = Pinch.orbit(Object.assign({ dist: 1, ndc: ndc1 }, base));
  assert.equal(far.r, 1400);
  near(rebuild(far.target, far.r, ndc1, right, up, fov, aspect), far.world);
});

// --- editor: second finger cancels a wire or a drag ---
function makeEl(tag) {
  const node = {
    tagName: String(tag).toUpperCase(), id: '', className: '', dataset: {}, style: {}, attrs: {}, childNodes: [], parentElement: null, textContent: '',
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); if (k === 'class') this.className = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    appendChild(c) { c.parentElement = this; this.childNodes.push(c); return c; },
    addEventListener() {}, setPointerCapture() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 }; },
    querySelector(sel) { return find(this, sel); },
    closest(sel) { let n = this; while (n) { if (matches(n, sel)) return n; n = n.parentElement; } return null; },
  };
  node.classList = { toggle() {}, add() {}, remove() {}, contains() { return false; } };
  Object.defineProperty(node, 'firstChild', { get() { return node.childNodes[0] || null; } });
  Object.defineProperty(node, 'lastChild', { get() { return node.childNodes[node.childNodes.length - 1] || null; } });
  Object.defineProperty(node, 'innerHTML', {
    get() { return node._html || ''; },
    set(v) { node._html = String(v); node.childNodes = []; if (node.id === 'lOver') { node.appendChild(makeEl('g')); node.appendChild(makeEl('g')); } },
  });
  return node;
}
function matches(node, sel) {
  if (!node || typeof node.tagName !== 'string') return false;
  if (sel.startsWith('#')) return node.id === sel.slice(1);
  if (sel.startsWith('.')) return (' ' + (node.className || '') + ' ').includes(' ' + sel.slice(1) + ' ');
  if (sel.startsWith('[data-')) {
    const name = sel.slice(6, -1).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    return !!(node.dataset && node.dataset[name] != null && node.dataset[name] !== '');
  }
  return String(node.tagName || '').toLowerCase() === String(sel).toLowerCase();
}
function find(node, sel) {
  if (matches(node, sel)) return node;
  for (const c of node.childNodes || []) { const hit = find(c, sel); if (hit) return hit; }
  return null;
}
const document = {
  createElementNS() { return makeEl('g'); }, createElement(tag) { return makeEl(tag); },
  querySelector() { return null; }, getElementById() { return null; },
};
document.body = makeEl('body');
document.body.classList.contains = () => false;
global.document = document;
global.addEventListener = global.addEventListener || (() => {});
require(path.join(WEB, 'js/editor.js'));
const Editor = global.Editor;

function editor() {
  const svg = makeEl('svg'); svg.id = 'stage';
  for (const id of ['lParts', 'lWires', 'lOver']) { const g = makeEl('g'); g.id = id; svg.appendChild(g); }
  const hint = makeEl('div');
  const wrap = makeEl('div'); wrap.appendChild(svg); wrap.appendChild(hint);
  const ed = new Editor(svg, { changed() {}, selected() {}, hover() {}, beforeEdit() {}, state() { return null; }, running() { return false; }, press() {} });
  ed.view = { x: 0, y: 0, s: 1 };
  ed.setProject({ parts: [{ id: 'R1', type: 'resistor', x: 100, y: 100, rot: 0, props: { r: 220 } }], wires: [] });
  return ed;
}
function partTree() {
  const part = makeEl('g'); part.className = 'part'; part.dataset.id = 'R1';
  const body = makeEl('path'); body.className = 'res-body'; part.appendChild(body);
  const pin1 = makeEl('circle'); pin1.className = 'pin'; pin1.dataset.pin = '1'; part.appendChild(pin1);
  const pin2 = makeEl('circle'); pin2.className = 'pin'; pin2.dataset.pin = '2'; part.appendChild(pin2);
  return { body, pin1, pin2 };
}
function ev(target, x, y) {
  return { button: 0, clientX: x, clientY: y, target, altKey: false, shiftKey: false, pointerType: 'touch', detail: 1 };
}

test('a one-finger body drag moves the part, and the second finger puts it back', () => {
  const ed = editor();
  const part = ed.proj.parts[0], pin = P.pinWorld(part, P.T[part.type].pins(part)[0]);
  ed.proj.wires.push({ id: 'w1', a: { x: pin.x, y: pin.y }, b: { x: 400, y: 300 }, pts: [], color: 'green' });
  const wires = JSON.parse(JSON.stringify(ed.proj.wires));
  const { body } = partTree();
  const before = Pinch.cloneSel(ed.sel);
  ed._down(ev(body, 120, 110));
  assert.equal(ed.mode && ed.mode.k, 'drag');
  assert.equal(ed.sel && ed.sel.part, 'R1');
  ed._move(ev(body, 200, 180));
  assert.notEqual(ed.proj.parts[0].x, 100);
  assert.notDeepEqual(ed.proj.wires, wires);
  assert.equal(ed.undoS.length, 1);
  const dragged = { x: ed.proj.parts[0].x, y: ed.proj.parts[0].y };
  Pinch.cancelEditorGesture(ed, before);
  assert.equal(ed.mode, null);
  assert.equal(ed.proj.parts[0].x, 100);
  assert.equal(ed.proj.parts[0].y, 100);
  assert.notDeepEqual(dragged, { x: 100, y: 100 });
  assert.equal(ed.undoS.length, 0);
  assert.equal(ed.sel, null);
  assert.deepEqual(ed.proj.wires, wires);
  assert.equal(ed.ovWire.innerHTML, '');
});

test('a second finger cancels a wire, even one that has been waiting, and leaves no rubber band', () => {
  const ed = editor();
  const { pin1 } = partTree();
  ed.select({ part: 'R1' });
  const before = Pinch.cloneSel(ed.sel);
  ed._down(ev(pin1, 100, 100));
  assert.equal(ed.mode && ed.mode.k, 'wire');
  ed._move(ev(pin1, 160, 140));
  assert.match(ed.ovWire.innerHTML, /w-preview/);
  ed.mode.t0 = 0;
  Pinch.cancelEditorGesture(ed, before);
  assert.equal(ed.mode, null);
  assert.equal(ed.ovWire.innerHTML, '');
  assert.equal(ed.proj.wires.length, 0);
  assert.equal(ed.proj.parts[0].x, 100);
  assert.deepEqual(ed.sel, { part: 'R1' });
});

function phoneChrome(w, h) {
  // Stage is the canvas. Chrome rects are in the same coordinate space.
  const stage = { left: 0, top: 0, right: w, bottom: h, width: w, height: h };
  const blockers = [
    { left: 0, top: 0, right: w, bottom: 24 },                         // ticker over the canvas
    { left: 12, top: 10, right: w - 12, bottom: 50 },                  // Make a copy row
    { left: w - 112, top: 36, right: w - 12, bottom: 80 },             // + Parts
    { left: w - 57, top: 88, right: w - 9, bottom: 240 },              // zoom stack column
    { left: 12, top: h - 224, right: w - 12, bottom: h - 176 },        // hint
    { left: 12, top: h - 164, right: 168, bottom: h - 112 },           // view toggle
    { left: w / 2 - 38, top: h - 90, right: w / 2 + 38, bottom: h - 14 }, // Circuit
    { left: w - 92, top: h - 90, right: w - 16, bottom: h - 14 },      // Run
  ];
  return { stage, blockers, clear: Pinch.clearRect(stage, blockers, 8) };
}
function screenOf(view, world, stage) {
  return { x: stage.left + (world.x - view.x) * view.s, y: stage.top + (world.y - view.y) * view.s };
}
function corners(bounds) {
  return [
    { x: bounds.x, y: bounds.y },
    { x: bounds.x + bounds.w, y: bounds.y },
    { x: bounds.x, y: bounds.y + bounds.h },
    { x: bounds.x + bounds.w, y: bounds.y + bounds.h },
  ];
}

test('clear rect drops the top chrome, the right zoom column, and the bottom bars', () => {
  for (const [w, h] of [[390, 790], [375, 613]]) {
    const { stage, blockers, clear } = phoneChrome(w, h);
    const stack = blockers[3], hint = blockers[4], parts = blockers[2];
    assert.ok(clear.top >= parts.bottom, 'top is below + Parts');
    assert.ok(clear.right <= stack.left, 'right is left of the zoom stack');
    assert.ok(clear.bottom <= hint.top, 'bottom is above the hint');
    assert.equal(clear.left, stage.left, 'Make a copy stays a top bar, not a left column');
    assert.ok(clear.top < stack.bottom - 40, 'the zoom stack is a column, not a top bar');
    assert.ok(clear.width > stage.width * 0.35 && clear.height > stage.height * 0.35);
  }
});

test('fit centers the whole circuit inside the clear rect with padding', () => {
  const pad = 14;
  const bounds = { x: 40, y: 80, w: 420, h: 380 };
  for (const [w, h] of [[390, 790], [375, 613]]) {
    const { stage, clear } = phoneChrome(w, h);
    const view = Pinch.fitView(bounds, stage, clear, pad, { min: 0.15, max: 3 });
    const mid = screenOf(view, { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 }, stage);
    assert.ok(Math.abs(mid.x - (clear.left + clear.right) / 2) < 1e-6);
    assert.ok(Math.abs(mid.y - (clear.top + clear.bottom) / 2) < 1e-6);
    for (const c of corners(bounds)) {
      const p = screenOf(view, c, stage);
      assert.ok(p.x >= clear.left + pad - 0.5 && p.x <= clear.right - pad + 0.5, 'corner x ' + p.x);
      assert.ok(p.y >= clear.top + pad - 0.5 && p.y <= clear.bottom - pad + 0.5, 'corner y ' + p.y);
    }
    // The old schematic fit pinned the sheet bannerPx under the stage top.
    const bannerPx = 58;
    const oldS = Math.min(2.4, Math.max(0.12, Math.min((w - 80) / bounds.w, (h - bannerPx - 118) / bounds.h)));
    const oldTop = stage.top + bannerPx;
    assert.ok(oldTop < clear.top, 'the old top pin sits under the top chrome');
    const fittedTop = screenOf(view, { x: bounds.x, y: bounds.y }, stage).y;
    assert.ok(fittedTop >= clear.top + pad - 0.5);
    assert.ok(oldS > 0);
  }
});

test('button zoom keeps the world point at the clear-rect center', () => {
  const { stage, clear } = phoneChrome(375, 613);
  const bounds = { x: 60, y: 100, w: 300, h: 280 };
  const view = Pinch.fitView(bounds, stage, clear, 14, { min: 0.12, max: 2.4 });
  const center = Pinch.clearCenter({ clear });
  const before = Pinch.worldAt(view, center, stage);
  const zoomed = Pinch.zoomAbout(view, 1.25, center, stage, { min: 0.12, max: 4 });
  const after = Pinch.worldAt(zoomed, center, stage);
  assert.ok(Math.abs(zoomed.s - view.s * 1.25) < 1e-9);
  assert.ok(Math.abs(after.x - before.x) < 1e-6);
  assert.ok(Math.abs(after.y - before.y) < 1e-6);
  const out = Pinch.zoomAbout(zoomed, 0.8, center, stage, { min: 0.12, max: 4 });
  const back = Pinch.worldAt(out, center, stage);
  assert.ok(Math.abs(back.x - before.x) < 1e-6);
  assert.ok(Math.abs(back.y - before.y) < 1e-6);
});

function overlaps(a, b) {
  return a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
}
function gapClear(a, b, gap) {
  return a.right <= b.left - gap + 0.75 || a.left >= b.right + gap - 0.75 || a.bottom <= b.top - gap + 0.75 || a.top >= b.bottom + gap - 0.75;
}

test('clear area uses the zoom stack only where it sits and keeps the larger scale', () => {
  // 375px phone chrome: header, ticker, Make a copy, + Parts, the zoom stack,
  // the hint, and the bottom controls. The stack is a short column on the right.
  const w = 375, h = 667;
  const stage = { left: 0, top: 0, right: w, bottom: h, width: w, height: h };
  const blockers = [
    { left: 0, top: 0, right: w, bottom: 54 },
    { left: 0, top: 54, right: w, bottom: 78 },
    { left: 12, top: 90, right: 137, bottom: 130 },
    { left: 263, top: 90, right: 363, bottom: 134 },
    { left: 313, top: 142, right: 367, bottom: 296 },
    { left: 12, top: 445, right: 363, bottom: 491 },
    { left: 12, top: 501, right: 279, bottom: 555 },
    { left: w / 2 - 38, top: 577, right: w / 2 + 38, bottom: 653 },
    { left: w - 92, top: 577, right: w - 16, bottom: 653 },
  ];
  const stack = blockers[4];
  const limits2 = { min: 0.15, max: 3 }, limitsS = { min: 0.12, max: 2.4 };
  const legacy = Pinch.clearRect(stage, blockers, 8);
  // The old inset reserves the stack's width for the whole height.
  assert.ok(legacy.right <= stack.left, 'legacy clear is a full-height column');
  assert.ok(legacy.bottom > stack.bottom + 40, 'that column continues below the stack');

  const sheet = { x: 0, y: 0, w: 700, h: 128 };
  const picked = Pinch.bestClear(stage, blockers, sheet, 8, 14, limitsS);
  const oldS = Pinch.fitView(sheet, stage, legacy, 14, limitsS).s;
  const newS = Pinch.fitView(sheet, stage, picked, 14, limitsS).s;
  assert.ok(newS > oldS + 0.05, 'wide schematic ' + oldS.toFixed(3) + ' -> ' + newS.toFixed(3));
  assert.ok(picked.right > stack.left + 8, 'the sheet uses the width under the stack');
  assert.ok(picked.top >= stack.bottom + 7, 'and stays below the stack');
  for (const b of blockers) {
    assert.equal(overlaps(picked, b), false, 'clear rect hits a control');
    assert.equal(gapClear(picked, b, 8), true, 'clear rect is within 8px of a control');
  }
  const fitted = Pinch.fitView(sheet, stage, picked, 14, limitsS);
  for (const c of corners(sheet)) {
    const p = screenOf(fitted, c, stage);
    assert.ok(p.x >= picked.left + 14 - 0.5 && p.x <= picked.right - 14 + 0.5);
    assert.ok(p.y >= picked.top + 14 - 0.5 && p.y <= picked.bottom - 14 + 0.5);
    for (const b of blockers) assert.equal(overlaps({ left: p.x, top: p.y, right: p.x, bottom: p.y }, b), false);
  }

  // A tall circuit that is already limited by the hint stays in the column.
  const tall = { x: 0, y: 0, w: 270, h: 360 };
  const tallPick = Pinch.bestClear(stage, blockers, tall, 8, 14, limits2);
  const tallOld = Pinch.fitView(tall, stage, legacy, 14, limits2).s;
  const tallNew = Pinch.fitView(tall, stage, tallPick, 14, limits2).s;
  assert.ok(tallNew + 1e-6 >= tallOld, 'tall circuit does not shrink');
  for (const b of blockers) assert.equal(overlaps(tallPick, b), false);

  const frame = { stage, blockers, clear: legacy };
  assert.equal(Pinch.resolveClear(frame, sheet, 14, limitsS, false), legacy);
  const forced = Pinch.resolveClear(frame, sheet, 14, limitsS, true);
  const view = Pinch.fitView(sheet, stage, forced, 14, limitsS);
  const center = { x: (forced.left + forced.right) / 2, y: (forced.top + forced.bottom) / 2 };
  const zoomed = Pinch.zoomAbout(view, 1.25, center, stage, { min: 0.12, max: 4 });
  const back = Pinch.worldAt(zoomed, center, stage);
  const at = Pinch.worldAt(view, center, stage);
  assert.ok(Math.abs(zoomed.s - view.s * 1.25) < 1e-9);
  assert.ok(Math.abs(back.x - at.x) < 1e-6 && Math.abs(back.y - at.y) < 1e-6);
});

test('a blocker that would collapse the window is ignored', () => {
  const stage = { left: 0, top: 0, right: 390, bottom: 800 };
  const column = { left: 50, top: 180, right: 390, bottom: 520 };
  const clear = Pinch.clearRect(stage, [column], 8);
  assert.equal(clear.left, stage.left);
  assert.equal(clear.top, stage.top);
  assert.equal(clear.right, stage.right);
  assert.equal(clear.bottom, stage.bottom);
  const onlyCopy = Pinch.clearRect(stage, [{ left: 12, top: 10, right: 160, bottom: 50 }], 8);
  assert.equal(onlyCopy.left, stage.left, 'a top-left chip does not become a side column');
  assert.ok(onlyCopy.top >= 50);
});

function node(id, parent, tag) {
  const n = {
    id: id || '', nodeType: 1, tagName: tag || 'DIV', parent: parent || null,
    closest(sel) {
      const want = sel.split(',').map((s) => s.trim());
      for (let p = this; p; p = p.parent) {
        if (want.some((s) => (s[0] === '#' ? p.id === s.slice(1) : p.tagName === s.toUpperCase()))) return p;
      }
      return null;
    },
  };
  return n;
}

test('selection chrome is part of a pinch, and the code dock is not', () => {
  const wrap = node('stageWrap');
  const stage = node('stage', wrap);
  const grid = node('', stage);
  const bar = node('mSel', wrap);
  const props = node('', bar, 'BUTTON');
  const sheet = node('side');
  const scrim = node('mScrim');
  const dock = node('dock');
  const code = node('', dock, 'TEXTAREA');
  assert.equal(Pinch.isPinchSurface(grid), true);
  assert.equal(Pinch.isPinchSurface(props), true);
  assert.equal(Pinch.isPinchSurface(sheet), true);
  assert.equal(Pinch.isPinchSurface(scrim), true);
  assert.equal(Pinch.isPinchSurface(code), false);
  assert.equal(Pinch.isPinchSurface(node('', node('palette'))), false);
});

test('pinch after selection tracks both toolbar fingers when pointer ids differ from touch ids', () => {
  const wrap = node('stageWrap');
  const bar = node('mSel', wrap);
  const props = node('', bar, 'BUTTON');
  const del = node('', bar, 'BUTTON');
  const book = Pinch.createPointerBook();
  const state = { pts: new Map() };
  // A selection tap whose pointerup never arrived. Its pointer id is not a touch id.
  state.pts.set(7, { x: 180, y: 220 });
  book.pending.push(7);
  Pinch.notePointerDown(book, 5);
  const first = Pinch.trackPinchPointer(state, {
    id: 5, x: 150, y: 620, track: Pinch.isPinchSurface(props), sel: { part: 'LED1' },
  });
  Pinch.syncPointers(book, state.pts, [{ identifier: 0 }], [{ identifier: 0 }]);
  assert.equal(state.pts.has(7), false, 'the selection tap is not a third finger');
  assert.equal(state.pts.has(5), true, 'the new finger stays even though its touch id is 0');
  assert.equal(state.pts.size, 1);
  assert.deepEqual(first.anchorSel, { part: 'LED1' });
  Pinch.notePointerDown(book, 6);
  const second = Pinch.trackPinchPointer(state, {
    id: 6, x: 230, y: 630, track: Pinch.isPinchSurface(del), sel: { part: 'LED1' },
  });
  assert.equal(second.start, true);
  Pinch.syncPointers(book, state.pts, [{ identifier: 0 }, { identifier: 1 }], [{ identifier: 1 }]);
  assert.equal(state.pts.size, 2);
  assert.equal(state.pts.has(5) && state.pts.has(6), true);
  assert.deepEqual(second.anchorSel, { part: 'LED1' });
  Pinch.syncPointers(book, state.pts, [], []);
  assert.equal(state.pts.size, 0, 'lifting every finger clears a pointer the browser already released');
});

test('a lost selection pointerup does not turn the next one-finger swipe into a pinch', () => {
  const book = Pinch.createPointerBook();
  const state = { pts: new Map(), anchorSel: null };
  const props = node('', node('mSel'), 'BUTTON');
  // The tap selects the part. pointerup then hits the toolbar, or the part node
  // that select() just replaced, and never reaches the pinch listener.
  assert.deepEqual(Pinch.notePointerDown(book, 4, { isPrimary: true }), []);
  Pinch.trackPinchPointer(state, { id: 4, x: 200, y: 420, track: true, sel: null, now: 1000 });
  Pinch.syncPointers(book, state.pts, [{ identifier: 0 }], [{ identifier: 0 }]);
  assert.equal(state.pts.size, 1);
  assert.equal(Pinch.isPinchSurface(props), true);

  // The swipe is a new primary contact. The ghost at the tap must not be finger two.
  const ghosts = Pinch.notePointerDown(book, 11, { isPrimary: true });
  for (const id of ghosts) state.pts.delete(id);
  const swipe = Pinch.trackPinchPointer(state, {
    id: 11, x: 36, y: 200, track: true, sel: { part: 'LED1' }, now: 1300,
  });
  Pinch.syncPointers(book, state.pts, [{ identifier: 1 }], [{ identifier: 1 }]);
  state.pts.get(11).y = 80;
  assert.deepEqual(ghosts, [4]);
  assert.equal(swipe.start, false);
  assert.equal(state.pts.size, 1, 'one finger is a pan, so the scale cannot change');
  assert.equal(state.pts.has(4), false);

  // A second real finger, including one that lands on the toolbar, still pinches.
  assert.deepEqual(Pinch.notePointerDown(book, 12, { isPrimary: false }), []);
  const second = Pinch.trackPinchPointer(state, {
    id: 12, x: 160, y: 250, track: Pinch.isPinchSurface(props), sel: { part: 'LED1' }, now: 1450,
  });
  Pinch.syncPointers(book, state.pts, [{ identifier: 1 }, { identifier: 2 }], [{ identifier: 2 }]);
  assert.equal(second.start, true);
  assert.equal(state.pts.size, 2);
  assert.deepEqual(second.anchorSel, { part: 'LED1' });
  const zoomed = Pinch.applyView({ s: 1, dist: 70, wx: 0, wy: 0 }, { x: 90, y: 160 }, 140, { left: 0, top: 0 }, { min: 0.15, max: 4 });
  assert.ok(zoomed.s > 1 && zoomed.s < 4);
});

test('a finger missing from the touch list, or quiet for a second, is gone', () => {
  const book = Pinch.createPointerBook();
  const pts = new Map([
    [4, { x: 200, y: 420, t: 0 }],
    [11, { x: 36, y: 200, t: 1100 }],
  ]);
  book.pending = [11];
  book.touchToPointer.set(0, 4);
  // touchmove/touchend carry only the live finger. The selection tap is not in e.touches.
  Pinch.syncPointers(book, pts, [{ identifier: 1 }], [{ identifier: 1 }]);
  assert.equal(pts.has(4), false);
  assert.equal(pts.has(11), true);
  assert.equal(pts.size, 1);
  assert.equal(book.touchToPointer.has(0), false);
  assert.equal(book.touchToPointer.get(1), 11);

  const held = new Map([[7, { x: 10, y: 10, t: 500 }], [8, { x: 80, y: 80, t: 1200 }]]);
  assert.deepEqual(Pinch.expireQuiet(book, held, 1200, 8, 1000), []);
  // Still in the touch list after five seconds with no moves: a real held finger.
  const still = new Map([[7, { x: 40, y: 180, t: 0 }], [8, { x: 140, y: 240, t: 5000 }]]);
  book.touchToPointer.set(9, 7);
  assert.deepEqual(Pinch.expireQuiet(book, still, 5000, 8, 1000), []);
  assert.equal(still.has(7), true);
  assert.equal(book.touchToPointer.get(9), 7);
  // Quiet and absent from the touch list: a ghost, so it goes.
  const quiet = new Map([[7, { x: 10, y: 10, t: 0 }], [8, { x: 80, y: 80, t: 1200 }]]);
  const bare = Pinch.createPointerBook();
  assert.deepEqual(Pinch.expireQuiet(bare, quiet, 1200, 8, 1000), [7]);
  assert.equal(quiet.has(7), false);

  // An up that does arrive drops the tap even when its target is the new toolbar.
  const up = Pinch.createPointerBook();
  up.touchToPointer.set(0, 4);
  up.pending = [4];
  Pinch.notePointerUp(up, 4);
  assert.equal(up.pending.length, 0);
  assert.equal(up.touchToPointer.size, 0);
});

test('a finger held still for five seconds still starts a pinch', () => {
  const book = Pinch.createPointerBook();
  const state = { pts: new Map(), anchorSel: null };
  Pinch.notePointerDown(book, 4, { isPrimary: true });
  Pinch.trackPinchPointer(state, { id: 4, x: 40, y: 180, track: true, sel: { part: 'LED1' }, now: 0 });
  Pinch.syncPointers(book, state.pts, [{ identifier: 0 }], [{ identifier: 0 }]);
  assert.deepEqual(Pinch.notePointerDown(book, 9, { isPrimary: false }), []);
  assert.deepEqual(Pinch.expireQuiet(book, state.pts, 5000, 9, 1000), []);
  const second = Pinch.trackPinchPointer(state, { id: 9, x: 150, y: 230, track: true, sel: { part: 'LED1' }, now: 5000 });
  Pinch.syncPointers(book, state.pts, [{ identifier: 0 }, { identifier: 1 }], [{ identifier: 1 }]);
  assert.equal(second.start, true);
  assert.equal(state.pts.has(4), true);
  assert.equal(state.pts.size, 2);
  const before = 1.081;
  const zoomed = Pinch.applyView({ s: before, dist: 80, wx: 10, wy: 20 }, { x: 100, y: 200 }, 160, { left: 0, top: 0 }, { min: 0.15, max: 4 });
  assert.ok(Math.abs(zoomed.s - before * 2) < 0.001);
});

test('a finger on the properties sheet plus a finger on the board starts a pinch', () => {
  const wrap = node('stageWrap');
  const stage = node('stage', wrap);
  const sheet = node('side');
  const book = Pinch.createPointerBook();
  const state = { pts: new Map() };
  Pinch.notePointerDown(book, 8);
  const onSheet = Pinch.trackPinchPointer(state, {
    id: 8, x: 200, y: 700, track: Pinch.isPinchSurface(sheet), sel: { part: 'R1' },
  });
  Pinch.syncPointers(book, state.pts, [{ identifier: 4 }], [{ identifier: 4 }]);
  assert.equal(onSheet.start, false);
  assert.equal(state.pts.size, 1);
  Pinch.notePointerDown(book, 9);
  const onBoard = Pinch.trackPinchPointer(state, {
    id: 9, x: 40, y: 200, track: Pinch.isPinchSurface(stage), sel: { part: 'R1' },
  });
  Pinch.syncPointers(book, state.pts, [{ identifier: 4 }, { identifier: 5 }], [{ identifier: 5 }]);
  assert.equal(onBoard.start, true);
  assert.equal(state.pts.size, 2);
  assert.equal(book.touchToPointer.get(4), 8);
  assert.equal(book.touchToPointer.get(5), 9);
});

test('schematic hint on touch does not mention the F key', () => {
  const touch = Pinch.schematicHint(true);
  const desk = Pinch.schematicHint(false);
  assert.equal(touch.includes('F '), false);
  assert.match(touch, /View only/);
  assert.match(touch, /2D/);
  assert.match(desk, /F mirrors the symbol/);
});

test('without a second finger, a body drag keeps the move and a pin still starts a wire', () => {
  const ed = editor();
  const { body, pin1 } = partTree();
  ed._down(ev(body, 120, 110));
  ed._move(ev(body, 200, 180));
  ed._up(ev(body, 200, 180));
  assert.equal(ed.mode, null);
  assert.notEqual(ed.proj.parts[0].x, 100);
  assert.equal(ed.sel && ed.sel.part, 'R1');
  const x = ed.proj.parts[0].x;
  ed._down(ev(pin1, x, ed.proj.parts[0].y));
  assert.equal(ed.mode && ed.mode.k, 'wire');
  assert.match(ed.ovWire.innerHTML, /w-preview/);
  assert.equal(ed.proj.wires.length, 0);
});
