// Night Bench stays opt-in. The page source must not turn it on by itself.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css', 'ui4.css'), 'utf8');
const tokens = fs.readFileSync(path.join(root, 'css', 'ui4', 'tokens.css'), 'utf8');
const js = fs.readFileSync(path.join(root, 'js', 'ui4.js'), 'utf8');

test('index.html offers ui=4 beside ui=2 and ui=3, and does not set it in the markup', () => {
  assert.equal(index.includes('data-ui="4"'), false);
  assert.match(index, /q==='4'/);
  assert.match(index, /q==='3'/);
  assert.match(index, /q==='2'/);
  assert.match(index, /q==='0'\|\|q==='1'\|\|q==='off'/);
  assert.match(index, /metaOn\('ui4'\)/);
  assert.match(index, /css\/ui4\.css\?v=3/);
  assert.match(index, /js\/ui4\/boardart\.js\?v=2/);
  assert.match(index, /js\/ui4\.js\?v=4/);
  assert.match(index, /window\.__UI4/);
  assert.match(index, /css\/ui3\.css/);
  assert.match(index, /css\/ui2\.css/);
});

test('the Night Bench tokens and skin stay behind the flag', () => {
  assert.match(tokens, /--copper:#F28B4B/);
  assert.match(tokens, /--signal:#3EE39D/);
  assert.match(tokens, /--volt:#5CC8F2/);
  assert.match(tokens, /fonts\/Inter-var\.woff2/);
  assert.match(tokens, /fonts\/JetBrainsMono-400\.woff2/);
  assert.match(tokens, /prefers-reduced-motion:reduce/);
  assert.match(css, /@import url\("ui4\/tokens\.css"\)/);
  assert.match(css, /html\[data-ui="4"\]/);
  assert.match(css, /linear-gradient\(180deg,#FFB07A,#F28B4B 55%,#E67835\)/);
  assert.match(css, /#1E0E04/);
  assert.match(css, /letter-spacing:\.09em/);
  assert.match(js, /data-ui'\) !== '4'/);
  assert.match(js, /Skip to editor/);
  assert.match(js, /showLanding/);
  assert.doesNotMatch(js, /pinMode|digitalWrite|getContext/);
  assert.match(css, /#boardHome \.board-primary \.board-line/);
  assert.match(css, /#uiSwitch/);
  assert.match(css, /#mTryUi/);
  assert.match(css, /--strip-top/);
  assert.match(css, /min-width:40px/);
  assert.match(css, /#authDlgClose/);
  assert.match(css, /\.tk-c\{color:#B7C0CE/);
  assert.match(css, /#nightLand/);
  assert.match(css, /text-overflow:ellipsis/);
  assert.match(css, /body\.m #bForce2d\{height:44px/);
});

test('the landing follows the app base path', () => {
  const night = require('../js/ui4.js');
  assert.equal(night.isAppHome('/'), true);
  assert.equal(night.isAppHome('/index.html'), true);
  assert.equal(night.isAppHome('/staging/'), true);
  assert.equal(night.isAppHome('/staging'), true);
  assert.equal(night.isAppHome('/staging/index.html'), true);
  assert.equal(night.isAppHome('/staging/sketch.ino'), false);
});
