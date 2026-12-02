// Blueprint Paper stays opt-in. The page source must not turn it on by itself.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const flags = fs.readFileSync(path.join(root, 'ui5', 'src', 'lib', 'flags.ts'), 'utf8');
const theme = fs.readFileSync(path.join(root, 'ui5', 'src', 'lib', 'theme.ts'), 'utf8');
const base = fs.readFileSync(path.join(root, 'ui5', 'src', 'styles', 'base.css'), 'utf8');

test('the lab page does not select UI5 until the flag or ?ui=5 asks', () => {
  assert.equal(index.includes('data-ui="5"'), true);
  assert.match(index, /setAttribute\('data-ui','5'\)/);
  assert.match(index, /q==='5'/);
  assert.match(index, /metaOn\('ui5'\)/);
  assert.match(index, /ui5off=q==='0'\|\|q==='1'\|\|q==='off'\|\|q==='2'\|\|q==='3'\|\|q==='4'/);
  assert.match(index, /osb\.theme/);
  assert.match(index, /css\/tokens\.css/);
  assert.match(index, /ui5-assets\/main\.js/);
  assert.match(index, /type='module'/);
  assert.doesNotMatch(index, /fonts\.googleapis|fonts\.gstatic|cdn\.jsdelivr/);
});

test('UI5 still lets ?ui=4 and the other looks win', () => {
  assert.match(index, /q==='4'/);
  assert.match(index, /metaOn\('ui4'\)/);
  assert.match(index, /css\/ui4\.css\?v=3/);
  assert.match(index, /q==='3'/);
  assert.match(index, /q==='2'/);
});

test('flag overrides and the theme key are the ones later prompts call', () => {
  assert.match(flags, /export const flags/);
  for (const name of ['ui5', 'threeD', 'learn', 'lib', 'preflight', 'verify', 'progress', 'exportBom']) {
    assert.match(flags, new RegExp(name));
  }
  assert.match(flags, /ui5x/);
  assert.match(flags, /ui5off/);
  assert.match(theme, /export const theme/);
  assert.match(theme, /osb\.theme/);
  assert.match(theme, /prefers-color-scheme: dark/);
  assert.match(base, /Newsreader-var\.woff2/);
  assert.match(base, /font-display:\s*swap/);
  assert.match(base, /--d-press:0ms/);
  assert.match(base, /outline:2px solid var\(--focus\)/);
});
