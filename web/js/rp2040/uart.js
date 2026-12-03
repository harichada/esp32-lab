/* RP2040 emulator: the two UARTs (ARM PL011).
 *
 * Written from the ARM PrimeCell UART (PL011) Technical Reference Manual and the RP2040 datasheet
 * (section 4.2). No third-party emulator code.
 * A byte written is handed to the host at once, and a byte from the host goes into the receive
 * FIFO. Baud rate, framing, parity and line errors are stored, not simulated: both ends are
 * assumed to agree. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const RP = root.RP2040 || (root.RP2040 = {});
  const FIFO = 32, FUNC_UART = 2;
  const INT_RX = 1 << 4, INT_TX = 1 << 5, INT_RT = 1 << 6;
  const ID = [0x11, 0x10, 0x34, 0x00, 0x0d, 0xf0, 0x05, 0xb1];

  /**
   * @param {any} bus @param {any} cpu @param {number} base @param {number} irq
   * @param {{ onTx?: (byte: number) => void }} [o]
   */
  function createUart(bus, cpu, base, irq, o) {
    const opt = o || {};
    /** @type {number[]} */ const rx = [];
    let ibrd = 0, fbrd = 0, lcr = 0, cr = 0x300, ifls = 0x12, imsc = 0, ris = INT_TX, dmacr = 0;
    /** The receive interrupt fires at this many bytes when the FIFO is on, or at one byte when it is off. */
    const rxLevel = () => (lcr & 0x10 ? [4, 8, 16, 24, 28][(ifls >>> 3) & 7] || 16 : 1);
    function update() {
      if (rx.length >= rxLevel()) ris |= INT_RX; else ris &= ~INT_RX;
      if (rx.length) ris |= INT_RT; else ris &= ~INT_RT;                    // waiting bytes time out at once: nothing is left sitting below the threshold
      cpu.setIrq(irq, !!(ris & imsc));
    }
    bus.map(base, {
      read(/** @type {number} */ off) {
        switch (off) {
          case 0x00: { const b = rx.length ? /** @type {number} */ (rx.shift()) : 0; update(); return b; }
          case 0x04: return 0;
          case 0x18: return 0x80 | (rx.length ? 0 : 0x10) | (rx.length >= FIFO ? 0x40 : 0);   // transmit empty; receive empty or full
          case 0x24: return ibrd;
          case 0x28: return fbrd;
          case 0x2c: return lcr;
          case 0x30: return cr;
          case 0x34: return ifls;
          case 0x38: return imsc;
          case 0x3c: return ris;
          case 0x40: return ris & imsc;
          case 0x48: return dmacr;
          default: return off >= 0xfe0 && off <= 0xffc ? ID[(off - 0xfe0) >> 2] : 0;
        }
      },
      write(/** @type {number} */ off, /** @type {number} */ v) {
        switch (off) {
          case 0x00: if ((cr & 0x101) === 0x101 && opt.onTx) opt.onTx(v & 0xff); ris |= INT_TX; update(); return;   // enabled, transmitter on
          case 0x24: ibrd = v & 0xffff; return;
          case 0x28: fbrd = v & 0x3f; return;
          case 0x2c: lcr = v & 0xff; update(); return;
          case 0x30: cr = v & 0xffff; return;
          case 0x34: ifls = v & 0x3f; update(); return;
          case 0x38: imsc = v & 0x7ff; update(); return;
          case 0x44: ris &= ~(v & ~(INT_RX | INT_RT)); update(); return;    // the receive flags follow the FIFO, not this register
          case 0x48: dmacr = v & 7; return;
          default: return;
        }
      },
    }, { atomic: true });
    return {
      FUNC: FUNC_UART,
      reset() { rx.length = 0; ibrd = fbrd = lcr = 0; cr = 0x300; ifls = 0x12; imsc = 0; ris = INT_TX; dmacr = 0; },
      /** A byte arrives on the receive pin. Returns false when it is lost: the FIFO is full, or the UART or its receiver is off. @param {number} byte */
      feed(byte) { if (rx.length >= FIFO || (cr & 0x201) !== 0x201) return false; rx.push(byte & 0xff); update(); return true; },
      /** The baud rate the program set, given the peripheral clock. @param {number} clkPeri hertz */
      baud: (clkPeri) => (ibrd || fbrd ? Math.round(clkPeri / (16 * (ibrd + fbrd / 64))) : 0),
      enabled: () => !!(cr & 1),
    };
  }

  RP.createUart = createUart;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = RP;
})(typeof window !== 'undefined' ? window : globalThis);
