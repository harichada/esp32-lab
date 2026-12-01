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

test('an unknown board falls back to a plain card', () => {
  const svg = art.render('custom-board', 'card');
  assert.match(svg, /ba-fallback/);
  assert.match(svg, /custom-board/);
  assert.equal(art.audit('custom-board').missing, true);
});
