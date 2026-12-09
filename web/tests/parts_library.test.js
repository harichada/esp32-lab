// The Parts library rows, the specimen well and the Parts list table. node --test tests/parts_library.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { P, B, allTypes, mk } = require('./tools/part-helpers');
const Specimen = require(path.join(__dirname, '../js/parts/specimen.js'));
const L = require(path.join(__dirname, '../js/parts/library.js'));

test('the detail line is the part\'s default value or function, from its own data', () => {
  const d = (t) => L.detail(t, P.T[t]);
  assert.equal(d('resistor'), '220 Ω · Axial');
  assert.equal(d('led'), '5 mm · red');
  assert.equal(d('pushbutton'), 'Momentary switch');
  assert.equal(d('esp32'), 'ESP-WROOM-32');
  assert.equal(d('voltmeter'), 'Virtual instrument');
  assert.equal(d('potentiometer'), '10 kΩ · linear');
  assert.equal(d('capacitor'), '1 µF · ceramic');
  assert.equal(d('ccap'), '100 nF · 50 V');
  assert.equal(d('crystal'), '16 MHz');
  assert.equal(d('inductor'), '10 mH');
  assert.equal(d('ssd1306'), 'I2C · 0x3C');
  assert.equal(d('neopixel'), '8 LEDs');
  assert.equal(d('zener'), '5.1 V');
});

test('a part with nothing better to say gives its pin count', () => {
  assert.equal(L.detail('dht22', P.T.dht22), '4 connections');
  assert.equal(L.detail('ground', P.T.ground), 'Virtual ground');
  assert.equal(L.detail('nope', { label: 'X', pins: () => [{}] }), '1 connection');
  assert.equal(L.detail('nope', { label: 'X', pins: () => { throw new Error('x'); } }), '');
});

test('every registered part has a short detail line with no markup', () => {
  for (const t of allTypes()) {
    const line = L.detail(t, P.T[t]);
    assert.ok(line.length > 0 && line.length <= 32, t + ': "' + line + '"');
    assert.ok(!/[<>]/.test(line), t);
  }
});

test('search text covers name, type, category, detail and keywords', () => {
  const hay = L.hay('ne555', P.T.ne555);
  for (const word of ['ne555 timer', 'ne555', 'ics', 'astable', '8 connections']) assert.ok(hay.includes(word), word + ' in ' + hay);
  assert.equal(hay, hay.toLowerCase());
  assert.ok(L.hay('resistor', P.T.resistor).includes('220 ω'));
});

test('the library markup: a drawer button per group with its count, and one row per part', () => {
  const cats = L.groups(P.T);
  const total = cats.reduce((n, c) => n + c[1].length, 0);
  assert.equal(total, allTypes().length);
  const html = L.html(cats);
  assert.equal((html.match(/class="pitem"/g) || []).length, total);
  assert.equal((html.match(/<button type="button" class="pcat"/g) || []).length, cats.length);
  const first = cats[0];
  assert.match(html, new RegExp('<button type="button" class="pcat" data-cat="' + first[0] + '" aria-expanded="true" aria-controls="palGroup0">'));
  assert.match(html, new RegExp('<span class="pcat-n">' + first[1].length + '</span>'));
  assert.match(html, /<div class="pitem" role="button" tabindex="0" draggable="true" data-type="resistor" data-cat="Passive"/);
  assert.match(html, /<span class="pitem-name">Resistor<\/span><span class="pitem-detail">220 Ω · Axial<\/span>/);
  assert.match(html, /<span class="spec" aria-hidden="true"><\/span>/);
  assert.match(html, /No matching parts/);
  assert.match(html, /Try another search or category\./);
  // The name appears once per row: never a second time as a stand-in for a drawing.
  const row = html.slice(html.indexOf('data-type="resistor"'), html.indexOf('data-type="capacitor"'));
  assert.equal(row.split('>Resistor<').length - 1, 1);
});

test('the specimen draws the real part, and says "No preview" when it cannot', () => {
  const svg = Specimen.svg('resistor');
  assert.match(svg, /^<svg viewBox="[-\d. ]+" preserveAspectRatio="xMidYMid meet" focusable="false">/);
  assert.ok(svg.includes(P.T.resistor.svg(mk('resistor'), null).slice(0, 60)));
  assert.equal(Specimen.svg('not-a-part'), '');
  assert.match(Specimen.well(''), /^<span class="spec" aria-hidden="true"><span class="spec-none">No preview<\/span><\/span>$/);
  assert.match(Specimen.well(svg, 'spec-s'), /^<span class="spec spec-s" aria-hidden="true"><svg /);
  assert.match(Specimen.wires(), /^<svg viewBox="0 0 48 36"/);
  // A green LED on the board is drawn green, not as the catalogue's red default.
  assert.notEqual(Specimen.svg('led', { color: 'green' }), Specimen.svg('led'));
});

test('a bracketed model moves from the name into the note', () => {
  assert.deepEqual(B.split('ESP32 dev board (DevKitC / DevKit V1, WROOM-32)', 'with USB cable'), { name: 'ESP32 dev board', note: 'DevKitC / DevKit V1, WROOM-32 · with USB cable' });
  assert.deepEqual(B.split('IR LED 940 nm (TSAL6200)', ''), { name: 'IR LED 940 nm', note: 'TSAL6200' });
  assert.deepEqual(B.split('Resistor 220Ω ¼ W', ''), { name: 'Resistor 220Ω ¼ W', note: '' });
  // Only a bracket that ends the name moves.
  assert.deepEqual(B.split('Photoresistor (LDR) GL5528', undefined), { name: 'Photoresistor (LDR) GL5528', note: '' });
  assert.deepEqual(B.split('Jumper wires (M-M / M-F assortment)', '~3 wires in this circuit'), { name: 'Jumper wires', note: 'M-M / M-F assortment · ~3 wires in this circuit' });
});

const Examples = global.Examples;
function fakeEl() { return { innerHTML: '', querySelector() { return null; } }; }

test('the parts list is a real table with a caption, headings, a well per row and quiet Amazon links', () => {
  const proj = Examples.EX.blink();
  const el = fakeEl();
  B.renderTable(el, proj);
  const h = el.innerHTML, rows = B.list(proj);
  assert.match(h, new RegExp('<h2 class="bomx-t">' + proj.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '</h2>'));
  assert.match(h, new RegExp('<p class="bomx-sum">' + B.componentCount(rows) + ' components · ' + rows.length + ' line items</p>'));
  assert.match(h, /<caption class="bomx-sr">Parts list for /);
  assert.match(h, /<th scope="col">Component<\/th><th scope="col" class="bomx-num">Qty<\/th><th scope="col" class="bomx-src">/);
  assert.equal((h.match(/<tr data-key=/g) || []).length, rows.length);
  assert.equal((h.match(/class="bom-a"/g) || []).length, rows.length);
  assert.match(h, /<span class="bomx-n">ESP32 dev board<\/span><small>DevKitC \/ DevKit V1, WROOM-32 · with USB cable<\/small>/);
  assert.match(h, /aria-label="Find ESP32 dev board on Amazon \(opens in a new tab\)"/);
  assert.match(h, /<td class="bomx-num">1<\/td>/);
  assert.ok(!/×<\/td>/.test(h));
  assert.match(h, /<tr data-key="jw">.*?<svg viewBox="0 0 48 36"/s);
  assert.match(h, /Amazon links open matching searches\. Check the pinout and 3\.3 V logic compatibility before buying\. Virtual supplies, meters and probes are not listed\./);
  assert.match(h, /Copy the selected list manually:/);
  for (const r of rows) assert.ok(h.includes(r.url.replace(/&/g, '&amp;')), r.key);
  // The copied text keeps its format, model in brackets included.
  assert.match(B.text(proj), /1 × ESP32 dev board \(DevKitC \/ DevKit V1, WROOM-32\) \(with USB cable\) — https:\/\/www\.amazon\.com\/s\?k=/);
});

test('an empty project gets the empty state, and one component reads in the singular', () => {
  const el = fakeEl();
  B.renderTable(el, { name: 'Nothing', parts: [], wires: [] });
  assert.match(el.innerHTML, /No physical parts yet/);
  assert.match(el.innerHTML, /Add a component from the Parts library to start this list\./);
  assert.ok(!el.innerHTML.includes('<table'));
  assert.equal(B.summary(1, 1), '1 component · 1 line item');
  assert.equal(B.summary(4, 5), '4 components · 5 line items');
});
