'use strict';
// The docked telemetry bar: its pure helpers, and that it stays out of the way when it is off or has no page to live in.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { core } = require('../js/telemetry_bar.js');

class Ring {
  constructor() { this.t = []; this.v = []; }
  push(t, v) { this.t.push(t); this.v.push(v); }
  get n() { return this.t.length; }
  T(k) { return this.t[k]; }
  V(k) { return this.v[k]; }
  first(t) { let i = 0; while (i < this.t.length && this.t[i] < t) i++; return i; }
}

test('loading the file outside a page does nothing and exports the helpers', () => {
  assert.equal(typeof core.sweep, 'function');
  assert.equal(typeof core.pickAuto, 'function');
});

test('open and collapse follow Run and Stop until the user chooses', () => {
  assert.equal(core.isOpen(true, ''), true);
  assert.equal(core.isOpen(false, ''), false);
  assert.equal(core.isOpen(false, 'open'), true);
  assert.equal(core.isOpen(true, 'collapsed'), false);
  assert.equal(core.cleanPref('junk'), '');
  assert.equal(core.cleanPref(null), '');
});

test('the toggle remembers a choice and forgets it when it matches Run/Stop', () => {
  assert.equal(core.togglePref(false, ''), 'open');       // stopped, user opens it
  assert.equal(core.togglePref(true, ''), 'collapsed');   // running, user collapses it
  assert.equal(core.togglePref(false, 'open'), '');       // closing it again is what Stop does anyway
  assert.equal(core.togglePref(true, 'collapsed'), '');
  assert.equal(core.togglePref(true, 'open'), 'collapsed');
});

test('values read the way the tiles show them', () => {
  assert.equal(core.fmtV(3.3), '3.30');
  assert.equal(core.fmtV(0.0001), '0.00');
  assert.equal(core.fmtV(NaN), '—');
  assert.equal(core.fmtMa(5.55), '5.5');
  assert.equal(core.fmtMa(0.001), '0.0');
  assert.equal(core.fmtMa(120.4), '120');
  assert.equal(core.fmtMa(null), '');
  assert.equal(core.fmtHz(0.5), '0.5 Hz');
  assert.equal(core.fmtHz(440), '440 Hz');
  assert.equal(core.fmtHz(2500), '2.5 kHz');
  assert.equal(core.fmtHz(0), '');
  assert.equal(core.logic(3.3, true), 'HIGH');
  assert.equal(core.logic(0.2, true), 'LOW');
  assert.equal(core.logic(3.3, false), '');
});

test('graph axis: logic levels are fixed, analog starts at zero with a floor on the span', () => {
  assert.deepEqual(core.scale('gpio', 0, 1), { lo: 0, hi: 1 });
  const a = core.scale('pin', 1.2, 1.3);
  assert.equal(a.lo, 0);
  assert.ok(a.hi >= 1.3);
  assert.ok(core.scale('pin', -2, 5).lo <= -2);
});

test('sweep keeps every pulse of a fast square wave and counts its edges', () => {
  const r = new Ring();
  // 1 kHz square wave, sampled every 50 us, for 6 s of sim time
  for (let i = 0; i <= 120000; i++) r.push(i * 5e-5, Math.floor(i / 10) % 2);
  const s = core.sweep(r, 6, 6, 300, 60, 0, 1, 3);
  assert.ok(s.pts.length > 300, 'min and max per column');
  assert.equal(s.mn, 0);
  assert.equal(s.mx, 1);
  assert.ok(s.pts.every((p) => p[0] >= 0 && p[0] <= 300 && p[1] >= 0 && p[1] <= 60));
  const hz = s.rises / s.span;
  assert.ok(Math.abs(hz - 1000) < 20, 'about 1 kHz, got ' + hz);
});

test('sweep copes with an empty, tiny or non-finite ring', () => {
  assert.equal(core.sweep(null, 1, 6, 100, 40, 0, 1, 3).pts.length, 0);
  assert.equal(core.sweep(new Ring(), 1, 6, 100, 40, 0, 1, 3).pts.length, 0);
  const r = new Ring(); r.push(0.5, NaN); r.push(0.6, 2);
  const s = core.sweep(r, 1, 6, 100, 40, 0, 3, 3);
  assert.equal(s.mx, 2);
  assert.equal(core.sweep(r, 1, 6, 1, 1, 0, 3, 3).pts.length, 0);
});

test('auto-watch picks the sketch outputs first, then LEDs, never more than three', () => {
  const p = core.pickAuto({ gpios: [2, 4, 5], leds: ['LED1', 'LED2'] });
  assert.equal(p.length, 3);
  assert.deepEqual(p[0], { kind: 'gpio', gpio: 2, label: 'GPIO2' });
  assert.equal(p[1].gpio, 4);
  assert.deepEqual(p[2], { kind: 'pin', part: 'LED1', pin: 'A', label: 'LED1 LED' });
  assert.deepEqual(core.pickAuto({ gpios: [], leds: ['L'] }).map((x) => x.part), ['L']);
  assert.deepEqual(core.pickAuto({}), []);
  assert.notEqual(core.keyOf(p[0]), core.keyOf(p[1]));
});

test('the page file is untouched, and the script reads only the existing watch list', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /telemetry_bar|telemetry-bar|telBar/);
  assert.match(html, /id="telStrip"/);
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'telemetry_bar.js'), 'utf8');
  assert.doesNotMatch(src, /\.step\(|sim\.run|setProject\(/, 'never drives the simulator');
  assert.match(src, /requestAnimationFrame/);
});

test('the stylesheets: nothing paints over the board, and the skin rules are scoped', () => {
  const base = fs.readFileSync(path.join(__dirname, '..', 'css', 'telemetry_bar.css'), 'utf8');
  assert.match(base, /html\[data-telbar\] #telStrip\{display:none/);
  // desktop: in the flow of #center, never absolute
  const desk = base.match(/html\[data-telbar\] #telBar\{[^}]*\}/)[0];
  assert.match(desk, /position:relative/);
  assert.doesNotMatch(desk, /position:(absolute|fixed)/);
  const skin = fs.readFileSync(path.join(__dirname, '..', 'css', 'afterglow', 'telbar.css'), 'utf8');
  for (const line of skin.split('\n')) if (/\{/.test(line)) assert.match(line, /^html\[data-skin="afterglow"\]/);
});
