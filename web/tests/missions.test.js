// Every mission: Wire it for me builds a circuit that passes its own check,
// every lead sits in a real breadboard hole, and Run succeeds.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

require('../js/solver.js');
require('../js/parts.js');
require('../js/sim.js');
require('../js/jssketch.js');
require('../js/parts/pico.js');
const Pico = global.PicoBoards;
Pico._force = true;
Pico.install();
const Missions = require('../js/missions.js');

function wired(id) {
  const proj = { parts: [], wires: [], code: '', mode: 'js' };
  let guard = 0;
  let last = -1;
  while (guard++ < 12) {
    const step = Missions.applyNext(proj, id);
    if (step.done) return proj;
    assert.notEqual(step.step, last, id + ' did not advance');
    last = step.step;
  }
  assert.fail(id + ' did not finish');
}

test('the flag is off unless the query or the meta tag says on', () => {
  assert.equal(Missions.enabled(null, ''), false);
  assert.equal(Missions.enabled(null, '?ex=blink'), false);
  assert.equal(Missions.enabled(null, '?missions=0'), false);
  assert.equal(Missions.enabled(null, '?missions=1'), true);
  assert.equal(Missions.enabled({ querySelector: () => ({ getAttribute: () => '1' }) }, ''), true);
  assert.equal(Missions.enabled({ querySelector: () => ({ getAttribute: () => '0' }) }, '?missions=no'), false);
});

test('the page only loads the panel when the flag is on', () => {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  assert.match(html, /if \(!on\) return/);
  assert.match(html, /js\/missions\.js\?v=1/);
  assert.match(html, /css\/missions\.css\?v=1/);
  assert.equal(html.split('src="js/missions.js').length, 2);
});

test('eight missions, split across the two boards, and guests get the free ones', () => {
  const rows = Missions.list();
  assert.equal(rows.length, 8);
  assert.deepEqual(rows.filter((m) => m.board === 'esp32').map((m) => m.id), ['esp-blink', 'esp-button', 'esp-pot', 'esp-serial', 'esp-buzzer']);
  assert.deepEqual(rows.filter((m) => m.board === 'pico').map((m) => m.id), ['pico-blink', 'pico-button', 'pico-ldr']);
  assert.deepEqual(Missions.forBoard('esp32').map((m) => m.id), rows.filter((m) => m.board === 'esp32').map((m) => m.id));
  assert.equal(Missions.forBoard('pico').some((m) => m.board === 'esp32'), false);
  for (const row of rows) {
    const locked = Missions.guestLocked(row.id, Missions.GUEST_FREE, true);
    assert.equal(locked, !row.free, row.id);
    const proj = Missions.projectFrom(row.id, 0);
    assert.equal(proj.mode, 'js');
    assert.equal(proj.schLayout, undefined);
    assert.equal(proj.parts.length, 0);
  }
});

test('wire it for me passes each mission check, seats every pin, and Run succeeds', async () => {
  for (const row of Missions.list()) {
    const proj = wired(row.id);
    const view = Missions.assess(proj, row.id);
    assert.equal(view.done, true, row.id + ' ' + JSON.stringify(view.steps));
    const holes = Missions.holeProblems(proj);
    assert.deepEqual(holes, [], row.id + ' ' + holes.join('; '));
    const early = { parts: proj.parts.slice(0, 1), wires: [], code: proj.code, mode: 'js' };
    assert.equal(Missions.assess(early, row.id).done, false, row.id);
    const result = await Missions.prove(row.id, proj);
    assert.equal(result.ok, true, row.id + ' ' + result.detail);
  }
});
