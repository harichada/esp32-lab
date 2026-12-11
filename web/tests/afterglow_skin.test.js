// Afterglow skin: flag off leaves no skin attribute or stylesheet; flag on sets data-skin="afterglow".
// Every rule in css/afterglow is scoped to html[data-skin="afterglow"], so the files can never restyle today's look.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const SKIN = fs.readFileSync(path.join(root, 'js', 'afterglow', 'skin.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function fakePage(opts) {
  const attrs = { 'data-theme': opts.theme || 'light' };
  const removed = [];
  const link = { parentNode: { removeChild: (n) => removed.push(n) } };
  const meta = opts.meta == null ? null : { getAttribute: () => opts.meta };
  const html = {
    getAttribute: (k) => (k in attrs ? attrs[k] : null), setAttribute: (k, v) => { attrs[k] = String(v); },
    classList: { add() {}, remove() {}, toggle() {} },
  };
  const doc = {
    documentElement: html, readyState: 'complete', currentScript: { src: 'https://x.test/js/afterglow/skin.js?v=1' },
    querySelector: (s) => (s === 'meta[name="skin"]' ? meta : null),
    querySelectorAll: (s) => (s === 'link[data-skin-css]' && opts.withLink ? [link] : []),
    getElementById: () => null, addEventListener() {}, body: {}, createElement: () => ({ getContext: () => null }),
  };
  const win = { document: doc, location: { search: opts.search || '' }, URLSearchParams, URL, matchMedia: () => ({ matches: false }), navigator: {}, performance: { now: () => 0 }, setTimeout, clearInterval, setInterval };
  vm.runInNewContext(SKIN, { window: win, globalThis: win, URLSearchParams, URL });
  return { attrs, removed, win };
}

test('index.html itself carries no skin', () => {
  assert.equal(index.includes('afterglow'), false);
  assert.equal(index.includes('data-skin'), false);
});

test('flag off: no meta means no data-skin and the stylesheet is removed', () => {
  const p = fakePage({ meta: null, withLink: true });
  assert.equal(p.attrs['data-skin'], undefined);
  assert.equal(p.attrs['data-theme'], 'light');
  assert.equal(p.removed.length, 1);
  assert.equal(p.win.AfterglowSkin, undefined);
});

test('flag on: data-skin="afterglow" and the dark room', () => {
  const p = fakePage({ meta: 'afterglow', withLink: true });
  assert.equal(p.attrs['data-skin'], 'afterglow');
  assert.equal(p.attrs['data-theme'], 'dark');
  assert.equal(p.removed.length, 0);
});

test('?skin=off turns it off for one visit; unknown skins do nothing', () => {
  const off = fakePage({ meta: 'afterglow', withLink: true, search: '?skin=off' });
  assert.equal(off.attrs['data-skin'], undefined);
  assert.equal(off.removed.length, 1);
  const other = fakePage({ meta: 'maker', withLink: true });
  assert.equal(other.attrs['data-skin'], undefined);
});

/** Split a selector list on top-level commas only. @param {string} sel */
function splitTop(sel) {
  const out = []; let depth = 0, cur = '';
  for (const ch of sel) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

test('every Afterglow CSS rule is scoped to html[data-skin="afterglow"]', () => {
  const dir = path.join(root, 'css', 'afterglow');
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.css'))) {
    let css = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    css = css.replace(/@import[^;]+;/g, '').replace(/@font-face\s*\{[^}]*\}/g, '');
    // unwrap @media blocks
    css = css.replace(/@media[^{]+\{/g, '');
    const selectors = [];
    css.replace(/([^{}]+)\{[^{}]*\}/g, (m, sel) => { selectors.push(sel.trim()); return m; });
    for (const sel of selectors) {
      if (!sel) continue;
      for (const part of splitTop(sel)) {
        assert.match(part.trim(), /^html\[data-skin="afterglow"\]/, f + ': ' + part.trim().slice(0, 80));
      }
    }
  }
});

test('fonts and three.js are self-hosted, wires and part art are not targeted', () => {
  const all = fs.readdirSync(path.join(root, 'css', 'afterglow')).map((n) => fs.readFileSync(path.join(root, 'css', 'afterglow', n), 'utf8')).join('\n');
  assert.doesNotMatch(all + SKIN, /https?:\/\/(?!www\.w3\.org)/);
  assert.ok(fs.existsSync(path.join(root, 'fonts', 'HankenGrotesk-var.woff2')));
  assert.ok(fs.existsSync(path.join(root, 'vendor', 'afterglow', 'scene.min.js')));
  assert.ok(fs.existsSync(path.join(root, 'img', 'afterglow', 'poster-desktop.webp')));
  assert.doesNotMatch(all, /\.wire\b|\bwire-|\.led\b|\.part-art|#svg\b/);
});

test('the landing is the design page, self-hosted, with its links pointed at this lab', () => {
  const dir = path.join(root, 'afterglow');
  const page = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(dir, 'landing.css'), 'utf8');
  const js = fs.readFileSync(path.join(dir, 'landing.js'), 'utf8');
  for (const s of ['Build real circuits. <span>In your browser.</span>', 'id="gl"', 'class="hud"', '01</b> / 06', 'GPIO2 <b', 'VCC <b>3.3 V</b>', 'CLK <b>240 MHz</b>', 'CAM <b', 'class="btn btn-p"'])
    assert.ok(page.includes(s), s);
  for (const k of ['editor', 'examples', 'boards', 'signin', 'example']) assert.ok(page.includes('data-ag="' + k + '"'), k);
  assert.doesNotMatch(page + css + js, /https?:\/\/(?!www\.w3\.org)/);
  assert.doesNotMatch(page, /Circuit Lab|<script>|<style>/);
  for (const f of ['../fonts/HankenGrotesk-var.woff2', '../fonts/JetBrainsMono-var.woff2', '../img/afterglow/poster-desktop.webp'])
    assert.ok(fs.existsSync(path.join(dir, f)), f);
  assert.match(js, /\.\.\/vendor\/afterglow\/scene\.min\.js/);
  assert.match(page, /href="\.\.\/#workbench" data-ag="editor"/);
  assert.match(SKIN, /afterglow\/index\.html/);
});

