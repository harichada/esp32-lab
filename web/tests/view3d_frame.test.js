// 3D framing and the header view chip. node --test tests/view3d_frame.test.js
const test = require('node:test');
const assert = require('node:assert');
const THREE = require('../vendor/three.min.js');
globalThis.THREE = THREE;
require('../js/view3d.js');
require('../js/viewchrome.js');
const { fitCameraToBox, contentPadding } = globalThis.View3DFit;
const { viewChipState, blocks3d } = globalThis.ViewChrome;

test('white-frame protection accepts warm light-theme margins but still detects a blank GPU frame', () => {
  const sample = rgb => {
    const gl = {
      drawingBufferWidth: 96, drawingBufferHeight: 64, PACK_ALIGNMENT: 1, RGBA: 2, UNSIGNED_BYTE: 3,
      getParameter: () => 4, pixelStorei() {},
      readPixels(_x, _y, width, _height, _format, _type, buffer) {
        for (let x = 0; x < width; x++) buffer.set([...rgb, 255], x * 4);
      },
    };
    return globalThis.View3D.prototype._whiteFraction(gl);
  };
  assert.equal(sample([241, 234, 220]), 0, 'ivory is a real light-theme background, not a GPU fault');
  assert.equal(sample([32, 39, 35]), 0);
  assert.equal(sample([255, 255, 255]), 1);
});

// Blink breadboard body in world units (part at the origin): x −6…636, z −14…208, a few mm thick.
function boardBox() {
  return new THREE.Box3(new THREE.Vector3(-6, -38, -14), new THREE.Vector3(636, 24, 208));
}
// What the old fitter actually aimed at: the parts cluster, padded, with the breadboard skipped.
function partsBox() {
  return new THREE.Box3(new THREE.Vector3(-55, -20, -15), new THREE.Vector3(395, 40, 225));
}
function cam(aspect) {
  const c = new THREE.PerspectiveCamera(40, aspect, 1.2, 5000);
  c.updateProjectionMatrix();
  return c;
}
function cornersOf(box) {
  const out = [];
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) out.push(new THREE.Vector3(x, y, z));
  return out;
}
function project(c, box) {
  c.updateMatrixWorld(true);
  return cornersOf(box).map((p) => p.clone().project(c));
}
const MARGIN = { xMin: -0.9, xMax: 0.9, yMin: -0.86, yMax: 0.9 };
function inside(ndc, m) {
  return ndc.every((n) => n.x >= m.xMin && n.x <= m.xMax && n.y >= m.yMin && n.y <= m.yMax && n.z >= -1 && n.z <= 1);
}

// The previous fit: sphere from the longer footprint, distance clamped, look-at pinned near the table.
function legacyPose(c, box) {
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const span = Math.max(size.x, size.z, 40);
  const target = new THREE.Vector3(center.x, Math.max(8, Math.min(14, size.y * 0.1 + 5)), center.z);
  const theta = 40 * Math.PI / 180, phi = 1.10;
  const vfov = (c.fov || 40) * Math.PI / 180;
  const hfov = 2 * Math.atan(Math.tan(vfov * 0.5) * Math.max(0.2, c.aspect || 1));
  const fov = Math.min(vfov, hfov);
  const fit = (span * 0.52) / Math.max(0.12, Math.tan(fov * 0.5));
  const r = Math.max(110, Math.min(1100, fit * 1.08 + 30));
  c.position.set(
    target.x + r * Math.sin(phi) * Math.sin(theta),
    target.y + r * Math.cos(phi),
    target.z + r * Math.sin(phi) * Math.cos(theta)
  );
  c.lookAt(target);
  c.updateMatrixWorld(true);
  return r;
}

test('parts-only fit leaves the breadboard outside a desktop view', () => {
  const c = cam(956 / 526);
  legacyPose(c, partsBox());
  const ndc = project(c, boardBox());
  const off = ndc.some((n) => n.x > 1 || n.y < -1 || n.y > 1 || n.x < -1);
  assert.ok(off, 'expected the full board to miss the viewport: ' + ndc.map((n) => n.x.toFixed(2) + ',' + n.y.toFixed(2)).join(' '));
});

test('full board fits a desktop stage and a phone-width stage', () => {
  for (const aspect of [956 / 526, 390 / 790]) {
    const c = cam(aspect);
    const board = boardBox();
    const pose = fitCameraToBox(c, board, { angleDeg: 40, margins: MARGIN });
    const ndc = project(c, board);
    assert.ok(inside(ndc, MARGIN), aspect.toFixed(3) + ' ' + ndc.map((n) => n.x.toFixed(2) + ',' + n.y.toFixed(2)).join(' '));
    assert.ok(c.position.y > board.max.y + 20, 'camera should sit above the board');
    assert.ok(pose.r > 200 && pose.r < 20000, pose.r);
  }
});

test('reframing after an aspect change keeps the board inside', () => {
  const c = cam(956 / 526);
  const board = boardBox();
  fitCameraToBox(c, board, { angleDeg: 40, margins: MARGIN });
  c.aspect = 390 / 790;
  c.updateProjectionMatrix();
  fitCameraToBox(c, board, { angleDeg: 40, margins: MARGIN });
  assert.ok(inside(project(c, board), MARGIN));
});

test('padding stays a sliver on a breadboard and modest on a small circuit', () => {
  const small = contentPadding(80), board = contentPadding(640);
  assert.ok(small >= 8 && small < 12, small);
  assert.ok(board > small && board <= 18, board);
});

test('series-sized content frames closer than the old stand-in board', () => {
  // Measured solid parts of Series vs parallel, versus the stand-in board the camera used to fit.
  const content = new THREE.Box3(new THREE.Vector3(87, -1, 105), new THREE.Vector3(342, 40, 442));
  const span = Math.max(342 - 87, 442 - 105);
  const padded = content.clone().expandByScalar(contentPadding(span));
  const stand = new THREE.Box3(new THREE.Vector3(40, -47, 90), new THREE.Vector3(352, 59, 490));
  const cA = cam(956 / 526), cB = cam(956 / 526);
  const a = fitCameraToBox(cA, padded, { angleDeg: 40, margins: MARGIN });
  const b = fitCameraToBox(cB, stand, { angleDeg: 40, margins: MARGIN });
  assert.ok(a.r < b.r * 0.9, a.r + ' vs ' + b.r);
  assert.ok(inside(project(cA, padded), MARGIN));
  const board = boardBox();
  const bp = board.clone().expandByScalar(contentPadding(642));
  const c = cam(956 / 526);
  fitCameraToBox(c, bp, { angleDeg: 40, margins: MARGIN });
  assert.ok(inside(project(c, board), MARGIN), 'blink board still inside after the content pad');
});

test('a short wide stage fills the limiting field of view and stays centered', () => {
  // 500×427 canvas, the phone-landscape stage that used to park the circuit in a top sliver.
  const content = new THREE.Box3(new THREE.Vector3(70, -2, 120), new THREE.Vector3(360, 44, 460));
  const margins = { xMin: -0.9, xMax: 0.9, yMin: -0.72, yMax: 0.7 };
  const c = cam(500 / 427);
  const pose = fitCameraToBox(c, content, { angleDeg: 40, margins: margins });
  const ndc = project(c, content);
  assert.ok(inside(ndc, margins), ndc.map((n) => n.x.toFixed(2) + ',' + n.y.toFixed(2)).join(' '));
  const xs = ndc.map((n) => n.x), ys = ndc.map((n) => n.y);
  const spanX = Math.max(...xs) - Math.min(...xs);
  const spanY = Math.max(...ys) - Math.min(...ys);
  const fill = Math.max(spanX / (margins.xMax - margins.xMin), spanY / (margins.yMax - margins.yMin));
  assert.ok(fill > 0.72, fill);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  assert.ok(Math.abs(cx - (margins.xMin + margins.xMax) / 2) < 0.16, cx);
  assert.ok(Math.abs(cy - (margins.yMin + margins.yMax) / 2) < 0.2, cy);
  assert.ok(pose.r < 1600, pose.r);
});

test('a tall stage centers the circuit in the visible window', () => {
  const content = new THREE.Box3(new THREE.Vector3(70, -2, 120), new THREE.Vector3(360, 44, 460));
  const margins = { xMin: -0.94, xMax: 0.94, yMin: -0.56, yMax: 0.69 };
  const c = cam(390 / 790);
  const pose = fitCameraToBox(c, content, { angleDeg: 40, margins: margins });
  const ndc = project(c, content);
  assert.ok(inside(ndc, margins), ndc.map((n) => n.x.toFixed(2) + ',' + n.y.toFixed(2)).join(' '));
  const xs = ndc.map((n) => n.x), ys = ndc.map((n) => n.y);
  const fill = Math.max((Math.max(...xs) - Math.min(...xs)) / (margins.xMax - margins.xMin), (Math.max(...ys) - Math.min(...ys)) / (margins.yMax - margins.yMin));
  assert.ok(fill > 0.72, fill);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  assert.ok(Math.abs(cx) < 0.08, cx);
  assert.ok(Math.abs(cy - (margins.yMin + margins.yMax) / 2) < 0.12, cy);
  assert.ok(pose.r < 2200, pose.r);
});

test('a small circuit still frames without the camera sitting inside it', () => {
  const box = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(80, 16, 50));
  const c = cam(1.4);
  const pose = fitCameraToBox(c, box, { margins: MARGIN });
  assert.ok(inside(project(c, box), MARGIN));
  assert.ok(pose.r < 2500, pose.r);
  assert.ok(c.position.distanceTo(box.getCenter(new THREE.Vector3())) > 30);
});

test('header chip names the active view and how to get back to 2D', () => {
  const d2 = viewChipState('2d');
  assert.match(d2.text, /2D/);
  assert.match(d2.aria, /Current view: 2D/);
  assert.doesNotMatch(d2.text, /Schematic|3D/);
  const sch = viewChipState('schematic');
  assert.match(sch.text, /Schematic/);
  assert.match(sch.text, /2D/);
  assert.notStrictEqual(sch.text, '2D');
  assert.match(sch.aria, /schematic/);
  assert.match(sch.aria, /2D editor/);
  const d3 = viewChipState('3d');
  assert.match(d3.text, /3D/);
  assert.match(d3.text, /2D/);
  assert.notStrictEqual(d3.text, '2D');
  assert.match(d3.aria, /Current view: 3D/);
  assert.match(d3.aria, /2D editor/);
  const compact = viewChipState('3d', { compact: true });
  assert.match(compact.text, /3D/);
  assert.ok(compact.text.length < d3.text.length);
});

test('bloom scripts stay off the default 3D path', () => {
  const { wants3dFx } = globalThis.View3DLoad;
  assert.strictEqual(wants3dFx(''), false);
  assert.strictEqual(wants3dFx('?ex=blink'), false);
  assert.strictEqual(wants3dFx('?fx3d=1'), true);
  assert.strictEqual(wants3dFx('?ex=blink&fx3d=1'), true);
  assert.strictEqual(wants3dFx('?fx3d=10'), false);
});

test('3D hides the 2D zoom readout stylesheet rule', () => {
  const fs = require('fs');
  const path = require('path');
  const theme = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');
  const mobile = fs.readFileSync(path.join(__dirname, '../css/mobile.css'), 'utf8');
  assert.match(theme, /body\.view3d #zoomPct\{display:none!important\}/);
  assert.match(mobile, /body\.m\.view3d #zoomPct\{display:none!important\}/);
  assert.match(mobile, /body\.m \.view-toggle \.seg\{[^}]*min-width:44px/);
  assert.match(mobile, /body\.m \.zoom-tools\{bottom:80px/);
});

test('material params do not pass an unknown depth key', () => {
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '../js/view3d.js'), 'utf8');
  assert.doesNotMatch(src, /Material\(\{[^}]*\bdepth\s*:/);
});

test('3D stays available at phone width on a desktop pointer', () => {
  assert.strictEqual(blocks3d({ coarse: false, fine: true, touchUA: false, width: 390 }), false);
  assert.strictEqual(blocks3d({ coarse: true, fine: true, touchUA: false, width: 400 }), false);
  assert.strictEqual(blocks3d({ coarse: true, fine: false, touchUA: false, width: 1440 }), true);
  assert.strictEqual(blocks3d({ coarse: false, fine: true, touchUA: true, width: 1440 }), true);
});
