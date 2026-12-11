'use strict';
// web/examples/prebuild.json lists the compile bodies of the built-in ESP32 examples that the server builds in
// the background (SIM_FIRMWARE_CACHE). It must match what the page would POST, or the pre-built firmware misses.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('../../tools/gen_prebuild_manifest.js');

const FILE = path.join(__dirname, '..', 'examples', 'prebuild.json');

test('the shipped manifest is current: run node tools/gen_prebuild_manifest.js after editing an example', () => {
  assert.equal(fs.readFileSync(FILE, 'utf8'), build());
});

test('every row is a plain ESP32 compile body, and Blink is first', () => {
  const m = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  assert.equal(m.version, 1);
  assert.ok(m.examples.length >= 20);
  assert.equal(m.examples[0].key, 'blink');
  for (const e of m.examples) {
    assert.equal(typeof e.sketch, 'string');
    assert.ok(e.sketch.trim().length > 0, e.key);
    assert.equal(typeof e.files, 'object');
    assert.ok(Array.isArray(e.defines), e.key);
    assert.doesNotMatch(e.key, /^pico-/);
  }
  const bodies = m.examples.map((e) => JSON.stringify([e.sketch, e.files, e.defines]));
  assert.equal(new Set(bodies).size, bodies.length, 'no two rows build the same sources');
});

test('the page sends the example as sketch + files + defines, which is what the manifest holds', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.match(app, /compileBody = \{ sketch: app\.proj\.code, files: app\.proj\.files, defines: app\.proj\.defines/);
});

test('a cache hit keeps its "Using cached build" line in the build log', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const fn = app.slice(app.indexOf('function cachedCompileLog'), app.indexOf('let compileBusy'));
  const run = new Function(fn + '; return cachedCompileLog;')();
  assert.equal(run('Using cached build\n[0.0s] cached (originally built in 5.3 s)\n'), 'Using cached build\n[0.0s] cached (originally built in 5.3 s)\n');
  assert.equal(run('Compiling sketch...\n[0.0s] cached (originally built in 5.3 s)\n'), '[0.0s] cached (originally built in 5.3 s)\n');
  assert.equal(run('Linking...\n'), '');
});
