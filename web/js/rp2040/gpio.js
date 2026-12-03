/* RP2040 emulator: the pins. SIO (the processor's fast GPIO registers, the hardware divider, the
 * spinlocks), IO_BANK0 (what each pin is connected to, and pin interrupts), and PADS_BANK0 (pulls
 * and input enable).
 *
 * Written from the RP2040 datasheet (sections 2.3 SIO, 2.19 GPIO). No third-party emulator code.
 * A pin's output is a logic level with an output-enable; drive strength and slew are stored and
 * have no effect. The inter-core FIFO reports "nothing to read": the second core is a later stage. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const RP = root.RP2040 || (root.RP2040 = {});

  const PINS = 30, ALL = 0x3fffffff;
  const SIO = 0xd0000000, IO_BANK0 = 0x40014000, PADS_BANK0 = 0x4001c000;
  const FUNC_SIO = 5, FUNC_NULL = 31;
  const IRQ_IO_BANK0 = 13;
  const PAD_RESET = 0x56;               // input enabled, pull-down, Schmitt trigger: the reset state of a pad

  /** @param {any} bus @param {any} cpu */
  function createGpio(bus, cpu) {
    let out = 0, oe = 0;
    const ctrl = new Uint32Array(PINS).fill(FUNC_NULL), pads = new Uint32Array(PINS).fill(PAD_RESET);
    /** A level put on the pin from outside: 0, 1, or -1 when nothing drives it. */
    const external = new Int8Array(PINS).fill(-1);
    /** What another peripheral (UART, PWM...) drives on a pin it owns: level and output-enable by function number. @type {Map<number, (pin: number) => { level: number, oe: boolean } | null>} */
    const drivers = new Map();
    /** Latched edge events per pin: bit 2 falling, bit 3 rising. */
    const edges = new Uint8Array(PINS), inte = new Uint8Array(PINS), intf = new Uint8Array(PINS);
    const lastIn = new Uint8Array(PINS);
    /** @type {((pin: number) => void)[]} */ const watchers = [];
    const div = { dividend: 0, divisor: 0, quotient: 0, remainder: 0, signed: false, dirty: 0 };
    const spinlocks = new Uint8Array(32);

    /** What the chip is doing with a pin. @param {number} pin */
    function drive(pin) {
      const c = ctrl[pin], func = c & 31, pad = pads[pin];
      let level = 0, enabled = false;
      if (func === FUNC_SIO) { level = (out >>> pin) & 1; enabled = !!((oe >>> pin) & 1); }
      else { const d = drivers.get(func), got = d ? d(pin) : null; if (got) { level = got.level; enabled = got.oe; } }
      const outOver = (c >>> 8) & 3, oeOver = (c >>> 12) & 3;
      if (outOver === 1) level ^= 1; else if (outOver === 2) level = 0; else if (outOver === 3) level = 1;
      if (oeOver === 1) enabled = !enabled; else if (oeOver === 2) enabled = false; else if (oeOver === 3) enabled = true;
      if (pad & 0x80) enabled = false;                                      // output disable on the pad wins
      return { func: func, level: level, oe: enabled, pullUp: !!(pad & 8), pullDown: !!(pad & 4) };
    }
    /** The level the chip reads on a pin. @param {number} pin */
    function input(pin) {
      if (!(pads[pin] & 0x40)) return 0;                                    // input disabled
      const d = drive(pin);
      let level = external[pin] >= 0 ? external[pin] : d.oe ? d.level : d.pullUp ? 1 : 0;
      const inOver = (ctrl[pin] >>> 16) & 3;
      if (inOver === 1) level ^= 1; else if (inOver === 2) level = 0; else if (inOver === 3) level = 1;
      return level;
    }
    function inputs() { let v = 0; for (let p = 0; p < PINS; p++) v |= input(p) << p; return v >>> 0; }
    /** @param {number} pin */
    function status(pin) { const lvl = input(pin); return ((edges[pin] & 0xc) | (lvl ? 2 : 1)) & 0xf; }
    function updateIrq() {
      let on = false;
      for (let p = 0; p < PINS && !on; p++) if ((status(p) | intf[p]) & inte[p]) on = true;
      cpu.setIrq(IRQ_IO_BANK0, on);
    }
    /** Re-read a pin after anything that could change it, latch edges, and tell the watchers. @param {number} pin */
    function touch(pin) {
      const now = input(pin);
      if (now !== lastIn[pin]) { edges[pin] |= now ? 8 : 4; lastIn[pin] = now; }
      updateIrq();
      for (const w of watchers) w(pin);
    }
    /** @param {number} mask */
    function touchMask(mask) { for (let p = 0; p < PINS; p++) if (mask & (1 << p)) touch(p); }

    function divide() {
      const a = div.dividend, b = div.divisor;
      if (div.signed) {
        const x = a | 0, y = b | 0;
        if (y === 0) { div.quotient = (x >= 0 ? -1 : 1) >>> 0; div.remainder = a; }
        else if (x === -0x80000000 && y === -1) { div.quotient = 0x80000000; div.remainder = 0; }
        else { div.quotient = ((x / y) | 0) >>> 0; div.remainder = (x % y) >>> 0; }
      } else if (b === 0) { div.quotient = 0xffffffff; div.remainder = a; }
      else { div.quotient = Math.floor(a / b) >>> 0; div.remainder = (a % b) >>> 0; }
      div.dirty = 1;
    }

    bus.map(SIO, {
      read(/** @type {number} */ off) {
        if (off >= 0x100 && off < 0x180) { const n = (off - 0x100) >> 2; if (spinlocks[n]) return 0; spinlocks[n] = 1; return (1 << n) >>> 0; }   // a read claims the lock
        switch (off) {
          case 0x000: return 0;                                             // CPUID: this is core 0
          case 0x004: return inputs();
          case 0x008: return 0x02;                                          // the flash chip-select pin reads high: BOOTSEL is not pressed
          case 0x010: return out;
          case 0x020: return oe;
          case 0x050: return 0x02;                                          // inter-core FIFO: room to write, nothing to read
          case 0x05c: { let v = 0; for (let i = 0; i < 32; i++) if (spinlocks[i]) v |= 1 << i; return v >>> 0; }
          case 0x060: case 0x068: return div.dividend;
          case 0x064: case 0x06c: return div.divisor;
          case 0x070: div.dirty = 0; return div.quotient;                   // reading the quotient ends the calculation
          case 0x074: return div.remainder;
          case 0x078: return 1 | (div.dirty << 1);                          // always ready
          default: return 0;
        }
      },
      write(/** @type {number} */ off, /** @type {number} */ v) {
        if (off >= 0x100 && off < 0x180) { spinlocks[(off - 0x100) >> 2] = 0; return; }
        const before = out, beforeOe = oe;
        switch (off) {
          case 0x010: out = v & ALL; break;
          case 0x014: out |= v & ALL; break;
          case 0x018: out &= ~v; break;
          case 0x01c: out ^= v & ALL; break;
          case 0x020: oe = v & ALL; break;
          case 0x024: oe |= v & ALL; break;
          case 0x028: oe &= ~v; break;
          case 0x02c: oe ^= v & ALL; break;
          case 0x060: div.dividend = v; div.signed = false; divide(); return;
          case 0x064: div.divisor = v; div.signed = false; divide(); return;
          case 0x068: div.dividend = v; div.signed = true; divide(); return;
          case 0x06c: div.divisor = v; div.signed = true; divide(); return;
          case 0x070: div.quotient = v; div.dirty = 1; return;
          case 0x074: div.remainder = v; div.dirty = 1; return;
          default: return;
        }
        out >>>= 0; oe >>>= 0;
        const diff = (before ^ out) | (beforeOe ^ oe);
        if (diff) touchMask(diff);
      },
    });

    bus.map(IO_BANK0, {
      read(/** @type {number} */ off) {
        if (off < PINS * 8) {
          const pin = off >> 3;
          if (off & 4) return ctrl[pin];
          const d = drive(pin), lvl = input(pin);
          return ((d.level << 9) | ((d.oe ? 1 : 0) << 13) | (lvl << 17) | (lvl << 19)) >>> 0;   // STATUS: out to pad, oe to pad, in from pad
        }
        const group = (off >= 0x0f0 && off < 0x100) ? 0 : (off >= 0x100 && off < 0x110) ? 1 : (off >= 0x110 && off < 0x120) ? 2 : (off >= 0x120 && off < 0x130) ? 3 : -1;
        if (group < 0) return 0;
        const first = ((off & 0xf) >> 2) * 8;
        let v = 0;
        for (let i = 0; i < 8 && first + i < PINS; i++) {
          const p = first + i, st = status(p);
          v |= (group === 0 ? st : group === 1 ? inte[p] : group === 2 ? intf[p] : (st | intf[p]) & inte[p]) << (i * 4);
        }
        return v >>> 0;
      },
      write(/** @type {number} */ off, /** @type {number} */ v) {
        if (off < PINS * 8) { if (off & 4) { ctrl[off >> 3] = v; touch(off >> 3); } return; }
        const group = (off >= 0x0f0 && off < 0x100) ? 0 : (off >= 0x100 && off < 0x110) ? 1 : (off >= 0x110 && off < 0x120) ? 2 : -1;
        if (group < 0) return;
        const first = ((off & 0xf) >> 2) * 8;
        for (let i = 0; i < 8 && first + i < PINS; i++) {
          const bits = (v >>> (i * 4)) & 0xf, p = first + i;
          if (group === 0) edges[p] &= ~(bits & 0xc);                       // writing 1 clears a latched edge
          else if (group === 1) inte[p] = bits; else intf[p] = bits;
        }
        updateIrq();
      },
      // The raw interrupt register is write-1-to-clear, so an alias write names the bits to clear.
      alias(/** @type {number} */ off, /** @type {1 | 2 | 3} */ kind, /** @type {number} */ bits) {
        const self = /** @type {any} */ (this);
        if (off >= 0x0f0 && off < 0x100) { self.write(off, bits); return; }
        const old = self.read(off);
        self.write(off, (kind === 1 ? old ^ bits : kind === 2 ? old | bits : old & ~bits) >>> 0);
      },
    }, { atomic: true });

    bus.map(PADS_BANK0, {
      read: (/** @type {number} */ off) => (off === 0 ? 0 : (off >> 2) - 1 < PINS ? pads[(off >> 2) - 1] : 0),
      write: (/** @type {number} */ off, /** @type {number} */ v) => { const pin = (off >> 2) - 1; if (pin >= 0 && pin < PINS) { pads[pin] = v & 0xff; touch(pin); } },
    }, { atomic: true });

    return {
      PINS: PINS,
      /** Back to the power-on state. Levels put on pins from outside stay: the circuit has not changed. */
      reset() { out = 0; oe = 0; ctrl.fill(FUNC_NULL); pads.fill(PAD_RESET); edges.fill(0); inte.fill(0); intf.fill(0); spinlocks.fill(0); for (let p = 0; p < PINS; p++) { lastIn[p] = input(p); for (const w of watchers) w(p); } },
      /** What the chip is doing with a pin: its function, level, output-enable, and pulls. @param {number} pin */
      pin: drive,
      /** The level the chip reads on a pin. @param {number} pin */
      read: input,
      /** Put a level on a pin from outside, or -1 to let go of it. @param {number} pin @param {number} level */
      setInput(pin, level) { if (pin < 0 || pin >= PINS) return; external[pin] = level < 0 ? -1 : level ? 1 : 0; touch(pin); },
      /** Be told when a pin's drive or input may have changed. @param {(pin: number) => void} fn */
      watch(fn) { watchers.push(fn); },
      /** For another peripheral that drives pins through a pin function. @param {number} func @param {(pin: number) => { level: number, oe: boolean } | null} fn */
      driver(func, fn) { drivers.set(func, fn); },
      /** That peripheral's output changed. @param {number} mask */
      refresh: touchMask,
      /** Which pins are set to a function. @param {number} func */
      pinsFor(func) { const list = []; for (let p = 0; p < PINS; p++) if ((ctrl[p] & 31) === func) list.push(p); return list; },
    };
  }

  RP.createGpio = createGpio;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = RP;
})(typeof window !== 'undefined' ? window : globalThis);
