// Leaders stay outside the board. The drawings load only with Night Bench.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const art = require('../js/ui4/boardart.js');

test('ESP32, Pico, and Uno leaders reach the pin without crossing the board', () => {
  for (const id of ['esp32', 'pico', 'uno']) {
    const report = art.audit(id);
    assert.equal(report.ok, true, id + ' ' + report.bad.join(','));
    const lesson = art.lesson(id);
    assert.match(lesson, /class="learn-svg/);
    assert.match(lesson, /data-leader=/);
    assert.match(lesson, /data-spot=/);
    const card = art.card(id);
    assert.match(card, /class="board-art/);
    assert.doesNotMatch(card, /data-spot=/);
  }
});

test('the long bus callouts are anchored to the header pins', () => {
  const esp = art.specs.esp32;
  const pico = art.specs.pico;
  const placed = {
    esp: art.layout(esp, esp.spots),
    pico: art.layout(pico, pico.spots),
  };
  function pin(rows, id) {
    return rows.find((item) => item.spot.id === id).pin;
  }
  assert.equal(pin(placed.esp, 'i2c').y, esp.span.botY);
  assert.equal(pin(placed.esp, 'spi').x, art.pinAt(esp, 'bottom', 14).x);
  assert.equal(pin(placed.esp, 'uart').x, art.pinAt(esp, 'bottom', 12).x);
  assert.equal(pin(placed.pico, 'uart').x, art.pinAt(pico, 'bottom', 0).x);
  assert.equal(pin(placed.pico, 'uart').y, pico.span.botY);
  assert.equal(art.crosses(pin(placed.esp, 'i2c') && placed.esp.find((item) => item.spot.id === 'i2c').points, esp.board), false);
  assert.equal(art.crosses(placed.pico.find((item) => item.spot.id === 'uart').points, pico.board), false);
});

test('pin guide groups travel with the drawn spots', () => {
  const lesson = art.lesson('esp32');
  function groups(id) {
    const match = lesson.match(new RegExp('data-spot="' + id + '" data-groups="([^"]*)"'));
    assert.ok(match, id);
    return match[1].split(/\s+/).filter(Boolean);
  }
  assert.deepEqual(groups('v33'), ['power']);
  assert.deepEqual(groups('gnd'), ['power']);
  assert.deepEqual(groups('gpio2'), ['gpio', 'adc', 'pwm']);
  assert.deepEqual(groups('i2c'), ['i2c']);
  const pico = art.lesson('pico');
  assert.match(pico, /data-spot="gp0" data-groups="gpio pwm uart"/);
  assert.match(pico, /data-spot="v33" data-groups="power"/);
  assert.match(lesson, /class="ba-legend"/);
  assert.match(lesson, /data-legend="v33"/);
});

test('Uno headers follow the R3 order and the RP2040 leader ends on the chip', () => {
  const uno = art.specs.uno;
  const rx = art.pinAt(uno, 'top', uno.spots.find((spot) => spot.id === 'rx').index);
  const d13 = art.pinAt(uno, 'top', uno.spots.find((spot) => spot.id === 'd13').index);
  const a0 = art.pinAt(uno, 'bottom', uno.spots.find((spot) => spot.id === 'a0').index);
  const v5 = art.pinAt(uno, 'bottom', uno.spots.find((spot) => spot.id === 'v5').index);
  assert.ok(rx.x > d13.x, 'RX sits at the right end, opposite the USB');
  assert.ok(a0.x > v5.x, 'A0 sits to the right of 5V');
  const pico = art.specs.pico;
  const placed = art.layout(pico, pico.spots).find((item) => item.spot.id === 'rp2040');
  const end = placed.points[placed.points.length - 1];
  const chip = art.chipBox(pico);
  assert.equal(end.x, chip.x + chip.w);
  assert.equal(end.y, chip.y + chip.h / 2);
  assert.equal(art.crosses(placed.points.slice(0, -1), pico.board), false);
});

test('an unknown board falls back to a plain card', () => {
  const svg = art.render('custom-board', 'card');
  assert.match(svg, /ba-fallback/);
  assert.match(svg, /custom-board/);
  assert.equal(art.audit('custom-board').missing, true);
});
