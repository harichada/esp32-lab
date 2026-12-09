// The product is "Open Source Box". It is not an ESP32-only lab: the name and tagline are board-neutral,
// while "ESP32" still names the real board wherever it appears.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const WEB = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(WEB, rel), 'utf8');
const NAME = 'Open Source Box';
const TAGLINE = 'Open Source Box: build &amp; simulate microcontroller circuits in your browser';
const SITE = 'https://opensourcebox.com';
const OLD = /circuit(&nbsp;|\s)lab/i;

const meta = (page, attr, key) => {
  const m = page.match(new RegExp('<meta ' + attr + '="' + key + '" content="([^"]*)"'));
  return m ? m[1] : null;
};

test('the page title, description and share tags carry the new name and tagline', () => {
  const page = read('index.html');
  assert.ok(page.includes('<title>' + TAGLINE + '</title>'));
  assert.equal(meta(page, 'name', 'description'), TAGLINE + '.');
  assert.equal(meta(page, 'property', 'og:title'), NAME);
  assert.equal(meta(page, 'property', 'og:description'), TAGLINE + '.');
  assert.equal(meta(page, 'property', 'og:url'), SITE + '/');
  assert.equal(meta(page, 'property', 'og:site_name'), NAME);
  assert.equal(meta(page, 'property', 'og:type'), 'website');
  assert.equal(meta(page, 'name', 'twitter:card'), 'summary');
  assert.equal(meta(page, 'name', 'twitter:title'), NAME);
  assert.equal(meta(page, 'name', 'twitter:description'), TAGLINE + '.');
  assert.ok(page.includes('<link rel="canonical" href="' + SITE + '/">'));
});

test('the share tags load nothing from another site', () => {
  const page = read('index.html');
  assert.equal(meta(page, 'property', 'og:image'), null, 'no share image until a first-party one exists');
  const head = page.slice(0, page.indexOf('</head>'));
  const outside = (head.match(/(?:src|href)="https?:\/\/[^"]+"/g) || []).filter(u => !u.includes(SITE));
  assert.deepEqual(outside, []);
});

test('the tab title the editor sets at run time matches the page title', () => {
  const app = read('js/app.js');
  assert.ok(app.includes("const DOC_BASE = 'Open Source Box: build & simulate microcontroller circuits in your browser';"));
});

test('every look names the product Open Source Box', () => {
  const page = read('index.html');
  assert.ok(page.includes('<h1 class="sr-only">' + NAME + '</h1>'));
  assert.ok(page.includes('<span class="brand-t">Open&nbsp;Source&nbsp;Box</span>'));
  assert.ok(read('js/hud/shell.js').includes('<span>' + NAME + '</span>'));
  assert.ok(read('js/home.js').includes('aria-label="' + NAME + ' home"'));
  assert.ok(read('js/ui2.js').includes('<h1 class="sr-only">' + NAME + '</h1>'));
  assert.ok(read('js/ui3.js').includes('<h1>' + NAME + '</h1>'));
});

test('the legal line is board-neutral and names every board maker', () => {
  const page = read('index.html');
  const foot = page.slice(page.indexOf('<footer id="legalFoot">'));
  assert.ok(foot.startsWith('<footer id="legalFoot"><span>' + NAME + ' &middot; &copy; 2026 Hari Kishore Chada.'));
  assert.ok(foot.includes('Espressif Systems, Raspberry Pi Ltd, Arduino SA, or Wokwi'));
  assert.ok(foot.includes('ESP32, Raspberry Pi, Arduino and Wokwi are trademarks of their respective owners.'));
  assert.ok(!/Simulator for ESP32/.test(foot));
  assert.ok(read('js/mobile.js').includes('<small>' + NAME + ' · © 2026 Hari Kishore Chada.'));
});

test('no shipped page, script or server file still says Circuit Lab', () => {
  const skip = new Set(['tests', 'node_modules', 'fonts', '__pycache__', 'qemu-patch']);
  const keep = new Set(['js/rp2040/rom.js']); // the emulator ROM's own identity string, not shown to visitors
  const hits = [];
  const walk = dir => {
    for (const ent of fs.readdirSync(path.join(WEB, dir), { withFileTypes: true })) {
      const rel = dir ? dir + '/' + ent.name : ent.name;
      if (ent.isDirectory()) { if (!skip.has(ent.name)) walk(rel); continue; }
      if (!/\.(html|js|css|py|md|sh|ino|h|txt)$/.test(ent.name) || keep.has(rel)) continue;
      if (OLD.test(read(rel))) hits.push(rel);
    }
  };
  walk('');
  assert.deepEqual(hits, []);
});

test('ESP32 still names the real board', () => {
  assert.ok(read('js/hud/shell.js').includes('ESP32'));
  assert.ok(read('js/ui3.js').includes("'Simulator for ESP32. Not affiliated with Espressif, Arduino, or Wokwi.'"));
  assert.ok(read('js/ui3.js').includes('Simulator for Raspberry Pi Pico.'));
});

test('names that saved work and sign-in depend on are unchanged', () => {
  assert.ok(read('js/storage.js').includes('esp32lab-staging:'));
  assert.ok(/esp32lab\./.test(read('js/projects.js')));
  assert.ok(read('server/auth.py').includes("'cl_session'"));
});
