// Lessons and comparison stay out of the page unless their flag is on.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Facts = require('../js/boardfacts.js');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');

test('the page writes nothing unless a learn flag is on', () => {
  assert.match(html, /if \(!lessons && !compare\) return/);
  assert.equal(html.split('src="js/boardfacts.js').length, 2);
  assert.equal(html.split('src="js/lessons.js').length, 2);
  assert.equal(html.includes('js/quiz.js'), false);
  assert.equal(html.split('src="js/compare.js').length, 2);
  assert.match(html, /if \(lessons\) document\.write\('<script src="js\/lessons\.js\?v=2"/);
  assert.match(html, /if \(compare\) document\.write\('<script src="js\/compare\.js\?v=1"/);
  assert.match(html, /js\/boards\.js\?v=11/);
});

test('board facts cover both supported families without the removed quiz activity', () => {
  const fields = ['MCU', 'Cores', 'Clock', 'Flash', 'RAM', 'GPIO', 'ADC', 'PWM', 'Wireless', 'Logic level', 'Typical price'];
  for (const id of ['esp32', 'pico']) {
    const board = Facts.get(id);
    assert.equal(board.quiz, undefined);
    assert.ok(board.summary.length > 40, id);
    assert.ok(board.pick.length > 20, id);
    assert.ok(board.code.includes('setup'), id);
    for (const field of fields) assert.ok(board.specs.some((row) => row[0] === field), id + ' ' + field);
    const svg = Facts.diagram(id);
    for (const spot of Facts.spotIds(id)) assert.ok(svg.includes('data-spot="' + spot + '"'), spot);
    for (const group of ['power', 'gpio', 'adc', 'pwm', 'i2c', 'spi', 'uart']) {
      assert.ok(board.groups.some((g) => g.id === group), id + ' ' + group);
    }
  }
  const esp = Facts.get('esp32').pitfalls.join(' ');
  assert.match(esp, /3\.3 V/);
  assert.match(esp, /34/);
  assert.match(esp, /ADC2/);
  assert.match(esp, /Wi-Fi/);
  const pico = Facts.get('pico').pitfalls.join(' ');
  assert.match(pico, /3\.3 V/);
  assert.match(pico, /GP25/);
  assert.match(pico, /64/);
});

function box(spot) {
  return { id: spot.id, x: spot.x, y: spot.y, r: spot.x + spot.w, b: spot.y + spot.h };
}
function hits(a, b) {
  return a.x < b.r && a.r > b.x && a.y < b.b && a.b > b.y;
}

test('labels map to official pins and sit outside the artwork without overlaps', () => {
  const pico = Facts.get('pico');
  const p = (id) => pico.spots.find((s) => s.id === id);
  assert.equal(p('gp0').pin, 1);
  assert.equal(p('gp1').pin, 2);
  assert.equal(p('gnd').pin, 3);
  assert.equal(p('v33').pin, 36);
  assert.equal(p('adc').pin, 31);
  assert.equal(p('i2c').pointsAt.pin, 6);
  assert.equal(p('i2c').pointsAt.index, 5);
  assert.equal(p('gp0').header, 'bottom');
  assert.equal(p('gp1').header, 'bottom');
  assert.equal(p('gnd').header, 'bottom');
  assert.ok(p('gp0').index < p('gp1').index && p('gp1').index < p('gnd').index);
  assert.equal(p('v33').header, 'top');
  assert.equal(p('adc').header, 'top');
  assert.ok(p('v33').index < p('adc').index);
  assert.ok(p('v33').pinX < pico.board.x + pico.board.w / 2);
  assert.ok(p('v33').pinX < p('adc').pinX);
  assert.ok(p('gp0').x < p('gp1').x && p('gp1').x < p('gnd').x);
  assert.equal(p('gp0').pinX, pico.span.x0 + p('gp0').index * pico.span.pitch);
  assert.equal(p('v33').pinY, pico.span.topY);
  assert.equal(p('gnd').pinY, pico.span.botY);

  const esp = Facts.get('esp32');
  const e = (id) => esp.spots.find((s) => s.id === id);
  assert.equal(e('v33').header, 'bottom');
  assert.equal(e('v33').index, 0);
  assert.equal(e('gnd').header, 'bottom');
  assert.equal(e('gnd').index, 1);
  assert.equal(e('gpio2').header, 'bottom');
  assert.equal(e('gpio2').index, 3);
  assert.equal(e('gpio2').gpio, 2);
  assert.equal(e('gpio34').header, 'top');
  assert.equal(e('gpio34').index, 11);
  assert.equal(e('gpio34').gpio, 34);
  assert.ok(e('v33').x < e('gnd').x && e('gnd').x < e('gpio2').x);
  assert.equal(e('gpio2').pinX, esp.span.x0 + 3 * esp.span.pitch);
  assert.equal(e('gpio34').pinY, esp.span.topY);

  const i2c = pico.groups.find((g) => g.id === 'i2c').text;
  assert.match(i2c, /GP4 \(SDA\)/);
  assert.match(i2c, /GP5 \(SCL\)/);
  assert.equal(/GP0 \(SDA\)/.test(i2c), false);
  const price = pico.specs.find((row) => row[0] === 'Typical price')[1];
  assert.match(price, /\$4/);
  assert.match(price, /\$6/);
  assert.match(price, /vary by seller/);

  for (const board of [pico, esp]) {
    const boxes = board.spots.map(box);
    const [x, y, w, h] = board.viewBox.split(' ').map(Number);
    const edge = board.board;
    for (const spot of boxes) {
      assert.ok(spot.x >= x && spot.y >= y && spot.r <= x + w && spot.b <= y + h, board.id + ' ' + spot.id + ' clipped');
      assert.ok(!hits(spot, { x: edge.x, y: edge.y, r: edge.x + edge.w, b: edge.y + edge.h }), spot.id + ' covers hardware');
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        assert.equal(hits(boxes[i], boxes[j]), false, board.id + ' ' + boxes[i].id + ' overlaps ' + boxes[j].id);
      }
    }
    const svg = Facts.diagram(board.id);
    for (const spot of board.spots) {
      if (spot.pin == null) continue;
      assert.ok(svg.includes('data-pin="' + spot.pin + '"'), spot.id);
    }
  }
});

// Independent of boardfacts.js: Pico datasheet Figure 2 with USB on the left,
// and the 30-pin DevKit V1 silkscreen (parts.js ESP_TOP / ESP_BOT).
const PICO_TOP = [
  ['VBUS', 40], ['VSYS', 39], ['GND', 38], ['3V3_EN', 37], ['3V3', 36], ['ADC_VREF', 35],
  ['GP28', 34], ['AGND', 33], ['GP27', 32], ['GP26', 31], ['RUN', 30], ['GP22', 29],
  ['GND', 28], ['GP21', 27], ['GP20', 26], ['GP19', 25], ['GP18', 24], ['GND', 23], ['GP17', 22], ['GP16', 21],
].map(([name, pin]) => ({ name, pin }));
const PICO_BOT = [
  ['GP0', 1], ['GP1', 2], ['GND', 3], ['GP2', 4], ['GP3', 5], ['GP4', 6], ['GP5', 7], ['GND', 8],
  ['GP6', 9], ['GP7', 10], ['GP8', 11], ['GP9', 12], ['GND', 13], ['GP10', 14], ['GP11', 15],
  ['GP12', 16], ['GP13', 17], ['GND', 18], ['GP14', 19], ['GP15', 20],
].map(([name, pin]) => ({ name, pin }));
const ESP_TOP = ['VIN', 'GND', 'D13', 'D12', 'D14', 'D27', 'D26', 'D25', 'D33', 'D32', 'D35', 'D34', 'VN', 'VP', 'EN'];
const ESP_BOT = ['3V3', 'GND', 'D15', 'D2', 'D4', 'RX2', 'TX2', 'D5', 'D18', 'D19', 'D21', 'RX0', 'TX0', 'D22', 'D23'];
const ESP_GPIO = { VP: 36, VN: 39, RX2: 16, TX2: 17, RX0: 3, TX0: 1 };
function espAt(name) {
  if (ESP_GPIO[name] != null) return { name, gpio: ESP_GPIO[name] };
  const m = /^D(\d+)$/.exec(name);
  return { name, gpio: m ? +m[1] : null };
}
function namedPin(boardId, header, index) {
  if (boardId === 'pico') return (header === 'top' ? PICO_TOP : PICO_BOT)[index];
  return espAt((header === 'top' ? ESP_TOP : ESP_BOT)[index]);
}

test('every leader runs from its label to the named header pin or physical component', () => {
  for (const id of ['pico', 'esp32']) {
    const board = Facts.get(id);
    const svg = Facts.diagram(id);
    const lines = [...svg.matchAll(/<line class="learn-leader" data-leader="([^"]+)" x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/g)];
    const anchored = board.spots.filter((s) => s.pinX != null);
    assert.equal(lines.length, anchored.length, id + ' line count');
    const spotAttrs = [...svg.matchAll(/data-spot="([^"]+)"/g)].map((m) => m[1]).sort();
    assert.deepEqual(spotAttrs, board.spots.map((s) => s.id).sort(), id + ' spot ids');
    for (const line of lines) {
      const spot = board.spots.find((s) => s.id === line[1]);
      const x1 = +line[2];
      const y1 = +line[3];
      const x2 = +line[4];
      const y2 = +line[5];
      const onEdge = y1 === spot.y || y1 === spot.y + spot.h || x1 === spot.x + spot.w;
      assert.equal(onEdge, true, id + ' ' + spot.id + ' start is not on the box edge');
      assert.ok(x1 >= spot.x && x1 <= spot.x + spot.w, id + ' ' + spot.id + ' start x');
      assert.ok(y1 >= spot.y && y1 <= spot.y + spot.h, id + ' ' + spot.id + ' start y');
      if (spot.at) {
        assert.deepEqual([x2, y2], spot.at);
        assert.ok(x2 > board.board.x && x2 < board.board.x + board.board.w && y2 > board.board.y && y2 < board.board.y + board.board.h);
        continue;
      }
      const at = spot.pointsAt || spot;
      const named = namedPin(id, at.header, at.index);
      assert.ok(named, id + ' ' + spot.id + ' index');
      const pinX = board.span.x0 + at.index * board.span.pitch;
      const pinY = at.header === 'top' ? board.span.topY : board.span.botY;
      assert.equal(x2, pinX, id + ' ' + spot.id + ' end x');
      assert.equal(y2, pinY, id + ' ' + spot.id + ' end y');
      if (at.pin != null) assert.equal(named.pin, at.pin, id + ' ' + spot.id + ' pin');
      if (at.gpio != null) assert.equal(named.gpio, at.gpio, id + ' ' + spot.id + ' gpio');
    }
    for (const spot of board.spots) {
      if (!spot.pointsAt) continue;
      const named = namedPin(id, spot.pointsAt.header, spot.pointsAt.index);
      if (spot.pointsAt.pin != null) assert.equal(named.pin, spot.pointsAt.pin, spot.id);
      if (spot.pointsAt.gpio != null) assert.equal(named.gpio, spot.pointsAt.gpio, spot.id);
    }
  }
  const i2c = Facts.get('pico').spots.find((s) => s.id === 'i2c');
  assert.equal(namedPin('pico', i2c.pointsAt.header, i2c.pointsAt.index).name, 'GP4');
});
