// Blueprint Paper contrast. Text pairs are ink and ink2 on paper and card.
// Signal and protocol colors are UI strokes on those same surfaces.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const tokens = JSON.parse(fs.readFileSync(path.join(root, 'ui5', 'src', 'lib', 'tokens.json'), 'utf8'));
const css = fs.readFileSync(path.join(root, 'css', 'tokens.css'), 'utf8');

function channel(value) {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex) {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function ratio(foreground, background) {
  const a = luminance(foreground);
  const b = luminance(background);
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

test('ink and ink2 clear 4.5:1 on paper and card in both themes', () => {
  for (const name of ['light', 'dark']) {
    const color = tokens.color[name];
    for (const fg of ['ink', 'ink2']) {
      for (const bg of ['paper', 'card']) {
        const score = ratio(color[fg], color[bg]);
        assert.ok(score >= 4.5, name + ' ' + fg + ' on ' + bg + ' ' + score.toFixed(2));
      }
    }
  }
});

test('signal and protocol strokes clear 3:1 on paper and card', () => {
  for (const name of ['light', 'dark']) {
    const surface = tokens.color[name];
    for (const group of ['signal', 'protocol']) {
      for (const [key, fg] of Object.entries(tokens[group][name])) {
        for (const bg of ['paper', 'card']) {
          const score = ratio(fg, surface[bg]);
          assert.ok(score >= 3, name + ' ' + group + '.' + key + ' on ' + bg + ' ' + score.toFixed(2));
        }
      }
    }
  }
});

test('tokens.css carries the same paper, ink, signal, and protocol colors', () => {
  for (const name of ['light', 'dark']) {
    for (const key of ['paper', 'card', 'ink', 'ink2']) {
      assert.match(css, new RegExp(tokens.color[name][key].replace('#', '#'), 'i'));
    }
    for (const fg of Object.values(tokens.signal[name])) assert.match(css, new RegExp(fg, 'i'));
    for (const fg of Object.values(tokens.protocol[name])) assert.match(css, new RegExp(fg, 'i'));
  }
});
