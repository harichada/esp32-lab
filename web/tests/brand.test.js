// Open Corner brand (SIM_BRAND=opencorner): flag off leaves no brand attribute, the stylesheet and icons are removed;
// flag on sets data-brand and OSBBrand.logo(); ?brand=0 turns it off for one visit. Every rule in css/brand.css is
// scoped to html[data-brand="opencorner"], so the file can never restyle today's look.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const BRAND = fs.readFileSync(path.join(root, 'js', 'brand.js'), 'utf8');
const CSS = fs.readFileSync(path.join(root, 'css', 'brand.css'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function fakePage(opts) {
  const attrs = {};
  const removed = [];
  const node = () => ({ parentNode: { removeChild: (n) => removed.push(n) } });
  const meta = opts.meta == null ? null : { getAttribute: () => opts.meta };
  const html = {
    getAttribute: (k) => (k in attrs ? attrs[k] : null), setAttribute: (k, v) => { attrs[k] = String(v); },
    classList: { contains: (c) => !!opts.landing && c === 'obx-landing', toggle() {}, add() {}, remove() {} },
  };
  const doc = {
    documentElement: html, readyState: 'complete',
    querySelector: (s) => (s === 'meta[name="brand"]' ? meta : null),
    querySelectorAll: (s) => (s === 'link[data-brand-css],link[data-brand-icon]' && opts.withLinks ? [node(), node()] : []),
    getElementById: () => null, addEventListener() {},
  };
  const win = { document: doc, location: { search: opts.search || '' }, URLSearchParams, addEventListener() {}, innerWidth: 1200, innerHeight: 800 };
  vm.runInNewContext(BRAND, { window: win, URLSearchParams });
  return { attrs, removed, win };
}

test('index.html itself carries no brand', () => {
  assert.equal(index.includes('data-brand'), false);
  assert.equal(index.includes('opencorner'), false);
  assert.equal(index.includes('brand.css'), false);
});

test('flag off: no meta means no data-brand, the old logo path, and the stylesheet and icons are removed', () => {
  const p = fakePage({ meta: null, withLinks: true });
  assert.equal(p.attrs['data-brand'], undefined);
  assert.equal(p.removed.length, 2);
  assert.equal(p.win.OSBBrand.on, false);
  assert.equal(p.win.OSBBrand.logo(), '');
});

test('flag on: data-brand="opencorner", the mark and a plain-o wordmark', () => {
  const p = fakePage({ meta: 'opencorner', withLinks: true });
  assert.equal(p.attrs['data-brand'], 'opencorner');
  assert.equal(p.removed.length, 0);
  assert.equal(p.win.OSBBrand.on, true);
  const logo = p.win.OSBBrand.logo();
  assert.match(logo, /class="obx-mark"/);
  assert.match(logo, />open source box</);
});

test('?brand=0 and ?brand=off turn it off for one visit; unknown values do nothing', () => {
  for (const q of ['?brand=0', '?brand=off']) {
    const p = fakePage({ meta: 'opencorner', withLinks: true, search: q });
    assert.equal(p.attrs['data-brand'], undefined, q);
    assert.equal(p.removed.length, 2, q);
    assert.equal(p.win.OSBBrand.on, false, q);
  }
  assert.equal(fakePage({ meta: 'opencorner', search: '?brand=1' }).attrs['data-brand'], 'opencorner');
  assert.equal(fakePage({ meta: 'maker', withLinks: true }).attrs['data-brand'], undefined);
});

test('the landing page needs no meta: the server already wrote the header', () => {
  const p = fakePage({ meta: null, landing: true });
  assert.equal(p.attrs['data-brand'], 'opencorner');
  assert.equal(fakePage({ meta: null, landing: true, search: '?brand=0' }).attrs['data-brand'], undefined);
});

test('every rule in css/brand.css is scoped to html[data-brand="opencorner"] (or its own @font-face and @media)', () => {
  const noComments = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  const flat = noComments.replace(/@media[^{]+\{/g, '').replace(/@font-face\s*\{[^}]*\}/g, '');
  const rules = flat.split('}').map((s) => s.trim()).filter(Boolean);
  assert.ok(rules.length > 30);
  for (const rule of rules) {
    const sel = rule.slice(0, rule.indexOf('{'));
    for (const part of sel.split(/,(?![^\[(]*[\])])/)) {
      const s = part.trim();
      assert.ok(s.startsWith('html[data-brand="opencorner"]') || s.startsWith('html.obx-locked'), 'unscoped selector: ' + s);
    }
  }
});

test('the lab bar swaps in the brand logo only when the flag is on', () => {
  const shell = fs.readFileSync(path.join(root, 'js', 'hud', 'shell.js'), 'utf8');
  assert.match(shell, /OSBBrand && root\.OSBBrand\.on \? root\.OSBBrand\.logo\(\)/);
  assert.match(shell, /M13 2L4 14h7l-1 8 9-12h-7z/); // the old bolt is still the default
});
