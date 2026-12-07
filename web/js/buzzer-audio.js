/* Opt-in playback of the solved active-buzzer state; device volume is not calibrated SPL. */
(function (root) {
  class BuzzerAudio {
    constructor() {
      this.context = null;
      this.voices = new Map();
      this.onVisibility = () => { if (root.document.hidden) this.stop(); };
      if (root.document) root.document.addEventListener('visibilitychange', this.onVisibility);
    }
    async unlock() {
      const Context = root.AudioContext || root.webkitAudioContext;
      if (!Context) throw new Error('Buzzer sound is unavailable in this browser.');
      if (!this.context) this.context = new Context();
      if (this.context.state === 'suspended') await this.context.resume();
      if (this.context.state !== 'running') throw new Error('Buzzer sound is blocked. Allow audio for this page, then enable sound again.');
    }
    sync(sim, running) {
      if (!running || !this.context || this.context.state !== 'running' || (root.document && root.document.hidden)) { this.stop(); return; }
      const parts = sim.project.parts.filter(p => p.type === 'buzzer' && p.props.audible === true);
      const seen = new Set(parts.map(p => p.id)), now = this.context.currentTime;
      for (const [id, voice] of this.voices) if (!seen.has(id)) { voice.oscillator.stop(); voice.oscillator.disconnect(); voice.gain.disconnect(); this.voices.delete(id); }
      for (const p of parts) {
        const state = sim.partState(p);
        let voice = this.voices.get(p.id);
        if (!voice && state.on) {
          const oscillator = this.context.createOscillator(), gain = this.context.createGain();
          oscillator.type = 'square'; gain.gain.value = 0;
          oscillator.connect(gain); gain.connect(this.context.destination); oscillator.start();
          voice = { oscillator, gain }; this.voices.set(p.id, voice);
        }
        if (!voice) continue;
        const frequency = root.Parts.physicalNumber(p, 'frequency', 2000, 100, 8000);
        const volume = root.Parts.physicalNumber(p, 'volume', 25, 0, 100) / 100;
        voice.oscillator.frequency.setTargetAtTime(frequency, now, 0.005);
        voice.gain.gain.setTargetAtTime(state.on ? 0.08 * volume / Math.max(1, parts.length) : 0, now, 0.005);
      }
    }
    stop() {
      for (const voice of this.voices.values()) { voice.gain.gain.value = 0; voice.oscillator.stop(); voice.oscillator.disconnect(); voice.gain.disconnect(); }
      this.voices.clear();
    }
    dispose() {
      this.stop();
      if (root.document) root.document.removeEventListener('visibilitychange', this.onVisibility);
      return this.context ? this.context.close() : Promise.resolve();
    }
  }
  root.BuzzerAudio = BuzzerAudio;
  if (typeof module !== 'undefined' && module.exports) module.exports = BuzzerAudio;
})(typeof window !== 'undefined' ? window : globalThis);
