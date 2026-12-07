const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/parts.js');
const BuzzerAudio = require('../js/buzzer-audio.js');

function installAudio(t) {
  const previous = globalThis.AudioContext;
  const oscillators = [];
  const param = () => ({ value: 0, calls: [], setTargetAtTime(...args) { this.calls.push(args); } });
  class Context {
    constructor() { this.state = 'suspended'; this.currentTime = 1; this.destination = {}; }
    async resume() { this.state = 'running'; }
    createOscillator() {
      const oscillator = { frequency: param(), connect() {}, disconnect() { this.disconnected = true; }, start() { this.started = true; }, stop() { this.stopped = true; } };
      oscillators.push(oscillator); return oscillator;
    }
    createGain() { return { gain: param(), connect() {}, disconnect() {} }; }
    async close() { this.state = 'closed'; }
  }
  globalThis.AudioContext = Context;
  t.after(() => { if (previous === undefined) delete globalThis.AudioContext; else globalThis.AudioContext = previous; });
  return oscillators;
}

test('buzzer audio is opt-in, follows solved state and frequency, and stops without leaking voices', async t => {
  const oscillators = installAudio(t), audio = new BuzzerAudio();
  const part = { id: 'BZ', type: 'buzzer', props: { audible: false, frequency: 2300, volume: 25 } };
  const state = { on: true }, sim = { project: { parts: [part] }, partState: () => state };
  audio.sync(sim, true); assert.equal(audio.context, null, 'rendering does not unlock audio');
  await audio.unlock(); audio.sync(sim, true); assert.equal(audio.voices.size, 0, 'unchecked playback remains silent');
  part.props.audible = true; audio.sync(sim, true);
  const voice = audio.voices.get('BZ');
  assert.equal(oscillators.length, 1); assert.equal(voice.oscillator.frequency.calls.at(-1)[0], 2300);
  assert.equal(voice.gain.gain.calls.at(-1)[0], 0.02);
  part.props.frequency = 3500;
  for (let i = 0; i < 20; i++) audio.sync(sim, true);
  assert.equal(voice.oscillator.frequency.calls.at(-1)[0], 3500); assert.equal(oscillators.length, 1);
  state.on = false; audio.sync(sim, true); assert.equal(voice.gain.gain.calls.at(-1)[0], 0);
  audio.sync(sim, false); assert.equal(audio.voices.size, 0);
  assert.equal(voice.oscillator.stopped, true); assert.equal(voice.oscillator.disconnected, true);
  await audio.dispose();
});

test('removing a buzzer releases its oscillator and multiple buzzers share a bounded playback level', async t => {
  installAudio(t);
  const audio = new BuzzerAudio(); await audio.unlock();
  const parts = ['A', 'B'].map(id => ({ id, type: 'buzzer', props: { audible: true, frequency: 2000, volume: 100 } }));
  const sim = { project: { parts }, partState: () => ({ on: true }) };
  audio.sync(sim, true);
  assert.equal([...audio.voices.values()].reduce((sum, voice) => sum + voice.gain.gain.calls.at(-1)[0], 0), 0.08);
  const old = audio.voices.get('A');
  sim.project.parts = [parts[1]]; audio.sync(sim, true);
  assert.equal(audio.voices.size, 1); assert.equal(old.oscillator.stopped, true);
  await audio.dispose();
});

test('unsupported or blocked audio is reported to the caller instead of pretending to play', async t => {
  installAudio(t);
  delete globalThis.AudioContext;
  await assert.rejects(new BuzzerAudio().unlock(), /unavailable/);
  globalThis.AudioContext = class { constructor() { this.state = 'suspended'; } async resume() { throw new Error('Audio permission denied'); } };
  await assert.rejects(new BuzzerAudio().unlock(), /Audio permission denied/);
});
