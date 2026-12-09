// Support button and social links: one config list, shown only when the "sponsor" switch (SPONSOR_UI) is on
// or the address says ?sponsor=1.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const Sponsor = require('../js/sponsor.js');
const WEB = path.join(__dirname, '..');

const WANT = {
  youtube: 'https://www.youtube.com/@opensourceboxhq',
  x: 'https://x.com/opensourceboxla',
  reddit: 'https://www.reddit.com/user/opensourcebox',
  hackster: 'https://www.hackster.io/opensourcebox',
  contact: 'mailto:hello@opensourcebox.com',
};
const docWith = (content) => ({
  querySelector: (sel) => (sel === 'meta[name="features"]' && content != null ? { getAttribute: () => content } : null),
});
const anchors = (html) => html.match(/<a [^>]*>/g) || [];
const attr = (tag, name) => { const m = tag.match(new RegExp(' ' + name + '="([^"]*)"')); return m ? m[1] : null; };

test('the list holds exactly the five links from the brief, in order, with the exact addresses', () => {
  assert.deepEqual(Sponsor.LINKS.map(l => l.id), Object.keys(WANT));
  for (const link of Sponsor.LINKS) assert.equal(link.href, WANT[link.id]);
  assert.equal(Sponsor.SUPPORT.href, 'https://buymeacoffee.com/opensourcebox');
  assert.ok(Object.isFrozen(Sponsor.LINKS));
  assert.ok(Sponsor.LINKS.every(Object.isFrozen));
});

test('off by default; the switch turns it on; the address wins over the switch for that page load', () => {
  assert.equal(Sponsor.enabled(docWith(null), ''), false);
  assert.equal(Sponsor.enabled(docWith('home=1,sponsor=0'), ''), false);
  assert.equal(Sponsor.enabled(docWith('home=0,sponsor=1'), ''), true);
  assert.equal(Sponsor.enabled(docWith(null), '?sponsor=1'), true);
  assert.equal(Sponsor.enabled(docWith('sponsor=1'), '?sponsor=0'), false);
  assert.equal(Sponsor.enabled(docWith('sponsor=1'), '?ui=6&sponsor=off'), false);
  assert.equal(Sponsor.enabled(docWith(null), '?sponsor=on&ex=blink'), true);
  assert.equal(Sponsor.enabled(docWith('sponsor=1'), '?sponsor=maybe'), true, 'an unknown value is ignored');
  assert.equal(Sponsor.enabled(docWith(null), '?sponsor='), false);
});

test('every link opens safely and has a name a screen reader can say', () => {
  const html = Sponsor.rowHtml('foot');
  const tags = anchors(html);
  assert.equal(tags.length, Sponsor.LINKS.length + 1);
  const hrefs = tags.map(t => attr(t, 'href'));
  assert.deepEqual(hrefs, [Sponsor.SUPPORT.href].concat(Object.values(WANT)));
  for (const tag of tags) {
    const href = attr(tag, 'href');
    assert.ok(attr(tag, 'aria-label'), href + ' has an aria-label');
    assert.ok(attr(tag, 'data-sponsor'), href + ' is marked');
    if (/^https:/.test(href)) {
      assert.equal(attr(tag, 'target'), '_blank');
      assert.equal(attr(tag, 'rel'), 'noopener');
      assert.match(attr(tag, 'aria-label'), /\(opens in a new tab\)$/);
    } else {
      assert.equal(attr(tag, 'target'), null, 'an email link opens the mail app, not a tab');
    }
  }
  assert.equal(attr(tags[0], 'aria-label'), 'Support Open Source Box (opens in a new tab)');
  assert.equal(attr(tags[5], 'aria-label'), 'Email hello@opensourcebox.com');
});

test('icons are inline drawings hidden from screen readers; nothing is loaded from another site', () => {
  const html = Sponsor.rowHtml('foot') + Sponsor.buttonHtml();
  const svgs = html.match(/<svg[^>]*>/g) || [];
  assert.equal(svgs.length, Sponsor.LINKS.length + 2);
  for (const svg of svgs) assert.match(svg, /aria-hidden="true"/);
  assert.ok(!/<(script|img|iframe|link|use)\b/i.test(html));
  assert.ok(!/\bon[a-z]+=/i.test(html), 'no inline event handlers');
  assert.ok(!/url\(|xlink:href|src=/.test(html));
  const src = fs.readFileSync(path.join(WEB, 'js', 'sponsor.js'), 'utf8');
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|document\.cookie|localStorage|sessionStorage|createElement\(['"]script/.test(src), 'no requests, storage or injected scripts');
});

test('a link added to the list later needs no other change: it gets a plain icon and the same safe markup', () => {
  const html = Sponsor.linkHtml({ id: 'discord', label: 'Discord', href: 'https://discord.gg/example' });
  const tag = anchors(html)[0];
  assert.equal(attr(tag, 'href'), 'https://discord.gg/example');
  assert.equal(attr(tag, 'rel'), 'noopener');
  assert.equal(attr(tag, 'aria-label'), 'Discord (opens in a new tab)');
  assert.match(html, /<svg[^>]*aria-hidden="true"/);
});

test('text from the list is escaped and only https and mailto addresses are linked', () => {
  const html = Sponsor.linkHtml({ id: 'a"b', label: '<b>x</b>', href: 'https://example.org/?a="1"&b=<2>' });
  assert.ok(!/<b>/.test(html));
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'));
  assert.ok(html.includes('href="https://example.org/?a=&quot;1&quot;&amp;b=&lt;2&gt;"'));
  assert.equal(Sponsor.linkHtml({ id: 'bad', label: 'Bad', href: 'javascript:alert(1)' }), '');
  assert.equal(Sponsor.linkHtml({ id: 'bad', label: 'Bad', href: 'http://example.org' }), '');
  assert.equal(Sponsor.linkHtml({ id: 'bad', label: 'Bad', href: '//example.org' }), '');
});

test('the header button is a named link to the support page', () => {
  const html = Sponsor.buttonHtml();
  const tag = anchors(html)[0];
  assert.equal(attr(tag, 'id'), 'hudSupport');
  assert.equal(attr(tag, 'href'), 'https://buymeacoffee.com/opensourcebox');
  assert.equal(attr(tag, 'target'), '_blank');
  assert.equal(attr(tag, 'rel'), 'noopener');
  assert.equal(attr(tag, 'aria-label'), 'Support Open Source Box (opens in a new tab)');
});

test('mount does nothing at all while the switch is off', () => {
  let touched = 0;
  const doc = {
    querySelector: () => null,
    getElementById: () => { touched++; return null; },
    documentElement: { classList: { add: () => { touched++; } } },
  };
  assert.equal(Sponsor.mount(doc, ''), false);
  assert.equal(touched, 0);
});

test('the page loads the script and its styles with version tags', () => {
  const page = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
  assert.match(page, /<link rel="stylesheet" href="css\/sponsor\.css\?v=\d+">/);
  assert.match(page, /<script src="js\/sponsor\.js\?v=\d+"><\/script>/);
  assert.ok(page.indexOf('js/features.js') < page.indexOf('js/sponsor.js'));
});

test('the browser list of switches knows sponsor and leaves it off by default', () => {
  const Features = require('../js/features.js');
  assert.ok(Features.KEYS.includes('sponsor'));
  assert.ok(Features.DEFAULT_OFF.includes('sponsor'));
  assert.equal(Features.parse('').sponsor, false);
  assert.equal(Features.parse('sponsor=1').sponsor, true);
});
