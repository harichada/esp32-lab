// The Support call to action: header button, first menu entry and a once-only note after a first run.
// On unless the "supportcta" switch (SUPPORT_CTA) is off or the address says ?supportcta=0.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const Cta = require('../js/supportcta.js');
const WEB = path.join(__dirname, '..');
const URL_ = 'https://buymeacoffee.com/opensourcebox';

const docWith = (content) => ({
  querySelector: (sel) => (sel === 'meta[name="features"]' && content != null ? { getAttribute: () => content } : null),
});
const anchors = (html) => html.match(/<a [^>]*>/g) || [];
const attr = (tag, name) => { const m = tag.match(new RegExp(' ' + name + '="([^"]*)"')); return m ? m[1] : null; };

test('on by default; the server switch turns it off; the address wins for that page load', () => {
  assert.equal(Cta.enabled(docWith(null), ''), true);
  assert.equal(Cta.enabled(docWith('home=1,sponsor=0'), ''), true);
  assert.equal(Cta.enabled(docWith('home=1,supportcta=1'), ''), true);
  assert.equal(Cta.enabled(docWith('home=1, supportcta=0'), ''), false);
  assert.equal(Cta.enabled(docWith('supportcta=0'), '?supportcta=1'), true);
  assert.equal(Cta.enabled(docWith(null), '?supportcta=0'), false);
  assert.equal(Cta.enabled(docWith(null), '?supportcta=off'), false);
  assert.equal(Cta.enabled(docWith('supportcta=0'), '?supportcta=maybe'), false);
  assert.equal(Cta.enabled(docWith(null), '?sponsor=0'), true);   // the footer's switch is a different one
});

test('every link goes to the Buy Me a Coffee page, in a new tab, with noopener noreferrer and the full name', () => {
  const all = [Cta.headerHtml(), Cta.homeHtml(), Cta.classicHtml(), Cta.menuItemHtml('home'), Cta.menuItemHtml('phone'), Cta.toastHtml()];
  for (const html of all) {
    const tags = anchors(html);
    assert.equal(tags.length, 1, html);
    assert.equal(attr(tags[0], 'href'), URL_);
    assert.equal(attr(tags[0], 'target'), '_blank');
    assert.equal(attr(tags[0], 'rel'), 'noopener noreferrer');
    // The bars and menus show Buy Me a Coffee's own words, so the name starts with them; the note's link says Support.
    assert.equal(attr(tags[0], 'aria-label'), html === Cta.toastHtml() ? 'Support Open Source Box' : 'Buy me a coffee: support Open Source Box');
    assert.ok(attr(tags[0], 'data-support-cta'));
    assert.doesNotMatch(html, /data-sponsor/);          // the footer's tests count their own links only
    assert.doesNotMatch(html, /<script|style=|onclick/i);
    // Pictures come from this site's img/ folder only, and are decorative: the link carries the name.
    for (const img of html.match(/<img\b[^>]*>/g) || []) assert.match(img, /^<img class="sc-(full|cup)" src="img\/bmc-(button\.png|cup\.svg)\?v=\d+" alt="" /);
  }
  assert.match(Cta.headerHtml(), /id="hudSupportCta"/);
  for (const html of [Cta.headerHtml(), Cta.homeHtml()]) { assert.match(html, /class="sc-full" src="img\/bmc-button\.png/); assert.match(html, /class="sc-cup" src="img\/bmc-cup\.svg/); }
  assert.doesNotMatch(Cta.classicHtml(), /sc-full/);
  for (const kind of ['home', 'phone']) assert.match(Cta.menuItemHtml(kind), />Buy me a coffee<\/span>/);
  assert.match(Cta.toastHtml(), />Support<\/a>/);
  assert.match(Cta.toastHtml(), /Enjoying Open Source Box\? Help keep it free <span aria-hidden="true">→<\/span>/);
  assert.match(Cta.toastHtml(), /<button type="button" class="sc-toast-x" aria-label="Dismiss">/);
});

test('the wording names every board family and never says the lab is for the ESP32 alone', () => {
  const title = attr(anchors(Cta.headerHtml())[0], 'title');
  assert.match(title, /microcontroller circuits \(ESP32, Raspberry Pi Pico, more boards coming\)/);
  const src = fs.readFileSync(path.join(WEB, 'js/supportcta.js'), 'utf8');
  assert.doesNotMatch(src, /ESP32 (simulator|circuit lab)|ESP32-only/i);
});

// ---- when the note is shown ----
function bench(over) {
  const s = { t: 0, seen: false, shown: 0, hidden: 0, timers: [], ok: true, quiet: true, resumed: false, storeFails: false, markFails: false };
  Object.assign(s, over || {});
  const env = {
    seen: () => { if (s.storeFails) throw new Error('blocked'); return s.seen; },
    mark: () => { if (s.markFails) return false; s.seen = true; return true; },
    now: () => s.t,
    later: (fn, ms) => { const id = { fn, at: s.t + ms, off: false }; s.timers.push(id); return id; },
    cancel: (id) => { id.off = true; },
    endedWell: () => s.ok, quiet: () => s.quiet, resumed: () => s.resumed,
    show: () => { s.shown++; }, hide: () => { s.hidden++; },
  };
  const n = Cta.nudge(env);
  const advance = (ms) => { s.t += ms; for (const id of s.timers.splice(0)) { if (id.off) continue; if (id.at <= s.t) id.fn(); else s.timers.push(id); } };
  const run = (ms) => { n.running(true); advance(ms); n.running(false); };
  return { s, n, advance, run };
}

test('the note appears once, after the first run that worked, and only when the run has stopped', () => {
  const b = bench();
  assert.equal(b.s.shown, 0);                     // nothing on first load
  b.n.running(true);
  b.advance(60000);
  assert.equal(b.s.shown, 0);                     // never while the simulation runs
  b.n.running(false);
  assert.equal(b.s.shown, 0);                     // not on the Stop click itself
  b.advance(Cta.WAIT_MS);
  assert.equal(b.s.shown, 1);
  assert.equal(b.s.seen, true);                   // remembered in this browser
  b.run(5000); b.advance(10000);
  b.run(5000); b.advance(10000);
  assert.equal(b.s.shown, 1);                     // never again
});

test('a browser that has already seen it is never asked again', () => {
  const b = bench({ seen: true });
  b.run(5000); b.advance(10000);
  assert.equal(b.s.shown, 0);
  assert.equal(b.s.timers.length, 0);
});

test('a run that failed, or one too short to show anything, does not count; the next good one does', () => {
  const b = bench({ ok: false });
  b.run(5000); b.advance(10000);
  assert.equal(b.s.shown, 0);
  b.s.ok = true;
  b.run(Cta.MIN_RUN_MS - 1); b.advance(10000);
  assert.equal(b.s.shown, 0);
  b.run(Cta.MIN_RUN_MS); b.advance(Cta.WAIT_MS);
  assert.equal(b.s.shown, 1);
});

test('a run that was already going when the page loaded does not count', () => {
  const b = bench({ resumed: true });
  b.run(60000); b.advance(10000);
  assert.equal(b.s.shown, 0);
  b.s.resumed = false;
  b.run(5000); b.advance(Cta.WAIT_MS);
  assert.equal(b.s.shown, 1);
});

test('starting again before the note arrives cancels it; it comes after that run instead', () => {
  const b = bench();
  b.run(5000);
  b.advance(Cta.WAIT_MS - 1);
  b.n.running(true);
  b.advance(60000);
  assert.equal(b.s.shown, 0);
  b.n.running(false); b.advance(Cta.WAIT_MS);
  assert.equal(b.s.shown, 1);
});

test('it is not shown while the page is busy or hidden, and a run starting takes the note down', () => {
  const b = bench({ quiet: false });
  b.run(5000); b.advance(Cta.WAIT_MS);
  assert.equal(b.s.shown, 0);
  assert.equal(b.s.seen, false);                  // not spent: a later run can still show it
  b.s.quiet = true;
  b.run(5000); b.advance(Cta.WAIT_MS);
  assert.equal(b.s.shown, 1);
  const hidden = b.s.hidden;
  b.n.running(true);
  assert.equal(b.s.hidden, hidden + 1);
});

test('storage that cannot be read or written means the note is never shown', () => {
  const blocked = bench({ storeFails: true });
  blocked.run(5000); blocked.advance(10000);
  assert.equal(blocked.s.shown, 0);
  const readonly = bench({ markFails: true });
  readonly.run(5000); readonly.advance(10000);
  readonly.run(5000); readonly.advance(10000);
  assert.equal(readonly.s.shown, 0);
});

test('the page loads the script and its styles with a version, after the footer links', () => {
  const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
  assert.match(html, /<script src="js\/supportcta\.js\?v=\d+"><\/script>/);
  assert.match(html, /<link rel="stylesheet" href="css\/supportcta\.css\?v=\d+">/);
  assert.ok(html.indexOf('js/sponsor.js') < html.indexOf('js/supportcta.js'));
  assert.ok(html.indexOf('js/supportcta.js') < html.indexOf('js/home.js'));
});

test('the Buy Me a Coffee pictures are files of this site, and the cup has no script or outside address', () => {
  const png = fs.readFileSync(path.join(WEB, 'img/bmc-button.png'));
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [545, 153]);
  const svg = fs.readFileSync(path.join(WEB, 'img/bmc-cup.svg'), 'utf8');
  assert.match(svg, /^<svg /);
  assert.doesNotMatch(svg, /<script|<foreignObject|<image|\bon\w+=|href=|url\(/i);
});
