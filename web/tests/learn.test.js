// Lessons, quiz, and compare stay out of the page unless their flag is on.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Facts = require('../js/boardfacts.js');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');

test('the page writes nothing unless a learn flag is on', () => {
  assert.match(html, /if \(!lessons && !quiz && !compare\) return/);
  assert.equal(html.split('src="js/boardfacts.js').length, 2);
  assert.equal(html.split('src="js/lessons.js').length, 2);
  assert.equal(html.split('src="js/quiz.js').length, 2);
  assert.equal(html.split('src="js/compare.js').length, 2);
  assert.match(html, /if \(lessons\) document\.write\('<script src="js\/lessons\.js\?v=1"/);
  assert.match(html, /if \(quiz\) document\.write\('<script src="js\/quiz\.js\?v=1"/);
  assert.match(html, /if \(compare\) document\.write\('<script src="js\/compare\.js\?v=1"/);
  assert.match(html, /js\/boards\.js\?v=5/);
});

test('every quiz answer is a spot on that board, and the facts cover both boards', () => {
  const fields = ['MCU', 'Cores', 'Clock', 'Flash', 'RAM', 'GPIO', 'ADC', 'PWM', 'Wireless', 'Logic level', 'Typical price'];
  for (const id of ['esp32', 'pico']) {
    const board = Facts.get(id);
    assert.equal(Facts.quizOk(id), true, id);
    assert.ok(board.quiz.length >= 6, id);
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
