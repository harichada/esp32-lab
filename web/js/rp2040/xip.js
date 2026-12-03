/* RP2040 emulator: the path to the flash chip. The SSI controller, the flash pins, and the XIP
 * cache control.
 *
 * Written from the RP2040 datasheet (section 4.10) and the Winbond W25Q16JV datasheet (the Pico's
 * flash part). No third-party emulator code.
 * Program code is read straight from the emulator's flash array, so the controller's only job is
 * the serial conversations a program holds with the chip directly: asking for its identity, its
 * unique number, and its status. Erase and program go through the ROM routines, not through here. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const RP = root.RP2040 || (root.RP2040 = {});
  const XIP_CTRL = 0x14000000, XIP_SSI = 0x18000000, IO_QSPI = 0x40018000, PADS_QSPI = 0x40020000;
  const SS_CTRL = 0x0c;                 // the chip-select pin's control register
  const JEDEC = [0xef, 0x40, 0x15];     // Winbond, W25Q, 16 Mbit
  const UNIQUE = [0xe6, 0x61, 0x4c, 0x77, 0x5b, 0x32, 0x10, 0x01];   // this emulated board's serial number

  /** @param {any} bus */
  function createXip(bus) {
    const ssi = new Uint32Array(64), qio = new Uint32Array(16), qpad = new Uint32Array(8), ctrl = new Uint32Array(8);
    /** @type {number[]} */ const rx = [];
    let command = -1, index = 0;
    /** The flash chip's answer to the next byte clocked in. @param {number} byte */
    function exchange(byte) {
      if (command < 0) { command = byte; index = 0; return 0xff; }
      const i = index++;
      switch (command) {
        case 0x9f: return JEDEC[i] === undefined ? 0xff : JEDEC[i];
        case 0x4b: return i < 4 ? 0xff : UNIQUE[(i - 4) % 8];              // four dummy bytes, then the 64-bit number
        case 0x05: return 0x00;                                             // status 1: not busy, not write-enabled
        case 0x35: return 0x02;                                             // status 2: quad mode on
        case 0x90: case 0xab: return i < 3 ? 0xff : (i & 1 ? 0x14 : 0xef);
        default: return 0xff;
      }
    }
    bus.map(XIP_SSI, {
      read(/** @type {number} */ off) {
        if (off === 0x28) return 0x06 | (rx.length ? 0x08 : 0);             // transmit empty and not full; receive not empty
        if (off === 0x20) return 0;                                         // transmit FIFO level
        if (off === 0x24) return rx.length;
        if (off === 0x60) return rx.length ? /** @type {number} */ (rx.shift()) : 0;
        return ssi[off >> 2] || 0;
      },
      write(/** @type {number} */ off, /** @type {number} */ v) {
        if (off === 0x60) { if (rx.length < 16) rx.push(exchange(v & 0xff)); return; }
        ssi[off >> 2] = v;
      },
    });
    bus.map(IO_QSPI, {
      read: (/** @type {number} */ off) => qio[off >> 2] || 0,
      write(/** @type {number} */ off, /** @type {number} */ v) {
        qio[off >> 2] = v;
        // Chip-select forced high ends the conversation with the flash chip; the next byte is a new command.
        if (off === SS_CTRL && ((v >>> 8) & 3) !== 2) { command = -1; rx.length = 0; }
      },
    }, { atomic: true });
    bus.map(PADS_QSPI, { read: (/** @type {number} */ off) => qpad[off >> 2] || 0, write: (/** @type {number} */ off, /** @type {number} */ v) => { qpad[off >> 2] = v; } }, { atomic: true });
    bus.map(XIP_CTRL, { read: (/** @type {number} */ off) => (off === 8 ? 0x03 : ctrl[off >> 2] || 0), write: (/** @type {number} */ off, /** @type {number} */ v) => { ctrl[off >> 2] = v; } }, { atomic: true });
    return {
      reset() { ssi.fill(0); qio.fill(0); qpad.fill(0); ctrl.fill(0); rx.length = 0; command = -1; index = 0; },
      UNIQUE_ID: UNIQUE,
    };
  }

  RP.createXip = createXip;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = RP;
})(typeof window !== 'undefined' ? window : globalThis);
