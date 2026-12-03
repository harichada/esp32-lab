/* RP2040 emulator: the 64-bit microsecond timer and its four alarms.
 *
 * Written from the RP2040 datasheet (section 4.6). No third-party emulator code.
 * The count is derived from processor cycles and the system clock the program configured, so a
 * microsecond here is a microsecond of emulated time. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const RP = root.RP2040 || (root.RP2040 = {});
  const TIMER = 0x40054000, TWO32 = 4294967296;

  /** @param {any} bus @param {any} cpu @param {any} clock @param {() => number} cyclesPerMicro */
  function createTimer(bus, cpu, clock, cyclesPerMicro) {
    /** The timer read `base` microseconds at cycle `since`. */
    let base = 0, since = 0, rate = cyclesPerMicro(), paused = false;
    let latchedHigh = 0, pendingLow = 0;
    const alarm = new Uint32Array(4), handles = [0, 0, 0, 0];
    let armed = 0, intr = 0, inte = 0, intf = 0;

    const now = () => (paused ? base : base + Math.floor((cpu.cycles - since) / rate));
    function irqs() { const s = (intr | intf) & inte; for (let i = 0; i < 4; i++) cpu.setIrq(i, !!(s & (1 << i))); }
    /** @param {number} i */
    function schedule(i) {
      if (handles[i]) { clock.cancel(handles[i]); handles[i] = 0; }
      if (!(armed & (1 << i)) || paused) return;
      const t = now(), low = t % TWO32;
      // An alarm fires when the low word of the count equals it: that is up to 2^32 microseconds away.
      let wait = alarm[i] - low;
      if (wait <= 0) wait += TWO32;
      handles[i] = clock.schedule(since + (t - base + wait) * rate, () => {
        handles[i] = 0;
        armed &= ~(1 << i);
        intr |= 1 << i;
        irqs();
      });
    }
    function rescheduleAll() { for (let i = 0; i < 4; i++) schedule(i); }

    bus.map(TIMER, {
      read(/** @type {number} */ off) {
        switch (off) {
          case 0x08: return latchedHigh;                                    // TIMEHR: the high word as it was when TIMELR was read
          case 0x0c: { const t = now(); latchedHigh = Math.floor(t / TWO32) >>> 0; return (t % TWO32) >>> 0; }
          case 0x10: case 0x14: case 0x18: case 0x1c: return alarm[(off - 0x10) >> 2];
          case 0x20: return armed;
          case 0x24: return Math.floor(now() / TWO32) >>> 0;
          case 0x28: return (now() % TWO32) >>> 0;
          case 0x30: return paused ? 1 : 0;
          case 0x34: return intr;
          case 0x38: return inte;
          case 0x3c: return intf;
          case 0x40: return (intr | intf) & inte;
          default: return 0;
        }
      },
      write(/** @type {number} */ off, /** @type {number} */ v) {
        switch (off) {
          case 0x04: pendingLow = v; return;                                // TIMELW: held until the high word is written
          case 0x00: base = v * TWO32 + pendingLow; since = cpu.cycles; rescheduleAll(); return;
          case 0x10: case 0x14: case 0x18: case 0x1c: { const i = (off - 0x10) >> 2; alarm[i] = v; armed |= 1 << i; schedule(i); return; }
          case 0x20: armed &= ~v; rescheduleAll(); return;                  // writing 1 disarms
          case 0x30: { const t = now(); base = t; since = cpu.cycles; paused = !!(v & 1); rescheduleAll(); return; }
          case 0x34: intr &= ~v; irqs(); return;                            // writing 1 clears
          case 0x38: inte = v & 15; irqs(); return;
          case 0x3c: intf = v & 15; irqs(); return;
          default: return;
        }
      },
      // The program clears an alarm's interrupt through the CLEAR alias of a write-1-to-clear register.
      alias(/** @type {number} */ off, /** @type {1 | 2 | 3} */ kind, /** @type {number} */ bits) {
        const self = /** @type {any} */ (this);
        if (off === 0x34 || off === 0x20) { self.write(off, bits); return; }
        const old = self.read(off);
        self.write(off, (kind === 1 ? old ^ bits : kind === 2 ? old | bits : old & ~bits) >>> 0);
      },
    }, { atomic: true });

    return {
      reset() { for (let i = 0; i < 4; i++) { if (handles[i]) clock.cancel(handles[i]); handles[i] = 0; } base = 0; since = 0; rate = cyclesPerMicro(); paused = false; armed = intr = inte = intf = 0; alarm.fill(0); latchedHigh = pendingLow = 0; },
      /** Microseconds since the timer was started. */
      micros: now,
      /** The system clock changed: keep the count and carry on at the new rate. */
      clockChanged() { const t = now(); base = t; since = cpu.cycles; rate = cyclesPerMicro(); rescheduleAll(); },
    };
  }

  RP.createTimer = createTimer;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = RP;
})(typeof window !== 'undefined' ? window : globalThis);
