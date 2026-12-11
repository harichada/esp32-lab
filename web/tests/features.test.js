// Feature switches in the browser: the meta tag is parsed strictly, defaults hold without it,
// and switched-off examples leave the list every menu is built from.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const F = require('../js/features.js');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('with no meta tag every feature is on except Assemble and the home page', () => {
  const s = F.parse('');
  for (const k of F.KEYS) assert.equal(s[k], k !== 'assemble' && k !== 'home' && k !== 'exbrowser' && k !== 'sponsor' && k !== 'schedit' && k !== 'projbrowser', k);
  assert.equal(s.supportcta, true);   // on unless SUPPORT_CTA or an admin turns it off
  assert.equal(F.on('help'), true);
  assert.equal(F.on('assemble'), false);
});

test('the meta tag is parsed strictly: unknown keys and odd values are ignored', () => {
  const s = F.parse('assemble=1, help=0,scope=yes,made_up=0,=1,bom,net=0');
  assert.equal(s.assemble, true);
  assert.equal(s.help, false);
  assert.equal(s.scope, true);
  assert.equal(s.bom, true);
  assert.equal(s.net, false);
  assert.equal('made_up' in s, false);
});

test('an example is hidden by its level switch or by the bench-circuit switch', () => {
  const all = F.parse('');
  assert.equal(F.exampleFeature('blink', 'Beginner', all), '');
  assert.equal(F.exampleFeature('blink', 'Beginner', F.parse('ex_beginner=0')), 'ex_beginner');
  assert.equal(F.exampleFeature('remote', 'Advanced', F.parse('ex_beginner=0')), '');
  assert.equal(F.exampleFeature('b_led', 'Beginner', F.parse('ex_bench=0')), 'ex_bench');
  assert.equal(F.exampleFeature('ic_555blink', 'Intermediate', F.parse('ex_bench=0')), 'ex_bench');
  assert.equal(F.exampleFeature('blank', 'Start', F.parse('ex_beginner=0,ex_intermediate=0,ex_advanced=0,ex_bench=0')), '');
  assert.equal(F.isBench('button'), false);
});

test('the page loads the switches before anything that asks about them, and the stylesheet covers each hidden control', () => {
  const index = read('index.html');
  const at = index.indexOf('js/features.js?v=');
  assert.ok(at > 0 && at < index.indexOf('js/netlog.js') && at > index.indexOf('js/storage.js'));
  assert.match(index, /css\/features\.css\?v=\d+/);
  assert.match(index, /Features\.on\('assemble'\)\?'<script src="js\/hud\/assemblepanel\.js/);
  const css = read('css/features.css');
  for (const k of ['help', 'scope', 'net', 'bom', 'amazon', 'view3d', 'schematic', 'uitoggle']) assert.ok(css.includes('html.nof-' + k + ' '), k);
  for (const sel of ['#bHelp', '#hudHelp', '#hudTabLogic', '#bView3d', '#bViewSch', '.bom-a', '.ui-switch']) assert.ok(css.includes(sel), sel);
});

test('the quiz and the top bar ask the switch before offering Assemble', () => {
  assert.match(read('js/hud/quiz.js'), /Features\.on\('assemble'\)/);
  assert.match(read('js/hud/shell.js'), /Features\.on\('assemble'\) \? 'Quiz & Assemble' : 'Quiz'/);
});
