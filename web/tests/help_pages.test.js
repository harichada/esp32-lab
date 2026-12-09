// The help pages under web/help are built from docs/help by docs/help/build.py. They must exist, link to each other, and be reachable from the lab.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const WEB = path.join(__dirname, '..');
const DOCS = path.join(WEB, '..', 'docs', 'help');
const pageOf = (md) => (md.startsWith('00-') ? 'index.html' : md.replace(/\.md$/, '.html'));

test('every help Markdown file has a built page, and links between pages resolve', () => {
  const sources = fs.readdirSync(DOCS).filter((f) => /^\d\d-.*\.md$/.test(f));
  assert.ok(sources.length >= 11);
  for (const md of sources) {
    const file = path.join(WEB, 'help', pageOf(md));
    assert.ok(fs.existsSync(file), pageOf(md) + ' is built');
    const html = fs.readFileSync(file, 'utf8');
    assert.ok(!/\[screenshot:/.test(html), pageOf(md) + ' has no placeholder text');
    assert.ok(!/<script/i.test(html) && !/ style="/.test(html), pageOf(md) + ' has no scripts or inline styles');
    for (const m of html.matchAll(/href="([a-z0-9-]+\.html)(#[^"]*)?"/g)) assert.ok(fs.existsSync(path.join(WEB, 'help', m[1])), md + ' links to ' + m[1]);
  }
  assert.ok(fs.existsSync(path.join(WEB, 'help', 'help.css')));
});

test('the lab links to the help from the More menu, the footer, the phone sheet and the command palette', () => {
  const page = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
  assert.match(page, /<button id="bHelp"[^>]*>.*<span class="tb-lab">Help<\/span><\/button>/);
  assert.match(page, /id="legalFoot".*<a href="help\/index\.html" target="_blank" rel="noopener">Help<\/a>/);
  assert.match(page, /<symbol id="i-help"/);
  assert.match(fs.readFileSync(path.join(WEB, 'js', 'mobile.js'), 'utf8'), /<a href="help\/index\.html" target="_blank" rel="noopener">Help<\/a>/);
  const ui = fs.readFileSync(path.join(WEB, 'js', 'ui.js'), 'utf8');
  assert.match(ui, /\['Open help', 'Help', openHelp\]/);
  assert.match(ui, /root\.open\('help\/index\.html', '_blank', 'noopener'\)/);
});

test('help links to the lab stay on whichever host served the page', () => {
  const sources = fs.readdirSync(DOCS).filter((f) => /^\d\d-.*\.md$/.test(f));
  for (const md of sources) {
    const markdown = fs.readFileSync(path.join(DOCS, md), 'utf8');
    const html = fs.readFileSync(path.join(WEB, 'help', pageOf(md)), 'utf8');
    assert.ok(!markdown.includes('esp32lab.duckdns.org'), md + ' does not name one public host');
    assert.ok(!html.includes('esp32lab.duckdns.org'), pageOf(md) + ' does not name one public host');
  }
});

test('the Glass HUD bar has a Help button that opens the help', () => {
  const shell = fs.readFileSync(path.join(WEB, 'js', 'hud', 'shell.js'), 'utf8');
  assert.match(shell, /id="hudHelp" class="hud-btn hud-icon" aria-label="Help \(opens in a new tab\)"/);
  assert.match(shell, /byId\('hudHelp'\)\.addEventListener\('click'/);
});
