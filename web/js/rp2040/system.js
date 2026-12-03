/* RP2040 emulator: the chip's housekeeping blocks. Resets, clocks, the crystal and ring oscillators,
 * both PLLs, the watchdog and its tick generator, the power-on state machine, the regulator, chip
 * identity, and the flash interface's control registers.
 *
 * Written from the RP2040 datasheet (sections 2.14-2.19, 4.7). No third-party emulator code.
 * What matters to a program is that these blocks report "ready" when hardware would, and that the
 * system clock frequency follows what the program configured, because every timer depends on it.
 * Oscillators start instantly here. Power draw, brown-out, and clock glitching are not modelled. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const RP = root.RP2040 || (root.RP2040 = {});

  const XOSC_HZ = 12000000, ROSC_HZ = 6500000, USB_PLL_DEFAULT_HZ = 48000000;
  const RESETS_MASK = 0x01ffffff;
  const CHIP_ID = 0x20002927;           // RP2040, revision B2
  const B = { SYSINFO: 0x40000000, SYSCFG: 0x40004000, CLOCKS: 0x40008000, RESETS: 0x4000c000, PSM: 0x40010000, XOSC: 0x40024000, PLL_SYS: 0x40028000, PLL_USB: 0x4002c000,
    BUSCTRL: 0x40030000, WATCHDOG: 0x40058000, RTC: 0x4005c000, ROSC: 0x40060000, VREG: 0x40064000, TBMAN: 0x4006c000 };

  /** Registers that only remember what was written. @param {number} words @param {Record<number, number>} [fixed] offsets that always read a set value */
  function store(words, fixed) {
    const reg = new Uint32Array(words);
    return {
      reg: reg,
      read: (/** @type {number} */ off) => (fixed && fixed[off] !== undefined ? fixed[off] : reg[off >> 2] || 0),
      write: (/** @type {number} */ off, /** @type {number} */ v) => { if ((off >> 2) < words) reg[off >> 2] = v; },
    };
  }

  /**
   * @param {any} bus @param {any} cpu @param {any} clock
   * @param {{ onReset?: (why: string) => void, onClockChange?: () => void }} [o]
   */
  function createSystem(bus, cpu, clock, o) {
    const opt = o || {}, atomic = { atomic: true };

    // ---- PLLs ----
    /** @param {number} base */
    function pll(base) {
      const s = store(4);
      const init = () => { s.reg[0] = 1; s.reg[1] = 0x2d; s.reg[2] = 0; s.reg[3] = 0x77000; };   // reset values: REFDIV 1, powered down, both post-dividers 7
      init();
      bus.map(base, { read: (/** @type {number} */ off) => (off === 0 ? (s.reg[0] | 0x80000000) >>> 0 : s.read(off)), write: (/** @type {number} */ off, /** @type {number} */ v) => { s.write(off, v); changed(); } }, atomic);
      return {
        reg: s.reg, init: init,
        hz() {
          const refdiv = s.reg[0] & 0x3f || 1, fb = s.reg[2] & 0xfff, pd1 = (s.reg[3] >>> 16) & 7 || 1, pd2 = (s.reg[3] >>> 12) & 7 || 1;
          return fb ? (XOSC_HZ / refdiv) * fb / (pd1 * pd2) : 0;
        },
      };
    }
    const pllSys = pll(B.PLL_SYS), pllUsb = pll(B.PLL_USB);

    // ---- clocks ----
    const clk = store(0x32);
    const clkInit = () => { clk.reg.fill(0); for (const off of [0x04, 0x10, 0x1c, 0x28, 0x34, 0x40, 0x58, 0x64, 0x70]) clk.reg[off >> 2] = 0x100; };   // every divider resets to 1.0
    clkInit();
    let sysHz = ROSC_HZ;
    /** @param {number} off */
    const divider = (off) => { const d = clk.reg[off >> 2]; return (d >>> 8) + (d & 0xff) / 256 || 65536; };
    function refHz() { const src = clk.reg[0x30 >> 2] & 3; return (src === 2 ? XOSC_HZ : ROSC_HZ) / divider(0x34); }
    function computeSys() {
      const ctrl = clk.reg[0x3c >> 2];
      if (!(ctrl & 1)) return refHz() / divider(0x40);
      const aux = (ctrl >>> 5) & 7;
      const hz = aux === 0 ? pllSys.hz() : aux === 1 ? (pllUsb.hz() || USB_PLL_DEFAULT_HZ) : aux === 2 ? ROSC_HZ : XOSC_HZ;
      return (hz || ROSC_HZ) / divider(0x40);
    }
    function changed() {
      const hz = computeSys();
      if (hz === sysHz || !(hz > 0)) return;
      sysHz = hz;
      if (opt.onClockChange) opt.onClockChange();
    }
    bus.map(B.CLOCKS, {
      read(/** @type {number} */ off) {
        if (off === 0x38) return 1 << (clk.reg[0x30 >> 2] & 3);             // CLK_REF_SELECTED: one bit per source
        if (off === 0x44) return 1 << (clk.reg[0x3c >> 2] & 1);             // CLK_SYS_SELECTED
        if (off < 0x78 && off % 12 === 8) return 1;                         // the other clocks have one source each
        if (off === 0x98) return 0x10;                                      // frequency counter: done
        if (off === 0x9c) return Math.round(sysHz / 1000) << 5;             // its result, in kHz with five fraction bits
        if (off === 0xb0 || off === 0xb4) return 0xffffffff;                // every clock gate is open
        return clk.read(off);
      },
      write(/** @type {number} */ off, /** @type {number} */ v) { clk.write(off, v); changed(); },
    }, atomic);

    // ---- resets: a block comes out of reset the moment its bit is cleared ----
    let resets = RESETS_MASK;
    bus.map(B.RESETS, {
      read: (/** @type {number} */ off) => (off === 0 ? resets : off === 8 ? (~resets & RESETS_MASK) >>> 0 : 0),
      write: (/** @type {number} */ off, /** @type {number} */ v) => { if (off === 0) resets = v & RESETS_MASK; },
    }, atomic);

    // ---- oscillators: always running and stable ----
    const xosc = store(8, { 0x04: 0x80001000 });
    bus.map(B.XOSC, xosc, atomic);
    const rosc = store(9);
    bus.map(B.ROSC, { read: (/** @type {number} */ off) => (off === 0x18 ? 0x80001000 : off === 0x1c ? (Math.random() < 0.5 ? 1 : 0) : rosc.read(off)), write: rosc.write }, atomic);

    // ---- watchdog ----
    const wd = store(12);
    let wdTimer = 0, wdDeadline = 0;
    const cyclesPerMicro = () => sysHz / 1e6;
    function wdArm() {
      if (wdTimer) { clock.cancel(wdTimer); wdTimer = 0; }
      if (!(wd.reg[0] & 0x40000000)) return;
      // The counter is loaded in microseconds and, on this chip, counts down two per tick.
      wdDeadline = cpu.cycles + ((wd.reg[1] & 0xffffff) / 2) * cyclesPerMicro();
      wdTimer = clock.schedule(wdDeadline, () => { wdTimer = 0; wd.reg[2] = 1; if (opt.onReset) opt.onReset('watchdog'); });
    }
    bus.map(B.WATCHDOG, {
      read(/** @type {number} */ off) {
        if (off === 0) { const left = wdTimer ? Math.max(0, Math.round((wdDeadline - cpu.cycles) / cyclesPerMicro() * 2)) : 0; return ((wd.reg[0] & 0xff000000) | (left & 0xffffff)) >>> 0; }
        if (off === 0x2c) return (wd.reg[11] & 0x3ff) | (wd.reg[11] & 0x200 ? 0x400 : 0);   // TICK: running when enabled
        return wd.read(off);
      },
      write(/** @type {number} */ off, /** @type {number} */ v) {
        if (off === 0) {
          wd.reg[0] = v & 0x7f000000;
          if (v & 0x80000000) { wd.reg[2] = 2; if (opt.onReset) opt.onReset('watchdog-trigger'); return; }
          wdArm(); return;
        }
        if (off === 8) return;                                              // REASON is read-only
        wd.write(off, v);
        if (off === 4) wdArm();
      },
    }, atomic);

    // ---- small fixed blocks ----
    bus.map(B.PSM, store(4, { 0x0c: 0x1ffff }), atomic);                    // every power domain is up
    bus.map(B.VREG, store(3, { 0x00: 0x10b1, 0x04: 0x91 }), atomic);        // 1.10 V, regulation good
    bus.map(B.SYSINFO, store(17, { 0x00: CHIP_ID, 0x04: 2 }), atomic);      // an ASIC, not an FPGA
    bus.map(B.TBMAN, store(1, { 0x00: 1 }), atomic);
    bus.map(B.SYSCFG, store(8), atomic);
    bus.map(B.BUSCTRL, store(11), atomic);
    // The real-time clock is not built: it does not keep time. It does report "running" once enabled,
    // because a program that sets the date waits for that.
    const rtc = store(12);
    bus.map(B.RTC, { read: (/** @type {number} */ off) => (off === 0x0c ? (rtc.reg[3] & ~2) | ((rtc.reg[3] & 1) << 1) : rtc.read(off)), write: rtc.write }, atomic);

    return {
      /** The system clock the program has configured, in hertz. */
      sysHz: () => sysHz,
      cyclesPerMicro: cyclesPerMicro,
      /**
       * Reset the chip's housekeeping. Clocks fall back to the ring oscillator and every block is held in
       * reset again. After a watchdog or software restart the watchdog's reason and scratch registers
       * survive; at power-on they are cleared too. @param {boolean} powerOn
       */
      reset(powerOn) {
        resets = RESETS_MASK;
        if (wdTimer) clock.cancel(wdTimer);
        wdTimer = 0; wd.reg[0] = 0; wd.reg[1] = 0; wd.reg[11] = 0;
        if (powerOn) wd.reg.fill(0);
        clkInit(); pllSys.init(); pllUsb.init(); xosc.reg.fill(0); rosc.reg.fill(0); rtc.reg.fill(0);
        sysHz = ROSC_HZ;
      },
      resetsHeld: () => resets,
    };
  }

  RP.createSystem = createSystem;
  RP.BLOCKS = B;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = RP;
})(typeof window !== 'undefined' ? window : globalThis);
