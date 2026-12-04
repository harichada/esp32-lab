/* RP2040 emulator: the event clock and the memory bus.
 *
 * Written from the RP2040 datasheet (section 2.2, address map; section 2.1.2, atomic register
 * access) and the ARMv6-M Architecture Reference Manual. No third-party emulator code.
 *
 * Time is counted in processor clock cycles. Peripherals schedule callbacks on the clock, and the
 * processor runs up to the next one. Memory is flash (XIP), SRAM, and registers; a peripheral
 * registers a handler for its 16 kB block. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const RP = root.RP2040 || (root.RP2040 = {});

  const ROM_BASE = 0x00000000, ROM_SIZE = 0x4000;
  const FLASH_BASE = 0x10000000;
  const XIP_WINDOW = 0x04000000;        // 0x10000000-0x13ffffff is flash and its mirrors; the XIP control blocks sit above it
  const SRAM_BASE = 0x20000000, SRAM_SIZE = 0x42000;      // 264 kB: four 64 kB banks and two 4 kB banks
  /** Thrown for an access to an address with nothing behind it, or one that is not aligned. The processor turns it into a HardFault. */
  const BUS_FAULT = { fault: 'bus' };

  /** A queue of callbacks ordered by the cycle they are due. */
  function createClock() {
    /** @type {{ at: number, fn: (now: number) => void, id: number }[]} */
    const queue = [];
    let seq = 1;
    const clock = {
      /** The cycle the earliest callback is due, or Infinity. */
      next: Infinity,
      /** @param {number} at cycle @param {(now: number) => void} fn @returns {number} a handle for cancel() */
      schedule(at, fn) {
        if (!(at >= 0)) throw new Error('rp2040: a clock callback needs a cycle to run at');   // NaN would jam the queue
        const ev = { at: at, fn: fn, id: seq++ };
        let i = queue.length;
        while (i > 0 && queue[i - 1].at > at) i--;
        queue.splice(i, 0, ev);
        clock.next = queue[0].at;
        return ev.id;
      },
      /** @param {number} id */
      cancel(id) {
        const i = queue.findIndex((q) => q.id === id);
        if (i >= 0) queue.splice(i, 1);
        clock.next = queue.length ? queue[0].at : Infinity;
      },
      /** Run every callback due at or before now. A callback may schedule more. @param {number} now */
      fire(now) {
        // A callback that keeps scheduling itself for "now" would never let this finish. That is a bug in a peripheral, so say so.
        let guard = 0;
        while (queue.length && queue[0].at <= now) {
          if (++guard > 100000) throw new Error('rp2040: a clock callback keeps rescheduling itself at the same cycle');
          const ev = /** @type {{ at: number, fn: (now: number) => void, id: number }} */ (queue.shift());
          clock.next = queue.length ? queue[0].at : Infinity;
          ev.fn(now);
        }
        clock.next = queue.length ? queue[0].at : Infinity;
      },
      pending: () => queue.length,
      reset() { queue.length = 0; clock.next = Infinity; },
    };
    return clock;
  }

  /**
   * @typedef {{ read: (offset: number) => number, write: (offset: number, value: number) => void, peek?: (offset: number) => number,
   *             alias?: (offset: number, kind: 1 | 2 | 3, bits: number) => void }} Handler
   *   alias: for a block whose registers are not plain storage (write-1-to-clear flags, FIFOs). It is handed the
   *   XOR (1), SET (2) or CLEAR (3) write as it arrived, so it can apply it to the right bits itself.
   */

  /** @param {{ flashSize?: number }} [o] */
  function createBus(o) {
    const flashSize = (o && o.flashSize) || 2 * 1024 * 1024;
    const rom = new Uint8Array(ROM_SIZE), flash = new Uint8Array(flashSize).fill(0xff), sram = new Uint8Array(SRAM_SIZE);
    const rom16 = new Uint16Array(rom.buffer), rom32 = new Uint32Array(rom.buffer);
    const flash16 = new Uint16Array(flash.buffer), flash32 = new Uint32Array(flash.buffer);
    const sram16 = new Uint16Array(sram.buffer), sram32 = new Uint32Array(sram.buffer);
    /** Peripheral blocks by address >>> 14. @type {Map<number, Handler>} */
    const blocks = new Map();
    /** Blocks whose registers have the XOR / SET / CLEAR aliases at +0x1000, +0x2000, +0x3000. @type {Set<number>} */
    const atomic = new Set();

    /**
     * Blocks that are memory, not registers: bytes keep their own places, and a write of any width changes only
     * the bytes it names. The USB controller's shared memory is one. @type {Map<number, { mem: Uint8Array, view: DataView, mask: number, onWrite?: (offset: number, width: number) => void }>}
     */
    const rams = new Map();

    /** @param {number} addr @returns {number} */
    function periphRead(addr) {
      const ram = rams.get(addr >>> 14);
      if (ram) return ram.view.getUint32(addr & ram.mask & ~3, true);
      const h = blocks.get(addr >>> 14);
      if (!h) throw BUS_FAULT;
      return h.read(atomic.has(addr >>> 14) ? addr & 0xffc : addr & 0x3ffc) >>> 0;
    }
    /** A write to a memory block. @param {number} addr @param {number} value @param {1 | 2 | 4} width @returns {boolean} true when the address was memory */
    function ramWrite(addr, value, width) {
      const ram = rams.get(addr >>> 14);
      if (!ram) return false;
      const off = addr & ram.mask;
      if (width === 4) ram.view.setUint32(off, value, true); else if (width === 2) ram.view.setUint16(off, value, true); else ram.mem[off] = value;
      if (ram.onWrite) ram.onWrite(off, width);
      return true;
    }
    /** @param {number} addr @param {number} value */
    function periphWrite(addr, value) {
      const key = addr >>> 14, h = blocks.get(key);
      if (!h) throw BUS_FAULT;
      if (!atomic.has(key)) { h.write(addr & 0x3ffc, value >>> 0); return; }
      const off = addr & 0xffc, alias = (addr >>> 12) & 3;
      if (alias === 0) { h.write(off, value >>> 0); return; }
      if (h.alias) { h.alias(off, /** @type {1 | 2 | 3} */ (alias), value >>> 0); return; }
      // The aliases read the register without the side effects a bus read would have.
      const old = (h.peek ? h.peek(off) : h.read(off)) >>> 0;
      h.write(off, (alias === 1 ? old ^ value : alias === 2 ? old | value : old & ~value) >>> 0);
    }

    const bus = {
      rom: rom, flash: flash, sram: sram,
      /**
       * Attach a peripheral's 16 kB block. @param {number} base @param {Handler} handler
       * @param {{ atomic?: boolean }} [opt] atomic: the block has the XOR / SET / CLEAR register aliases
       */
      map(base, handler, opt) {
        blocks.set(base >>> 14, handler);
        if (opt && opt.atomic) atomic.add(base >>> 14);
      },
      /**
       * Attach a block of memory in the 0x5... region (its size a power of two, up to 16 kB). onWrite is told the
       * offset and width of each write, after it has landed.
       * @param {number} base @param {Uint8Array} mem @param {(offset: number, width: number) => void} [onWrite]
       */
      mapRam(base, mem, onWrite) {
        if (base >>> 28 !== 5 || (base & 0x3fff) || mem.length > 0x4000 || (mem.length & (mem.length - 1))) throw new Error('rp2040: a memory block must start a 16 kB block in the 0x5 region and be a power of two in size');
        rams.set(base >>> 14, { mem: mem, view: new DataView(mem.buffer, mem.byteOffset, mem.byteLength), mask: mem.length - 1, onWrite: onWrite });
      },
      /** @param {number} addr @returns {number} */
      read32(addr) {
        if (addr & 3) throw BUS_FAULT;
        const top = addr >>> 28;
        if (top === 2) { const i = addr - SRAM_BASE; if (i < SRAM_SIZE) return sram32[i >>> 2]; throw BUS_FAULT; }
        if (top === 1) { const i = addr - FLASH_BASE; if (i < flashSize) return flash32[i >>> 2]; if (i < XIP_WINDOW) throw BUS_FAULT; return periphRead(addr); }
        if (top === 0) { if (addr < ROM_SIZE) return rom32[addr >>> 2]; throw BUS_FAULT; }
        return periphRead(addr);
      },
      /** @param {number} addr @returns {number} */
      read16(addr) {
        if (addr & 1) throw BUS_FAULT;
        const top = addr >>> 28;
        if (top === 2) { const i = addr - SRAM_BASE; if (i < SRAM_SIZE) return sram16[i >>> 1]; throw BUS_FAULT; }
        if (top === 1) { const i = addr - FLASH_BASE; if (i < flashSize) return flash16[i >>> 1]; if (i < XIP_WINDOW) throw BUS_FAULT; return (periphRead(addr & ~3) >>> ((addr & 2) * 8)) & 0xffff; }
        if (top === 0) { if (addr < ROM_SIZE) return rom16[addr >>> 1]; throw BUS_FAULT; }
        return (periphRead(addr & ~3) >>> ((addr & 2) * 8)) & 0xffff;
      },
      /** @param {number} addr @returns {number} */
      read8(addr) {
        const top = addr >>> 28;
        if (top === 2) { const i = addr - SRAM_BASE; if (i < SRAM_SIZE) return sram[i]; throw BUS_FAULT; }
        if (top === 1) { const i = addr - FLASH_BASE; if (i < flashSize) return flash[i]; if (i < XIP_WINDOW) throw BUS_FAULT; return (periphRead(addr & ~3) >>> ((addr & 3) * 8)) & 0xff; }
        if (top === 0) { if (addr < ROM_SIZE) return rom[addr]; throw BUS_FAULT; }
        return (periphRead(addr & ~3) >>> ((addr & 3) * 8)) & 0xff;
      },
      /** @param {number} addr @param {number} value */
      write32(addr, value) {
        if (addr & 3) throw BUS_FAULT;
        const top = addr >>> 28;
        if (top === 2) { const i = addr - SRAM_BASE; if (i < SRAM_SIZE) { sram32[i >>> 2] = value; return; } throw BUS_FAULT; }
        // A write to the ROM is accepted and does nothing. The Pico SDK's USB driver depends on it: endpoint 0 has no
        // control register, so the driver holds a null pointer for it and still writes through that pointer.
        if (top === 0 && addr < ROM_SIZE) return;
        if (top === 0 || (top === 1 && addr - FLASH_BASE < XIP_WINDOW)) throw BUS_FAULT;   // the rest of that region is empty; XIP flash is read-only to the program
        if (top === 5 && ramWrite(addr, value, 4)) return;
        periphWrite(addr, value);
      },
      /** @param {number} addr @param {number} value */
      write16(addr, value) {
        if (addr & 1) throw BUS_FAULT;
        const top = addr >>> 28;
        if (top === 2) { const i = addr - SRAM_BASE; if (i < SRAM_SIZE) { sram16[i >>> 1] = value; return; } throw BUS_FAULT; }
        if (top === 0 && addr < ROM_SIZE) return;
        if (top === 0 || (top === 1 && addr - FLASH_BASE < XIP_WINDOW)) throw BUS_FAULT;
        if (top === 5 && ramWrite(addr, value & 0xffff, 2)) return;
        // A narrow write to a register reaches it as the value repeated across the word (datasheet 2.1.4).
        const v = value & 0xffff;
        periphWrite(addr & ~3, (v | (v << 16)) >>> 0);
      },
      /** @param {number} addr @param {number} value */
      write8(addr, value) {
        const top = addr >>> 28;
        if (top === 2) { const i = addr - SRAM_BASE; if (i < SRAM_SIZE) { sram[i] = value; return; } throw BUS_FAULT; }
        if (top === 0 && addr < ROM_SIZE) return;
        if (top === 0 || (top === 1 && addr - FLASH_BASE < XIP_WINDOW)) throw BUS_FAULT;
        if (top === 5 && ramWrite(addr, value & 0xff, 1)) return;
        const v = value & 0xff;
        periphWrite(addr & ~3, (v | (v << 8) | (v << 16) | (v << 24)) >>> 0);
      },
      /** Copy a firmware image into flash, as a programmer would. @param {Uint8Array} image @param {number} [offset] */
      loadFlash(image, offset) {
        const at = offset || 0;
        if (at + image.length > flashSize) throw new Error('rp2040: the image is larger than the flash');
        flash.set(image, at);
      },
      reset() { sram.fill(0); },
    };
    return bus;
  }

  RP.createClock = createClock;
  RP.createBus = createBus;
  RP.BUS_FAULT = BUS_FAULT;
  RP.MEMORY = { ROM_BASE: ROM_BASE, ROM_SIZE: ROM_SIZE, FLASH_BASE: FLASH_BASE, SRAM_BASE: SRAM_BASE, SRAM_SIZE: SRAM_SIZE };
  if (typeof module !== 'undefined' && module && module.exports) module.exports = RP;
})(typeof window !== 'undefined' ? window : globalThis);
