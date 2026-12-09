// Menu items wear a small drawing beside their label: the Glass HUD's tabs and the home page's menu.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const NavIcons = require('../js/navicons.js');
const WEB = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(WEB, rel), 'utf8');

test('there is a drawing for every menu item, in the editor and on the home page', () => {
  for (const name of ['home', 'boards', 'workbench', 'learn', 'quiz', 'compare', 'examples', 'projects', 'more']) {
    const svg = NavIcons.svg(name);
    assert.match(svg, /^<svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"/, name);
    assert.match(svg, /stroke="currentColor"/, name + ' takes the text colour');
    assert.ok(svg.length > 150, name + ' has a drawing');
  }
  assert.equal(new Set(NavIcons.NAMES.map(n => NavIcons.svg(n))).size, NavIcons.NAMES.length, 'no two items share a drawing');
});

test('an unknown name gives nothing, and the class can be chosen', () => {
  assert.equal(NavIcons.svg('nope'), '');
  assert.equal(NavIcons.svg('toString'), '');
  assert.match(NavIcons.svg('home', 'hud-tab-ic'), /^<svg class="hud-tab-ic"/);
});

test('drawings are plain shapes: no scripts, links, images or text', () => {
  for (const name of NavIcons.NAMES) assert.ok(!/<(script|a|image|use|text|foreignObject)\b|href=|on[a-z]+=/i.test(NavIcons.svg(name)), name);
});

test('the page loads the drawings before the bars that use them', () => {
  const page = read('index.html');
  assert.match(page, /<script src="js\/navicons\.js\?v=\d+"><\/script>/);
  assert.ok(page.indexOf('js/navicons.js') < page.indexOf('js/home.js'));
  assert.ok(page.indexOf('js/navicons.js') < page.indexOf('js/hud/shell.js'));
});

test('the editor menu offers Home first when the home page is on, and every item has a drawing and a label', () => {
  const shell = read('js/hud/shell.js');
  assert.ok(shell.includes(`'<li class="hud-tab-home"><a href="#home" data-home-tab="1">' + tabIcon('home') + '<span class="hud-tab-t">Home</span></a></li>'`));
  assert.ok(shell.includes("root.Features && root.Features.on('home')"));
  assert.ok(shell.includes("homeTab() + TABS.map"));
  assert.ok(shell.includes("tabIcon(t[0]) + '<span class=\"hud-tab-t\">'"));
});

test("the Glass HUD's dark theme uses the home page's dark colours", () => {
  const home = read('css/home.css'), hud = read('css/hud/tokens.css');
  const tone = home.slice(home.indexOf('#home[data-tone="dark"]{'));
  const hex = (block, name) => { const m = block.match(new RegExp('--' + name + ':(#[0-9A-Fa-f]{6})')); assert.ok(m, '--' + name + ' is defined'); return m[1].toUpperCase(); };
  const h = name => hex(tone, 'h-' + name);
  const base = hud.slice(hud.indexOf('html[data-ui="6"]{'), hud.indexOf('html[data-ui="6"][data-theme="light"]{'));
  const bench = hud.slice(hud.indexOf('[data-theme="dark"]{'), hud.indexOf(':not([data-theme="dark"]){'));
  const v = hex;
  assert.equal(v(base, 'hud-canvas'), h('paper'));
  assert.equal(v(base, 'hud-panel-solid'), h('raised'));
  assert.equal(v(base, 'hud-text'), h('ink'));
  assert.equal(v(base, 'hud-muted'), h('muted'));
  assert.equal(v(base, 'hud-accent'), h('teal-ink'));
  assert.equal(v(bench, 'bench-paper'), h('paper'));
  assert.equal(v(bench, 'bench-raised'), h('raised'));
  assert.equal(v(bench, 'bench-low'), h('low'));
  assert.equal(v(bench, 'bench-ink'), h('ink'));
  assert.equal(v(bench, 'bench-secondary'), h('second'));
  assert.equal(v(bench, 'bench-muted'), h('muted'));
  assert.equal(v(bench, 'bench-rule'), h('rule'));
  assert.equal(v(bench, 'bench-teal'), h('teal'));
  assert.equal(v(bench, 'bench-teal-soft'), h('teal-soft'));
  assert.ok(!/#0B2038|#112B4D|#0E2440|#0F2A4A/i.test(hud), 'the old navy is gone');
});

test("the Glass HUD's light theme keeps its colours", () => {
  const hud = read('css/hud/tokens.css');
  const light = hud.slice(hud.indexOf('html[data-ui="6"][data-theme="light"]{'), hud.indexOf('/* The workbench page under the bar'));
  const flat = light.replace(/\s+/g, '');
  for (const pair of ['--hud-canvas:#E8EEF6;', '--hud-grid:#A9BCD6;', '--hud-panel-solid:#FBFCFE;', '--hud-text:#0B2545;', '--hud-muted:#40587A;', '--hud-accent:#0B4F9E;',
    '--hud-ink:#1F4E8C;', '--hud-emerald:#0A7350;', '--hud-amber:#855600;', '--hud-crimson:#B42318;', '--hud-on-accent:#FFFFFF;']) assert.ok(flat.includes(pair), pair);
  const bench = hud.slice(hud.indexOf(':not([data-theme="dark"]){'));
  assert.ok(bench.includes('--bench-paper:#EEF2F7;--bench-raised:#FBFCFE;--bench-low:#DDE5EF;--bench-hover:#E6ECF4;'));
  assert.ok(bench.includes('--canvas:#E6ECF4;--grid:#C3CFDF;--grid2:#B5C3D6;'));
});
