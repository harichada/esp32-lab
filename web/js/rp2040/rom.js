/* RP2040 emulator: our own boot ROM.
 *
 * The real chip has 16 kB of mask ROM. Programs built with the Pico SDK call routines in it: they
 * read two table addresses and a lookup routine's address from fixed places near the start of the
 * ROM, look a routine up by a two-letter code, and call it. Raspberry Pi's ROM is not used here.
 * This file lays out a ROM of our own with the same public interface (RP2040 datasheet section 2.8,
 * and the SDK's pico/bootrom.h), in which every routine is two instructions: a breakpoint that
 * hands the call to the emulator, and a return. What each routine does is written here in
 * JavaScript, from its documented behaviour. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const RP = root.RP2040 || (root.RP2040 = {});

  const MAGIC_AT = 0x10, FUNC_TABLE_PTR = 0x14, DATA_TABLE_PTR = 0x16, LOOKUP_PTR = 0x18;
  const ROM_VERSION = 3;                // the last RP2040 ROM revision (B2): programs skip their workarounds for older ones
  const STUBS_AT = 0x100, TABLES_AT = 0x600;
  const BKPT = 0xbe00, BX_LR = 0x4770;
  const FLASH_BASE = 0x10000000;
  const code = (/** @type {string} */ s) => s.charCodeAt(0) | (s.charCodeAt(1) << 8);

  /**
   * @typedef {(m: { cpu: any, bus: any, r: Uint32Array }) => void} Routine
   */

  /**
   * Build the ROM into the bus and take the processor's breakpoint hook.
   * @param {any} bus @param {any} cpu
   * @param {{ onUsbBoot?: () => void, onFlashWrite?: (offset: number, length: number) => void }} [o]
   */
  function installRom(bus, cpu, o) {
    const opt = o || {}, rom = /** @type {Uint8Array} */ (bus.rom), view = new DataView(rom.buffer);
    /** @type {Routine[]} */
    const routines = [];
    /** Add a routine and return the address a program calls. @param {Routine} fn */
    function stub(fn) {
      const id = routines.length;
      if (id > 0xff) throw new Error('rp2040: the ROM has room for 256 routines');
      routines.push(fn);
      const at = STUBS_AT + id * 4;
      view.setUint16(at, BKPT | id, true);
      view.setUint16(at + 2, BX_LR, true);
      return at | 1;                    // a Thumb address
    }
    const m = { cpu: cpu, bus: bus, r: /** @type {Uint32Array} */ (cpu.r) };

    // ---- bit counting and memory ----
    /** @type {Record<string, number>} */
    const funcs = {
      P3: stub((q) => { let v = q.r[0]; v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); q.r[0] = (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; }),
      R3: stub((q) => { let v = q.r[0], out = 0; for (let i = 0; i < 32; i++) { out = (out << 1) | (v & 1); v >>>= 1; } q.r[0] = out; }),
      L3: stub((q) => { q.r[0] = Math.clz32(q.r[0]); }),
      T3: stub((q) => { const v = q.r[0]; q.r[0] = v ? 31 - Math.clz32(v & -v) : 32; }),
      MS: stub((q) => { const at = q.r[0], c = q.r[1] & 0xff; for (let i = 0, n = q.r[2]; i < n; i++) q.bus.write8((at + i) >>> 0, c); }),
      MC: stub((q) => { const to = q.r[0], from = q.r[1]; for (let i = 0, n = q.r[2]; i < n; i++) q.bus.write8((to + i) >>> 0, q.bus.read8((from + i) >>> 0)); }),
    };
    funcs.S4 = funcs.MS;                // the word-aligned variants do the same job
    funcs.C4 = funcs.MC;

    // ---- flash: the emulator's flash is always readable, so entering and leaving XIP mode has nothing to do ----
    const nothing = stub(() => {});
    funcs.IF = nothing; funcs.EX = nothing; funcs.FC = nothing; funcs.CX = nothing;
    funcs.RE = stub((q) => {            // erase: (offset, bytes, block size, block command)
      const at = q.r[0], n = q.r[1], flash = /** @type {Uint8Array} */ (q.bus.flash);
      if (at + n <= flash.length) { flash.fill(0xff, at, at + n); if (opt.onFlashWrite) opt.onFlashWrite(at, n); }
    });
    funcs.RP = stub((q) => {            // program: (offset, data, bytes). Programming can only clear bits, as in the real part.
      const at = q.r[0], from = q.r[1], n = q.r[2], flash = /** @type {Uint8Array} */ (q.bus.flash);
      if (at + n > flash.length) return;
      for (let i = 0; i < n; i++) flash[at + i] &= q.bus.read8((from + i) >>> 0);
      if (opt.onFlashWrite) opt.onFlashWrite(at, n);
    });
    funcs.UB = stub(() => { if (opt.onUsbBoot) opt.onUsbBoot(); });

    /** @type {Record<string, number>} */
    const data = {};
    const text = 'ESP32 Circuit Lab RP2040 emulator ROM';
    const textAt = TABLES_AT + 0x300;
    for (let i = 0; i < text.length; i++) rom[textAt + i] = text.charCodeAt(i);
    data.CR = textAt;
    view.setUint32(textAt + 0x40, 0, true);
    data.GR = textAt + 0x40;

    /** Tables of 16-bit pairs (code, address), ended by a zero code. @param {number} at @param {Record<string, number>} entries */
    function table(at, entries) {
      let p = at;
      for (const key of Object.keys(entries)) { view.setUint16(p, code(key), true); view.setUint16(p + 2, entries[key], true); p += 4; }
      view.setUint16(p, 0, true);
      return p + 2;
    }
    /** The lookup routine: (table, code) -> address, or 0 when the table has no such entry. */
    const lookup = stub((q) => {
      let p = q.r[0];
      const want = q.r[1] & 0xffff;
      for (let guard = 0; guard < 256; guard++, p += 4) {
        const c = q.bus.read16(p);
        if (!c) break;
        if (c === want) { q.r[0] = q.bus.read16(p + 2); return; }
      }
      q.r[0] = 0;
    });

    const api = {
      /** Add routines and data entries before the tables are written. Used by the floating-point library. */
      stub: stub, funcs: funcs, data: data,
      /** Free ROM space for tables of 32-bit pointers. */
      scratch: TABLES_AT + 0x400,
      /** Write the header and both tables. Call once, after every routine is added. */
      finish() {
        rom[MAGIC_AT] = 0x4d; rom[MAGIC_AT + 1] = 0x75; rom[MAGIC_AT + 2] = 0x01; rom[MAGIC_AT + 3] = ROM_VERSION;   // 'M', 'u', 1, version
        const dataAt = table(TABLES_AT, funcs);
        table(dataAt, data);
        view.setUint16(FUNC_TABLE_PTR, TABLES_AT, true);
        view.setUint16(DATA_TABLE_PTR, dataAt, true);
        view.setUint16(LOOKUP_PTR, lookup, true);
      },
    };
    cpu.onBreak((/** @type {number} */ id) => {
      // Only a breakpoint inside the ROM is one of ours. One in the program is the program's own.
      if (cpu.r[15] - 2 >= 0x4000 || id >= routines.length) return false;
      routines[id](m);
      return true;
    });
    return api;
  }

  RP.installRom = installRom;
  RP.ROM = { VERSION: ROM_VERSION, FLASH_BASE: FLASH_BASE };
  if (typeof module !== 'undefined' && module && module.exports) module.exports = RP;
})(typeof window !== 'undefined' ? window : globalThis);
