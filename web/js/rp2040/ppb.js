/* RP2040 emulator: the processor's own registers at 0xE000E000 (the private peripheral bus).
 * SysTick, the interrupt controller (NVIC), and the system control block (SCB).
 *
 * Written from the ARMv6-M Architecture Reference Manual, chapter B3. No third-party emulator code.
 * The memory protection unit's registers are stored and read back; they protect nothing. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const RP = root.RP2040 || (root.RP2040 = {});
  const PPB_BASE = 0xe000e000;
  const CPUID_M0PLUS = 0x410cc601;      // ARM, Cortex-M0+, r0p1

  /**
   * @param {any} bus @param {any} cpu @param {any} clock
   * @param {{ referenceCycles?: () => number, onSystemReset?: () => void }} [o]
   *   referenceCycles: processor cycles per tick of SysTick's reference clock (1 microsecond on the RP2040)
   */
  function createPpb(bus, cpu, clock, o) {
    const opt = o || {}, EXC = cpu.EXC;
    // ---- SysTick: a 24-bit down counter ----
    let enable = 0, tickInt = 0, cpuClock = 0, countFlag = 0, reload = 0;
    /** The counter held `value` at cycle `since`; it has been counting from there. */
    let value = 0, since = 0, timer = 0;
    const mpu = new Uint32Array(8);
    let scr = 0;
    const div = () => (cpuClock ? 1 : Math.max(1, opt.referenceCycles ? opt.referenceCycles() : 1));
    function current() {
      if (!enable) return value;
      if (cpu.cycles < since) return 0;                       // between reaching zero and the tick that reloads
      const ticks = Math.floor((cpu.cycles - since) / div());
      return ticks >= value ? 0 : value - ticks;
    }
    function arm() {
      if (timer) { clock.cancel(timer); timer = 0; }
      if (!enable) return;
      if (value === 0) {
        if (reload === 0) return;                             // nothing to count
        value = reload; since = cpu.cycles + div();           // from zero, the next tick reloads
      }
      timer = clock.schedule(since + value * div(), (/** @type {number} */ now) => {
        timer = 0;
        countFlag = 1;
        if (tickInt) cpu.pend(EXC.SYSTICK);
        value = 0; since = now;
        arm();
      });
    }
    function settle() { value = current(); since = cpu.cycles; }

    /** @param {number} off */
    function read(off) {
      switch (off) {
        case 0x010: { const v = enable | (tickInt << 1) | (cpuClock << 2) | (countFlag << 16); countFlag = 0; return v; }
        case 0x014: return reload;
        case 0x018: return current();
        case 0x01c: return 0;                                 // no calibration value
        case 0x100: case 0x180: { let v = 0; for (let i = 0; i < 32; i++) if (cpu.isEnabled(EXC.IRQ0 + i)) v |= 1 << i; return v >>> 0; }
        case 0x200: case 0x280: { let v = 0; for (let i = 0; i < 32; i++) if (cpu.isPending(EXC.IRQ0 + i)) v |= 1 << i; return v >>> 0; }
        case 0xd00: return CPUID_M0PLUS;
        case 0xd04: {
          const next = cpu.highestPending();
          let v = cpu.ipsr | (next << 12);
          for (let i = 0; i < 32; i++) if (cpu.isPending(EXC.IRQ0 + i) && cpu.isEnabled(EXC.IRQ0 + i)) { v |= 1 << 22; break; }
          if (cpu.isPending(EXC.SYSTICK)) v |= 1 << 26;
          if (cpu.isPending(EXC.PENDSV)) v |= 1 << 28;
          if (cpu.isPending(EXC.NMI)) v |= 1 << 31;
          return v >>> 0;
        }
        case 0xd08: return cpu.vtor;
        case 0xd0c: return 0xfa050000;
        case 0xd10: return scr;
        case 0xd14: return 0x208;                             // stack aligned to 8 bytes, unaligned access traps
        case 0xd1c: return (cpu.priority(EXC.SVCALL) << 30) >>> 0;
        case 0xd20: return ((cpu.priority(EXC.SYSTICK) << 30) | (cpu.priority(EXC.PENDSV) << 22)) >>> 0;
        case 0xd24: return cpu.isPending(EXC.SVCALL) ? 1 << 15 : 0;
        case 0xd90: return 0x800;                             // eight MPU regions
        default:
          if (off >= 0x400 && off < 0x420) { let v = 0; for (let i = 0; i < 4; i++) v |= cpu.priority(EXC.IRQ0 + (off - 0x400) + i) << (i * 8 + 6); return v >>> 0; }
          if (off >= 0xd94 && off <= 0xda0) return mpu[(off - 0xd94) >> 2];
          return 0;
      }
    }
    /** @param {number} off @param {number} v */
    function write(off, v) {
      switch (off) {
        case 0x010:
          settle();
          enable = v & 1; tickInt = (v >>> 1) & 1; cpuClock = (v >>> 2) & 1;
          since = cpu.cycles; arm(); return;
        case 0x014: reload = v & 0xffffff; if (enable && !timer) { settle(); arm(); } return;
        case 0x018: value = 0; since = cpu.cycles; countFlag = 0; arm(); return;   // any write clears the counter
        case 0x100: for (let i = 0; i < 32; i++) if (v & (1 << i)) cpu.enable(EXC.IRQ0 + i, true); return;
        case 0x180: for (let i = 0; i < 32; i++) if (v & (1 << i)) cpu.enable(EXC.IRQ0 + i, false); return;
        case 0x200: for (let i = 0; i < 32; i++) if (v & (1 << i)) cpu.pend(EXC.IRQ0 + i); return;
        case 0x280: for (let i = 0; i < 32; i++) if (v & (1 << i)) cpu.unpend(EXC.IRQ0 + i); return;
        case 0xd04:
          if (v & (1 << 31)) cpu.pend(EXC.NMI);
          if (v & (1 << 28)) cpu.pend(EXC.PENDSV);
          if (v & (1 << 27)) cpu.unpend(EXC.PENDSV);
          if (v & (1 << 26)) cpu.pend(EXC.SYSTICK);
          if (v & (1 << 25)) cpu.unpend(EXC.SYSTICK);
          return;
        case 0xd08: cpu.vtor = v & 0xffffff00; return;
        case 0xd0c: if ((v >>> 16) === 0x05fa && (v & 4) && opt.onSystemReset) opt.onSystemReset(); return;
        case 0xd10: scr = v & 0x16; return;
        case 0xd1c: cpu.setPriority(EXC.SVCALL, v >>> 30); return;
        case 0xd20: cpu.setPriority(EXC.SYSTICK, v >>> 30); cpu.setPriority(EXC.PENDSV, (v >>> 22) & 3); return;
        default:
          if (off >= 0x400 && off < 0x420) { for (let i = 0; i < 4; i++) cpu.setPriority(EXC.IRQ0 + (off - 0x400) + i, (v >>> (i * 8 + 6)) & 3); return; }
          if (off >= 0xd94 && off <= 0xda0) mpu[(off - 0xd94) >> 2] = v;
      }
    }
    // The bus hands out 16 kB blocks, and this page starts 0x2000 into its block.
    const within = PPB_BASE & 0x3fff;
    bus.map(PPB_BASE, { read: (/** @type {number} */ off) => read(off - within), write: (/** @type {number} */ off, /** @type {number} */ v) => write(off - within, v) });
    return {
      reset() { if (timer) clock.cancel(timer); timer = 0; enable = tickInt = cpuClock = countFlag = reload = value = since = scr = 0; mpu.fill(0); },
    };
  }

  RP.createPpb = createPpb;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = RP;
})(typeof window !== 'undefined' ? window : globalThis);
