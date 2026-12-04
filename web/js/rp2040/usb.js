/* RP2040 emulator: the USB controller, in device mode.
 *
 * Written from the RP2040 datasheet (section 4.1, USB) and the register and shared-memory layouts in
 * the Pico SDK's public headers (hardware/regs/usb.h, hardware/structs/usb_dpram.h). No third-party
 * emulator code.
 *
 * The controller and the program share 4 kB of memory. The program describes each endpoint there
 * and hands buffers to the controller by setting AVAILABLE in a buffer's control word. The other
 * end of the cable is whoever calls setup(), dataIn() and dataOut() here: one call is one USB
 * transaction, answered the way the controller would answer it on the wire (data, ACK, NAK, STALL,
 * or nothing at all). Bit timing, CRCs and line states are not modelled: a transaction either
 * happens whole or does not happen.
 *
 * Not built: host mode, isochronous endpoints, suspend and resume, and data-toggle checking. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const RP = root.RP2040 || (root.RP2040 = {});

  const DPRAM_BASE = 0x50100000, USB_BASE = 0x50110000, IRQ_USB = 5, DPRAM_SIZE = 4096;
  // Shared memory layout.
  const EP_CTRL_AT = 0x08, BUF_CTRL_AT = 0x80, EP0_BUFFER = 0x100, SECOND_BUFFER = 64;
  const EP_ENABLE = 0x80000000, EP_DOUBLE = 0x40000000, EP_INT_PER_BUFFER = 0x20000000, EP_INT_PER_PAIR = 0x10000000;
  const BUF_FULL = 0x8000, BUF_LAST = 0x4000, BUF_PID = 0x2000, BUF_SEL = 0x1000, BUF_STALL = 0x0800, BUF_AVAIL = 0x0400, BUF_LEN = 0x03ff;
  // Registers.
  const ADDR_ENDP = 0x00, MAIN_CTRL = 0x40, SOF_RD = 0x48, SIE_CTRL = 0x4c, SIE_STATUS = 0x50, BUFF_STATUS = 0x58, SHOULD_HANDLE = 0x5c,
    EP_ABORT = 0x60, EP_ABORT_DONE = 0x64, EP_STALL_ARM = 0x68, MUXING = 0x74, PWR = 0x78, INTR = 0x8c, INTE = 0x90, INTF = 0x94, INTS = 0x98;
  const MAIN_EN = 1, MAIN_HOST = 2;
  const SIE_PULLUP = 0x00010000, SIE_EP0_DOUBLE = 0x40000000, SIE_EP0_INT_1BUF = 0x20000000, SIE_EP0_INT_2BUF = 0x10000000;
  const ST_VBUS = 1, ST_LINE_J = 1 << 2, ST_SUSPENDED = 1 << 4, ST_RESUME = 1 << 11, ST_CONNECTED = 1 << 16, ST_SETUP_REC = 1 << 17,
    ST_TRANS_COMPLETE = 1 << 18, ST_BUS_RESET = 1 << 19, ST_RX_OVERFLOW = 1 << 26;
  /** The bits of SIE_STATUS a program clears by writing 1 to them. */
  const ST_EVENTS = 0xff0e0810 | ST_CONNECTED;
  const PWR_VBUS_FORCED = 0x0c;         // VBUS_DETECT with its override enabled: the program says the cable is in
  const INT_TRANS_COMPLETE = 1 << 3, INT_BUFF_STATUS = 1 << 4, INT_BUS_RESET = 1 << 12, INT_CONN_DIS = 1 << 13, INT_SUSPEND = 1 << 14,
    INT_RESUME = 1 << 15, INT_RX_OVERFLOW = 1 << 7, INT_SETUP_REQ = 1 << 16, INT_SOF = 1 << 17, INT_ABORT_DONE = 1 << 18;

  /**
   * @typedef {{ status: 'data', data: Uint8Array, pid: number } | { status: 'nak' | 'stall' | 'none' }} InResult
   *   'none': the controller did not answer (not enabled, another address, or an endpoint that is not open).
   */

  /**
   * @param {any} bus @param {any} cpu
   * @param {{ onPullup?: (on: boolean) => void, onArmed?: () => void }} [o]
   *   onPullup: the program connected to or disconnected from the bus. onArmed: the program handed over a buffer.
   */
  function createUsb(bus, cpu, o) {
    const opt = o || {};
    const mem = new Uint8Array(DPRAM_SIZE), view = new DataView(mem.buffer);
    let addrEndp = 0, mainCtrl = 0, sieCtrl = 0, events = 0, buffStatus = 0, shouldHandle = 0, abort = 0, abortDone = 0, stallArm = 0;
    let muxing = 0, pwr = 0, inte = 0, intf = 0, frame = 0, sofSeen = false, connChanged = false, attached = false;
    /** Which of an endpoint's two buffers is next, for double-buffered endpoints. Index: endpoint * 2, plus 1 for OUT. */
    const next = new Uint8Array(32);

    const pulledUp = () => !!(sieCtrl & SIE_PULLUP) && (mainCtrl & (MAIN_EN | MAIN_HOST)) === MAIN_EN;
    const connected = () => attached && pulledUp();
    function raw() {
      return (sofSeen ? INT_SOF : 0) | (events & ST_SETUP_REC ? INT_SETUP_REQ : 0) | (events & ST_RESUME ? INT_RESUME : 0) |
        (events & ST_SUSPENDED ? INT_SUSPEND : 0) | (connChanged ? INT_CONN_DIS : 0) | (events & ST_BUS_RESET ? INT_BUS_RESET : 0) |
        (buffStatus ? INT_BUFF_STATUS : 0) | (events & ST_RX_OVERFLOW ? INT_RX_OVERFLOW : 0) | (events & ST_TRANS_COMPLETE ? INT_TRANS_COMPLETE : 0) | (abortDone ? INT_ABORT_DONE : 0);
    }
    const pending = () => ((raw() & inte) | intf) >>> 0;
    function irq() { cpu.setIrq(IRQ_USB, pending() !== 0); }
    function status() {
      const vbus = attached || (pwr & PWR_VBUS_FORCED) === PWR_VBUS_FORCED;
      return (events | (vbus ? ST_VBUS : 0) | (connected() ? ST_CONNECTED | ST_LINE_J : 0)) >>> 0;
    }

    // ---- endpoints ----
    /** @param {number} ep @param {boolean} isIn */
    const epCtrl = (ep, isIn) => view.getUint32(EP_CTRL_AT + (ep - 1) * 8 + (isIn ? 0 : 4), true);
    /** @param {number} ep @param {boolean} isIn */
    const bufCtrlAt = (ep, isIn) => BUF_CTRL_AT + ep * 8 + (isIn ? 0 : 4);
    /**
     * The buffer the controller would use for the next transaction on an endpoint, or null when the endpoint is not open.
     * @param {number} ep @param {boolean} isIn
     */
    function pick(ep, isIn) {
      if (ep < 0 || ep > 15) return null;
      let double = false, interrupts = 0, at = EP0_BUFFER;
      if (ep === 0) {
        double = !!(sieCtrl & SIE_EP0_DOUBLE);
        interrupts = (sieCtrl & SIE_EP0_INT_1BUF ? 1 : 0) | (sieCtrl & SIE_EP0_INT_2BUF ? 2 : 0);
      } else {
        const c = epCtrl(ep, isIn);
        if (!(c & EP_ENABLE)) return null;
        double = !!(c & EP_DOUBLE);
        interrupts = (c & EP_INT_PER_BUFFER ? 1 : 0) | (c & EP_INT_PER_PAIR ? 2 : 0);
        at = c & 0xffc0 & (DPRAM_SIZE - 1);
      }
      const index = ep * 2 + (isIn ? 0 : 1), half = double ? next[index] : 0, ctrlAt = bufCtrlAt(ep, isIn) + half * 2;
      return { index: index, half: half, double: double, interrupts: interrupts, ctrlAt: ctrlAt, ctrl: view.getUint16(ctrlAt, true), data: at + half * SECOND_BUFFER };
    }
    /** A buffer was used: tell the program, and move on to the other buffer of a pair. @param {NonNullable<ReturnType<typeof pick>>} b @param {number} ctrl */
    function done(b, ctrl) {
      view.setUint16(b.ctrlAt, ctrl & ~BUF_SEL, true);
      const bit = (1 << b.index) >>> 0;
      if ((b.interrupts & 1) || ((b.interrupts & 2) && b.half === 1)) {
        buffStatus = (buffStatus | bit) >>> 0;
        shouldHandle = (b.half ? shouldHandle | bit : shouldHandle & ~bit) >>> 0;
      }
      if (b.double) next[b.index] ^= 1;
      if (ctrl & BUF_LAST) events |= ST_TRANS_COMPLETE;
      irq();
    }
    /** @param {number} address */
    const listening = (address) => connected() && (addrEndp & 0x7f) === (address & 0x7f);

    bus.mapRam(DPRAM_BASE, mem, (/** @type {number} */ off) => {
      if (off < BUF_CTRL_AT || off >= EP0_BUFFER) return;
      const word = off & ~3, ctrl = view.getUint32(word, true);
      // SEL on the first buffer's control word starts the pair again from the first buffer.
      if (ctrl & BUF_SEL) next[(word - BUF_CTRL_AT) >> 2] = 0;
      if ((ctrl & (BUF_AVAIL | (BUF_AVAIL << 16))) && opt.onArmed) opt.onArmed();
    });

    /** @param {number} off */
    function read(off) {
      switch (off) {
        case ADDR_ENDP: return addrEndp;
        case MAIN_CTRL: return mainCtrl;
        case SOF_RD: sofSeen = false; irq(); return frame;                  // reading the frame number acknowledges the start-of-frame interrupt
        case SIE_CTRL: return sieCtrl;
        case SIE_STATUS: return status();
        case BUFF_STATUS: return buffStatus;
        case SHOULD_HANDLE: return shouldHandle;
        case EP_ABORT: return abort;
        case EP_ABORT_DONE: return abortDone;
        case EP_STALL_ARM: return stallArm;
        case MUXING: return muxing;
        case PWR: return pwr;
        case INTR: return raw();
        case INTE: return inte;
        case INTF: return intf;
        case INTS: return pending();
        default: return 0;
      }
    }
    /** Clear write-1-to-clear bits. @param {number} off @param {number} bits */
    function clear(off, bits) {
      if (off === SIE_STATUS) { events &= ~(bits & ST_EVENTS); if (bits & ST_CONNECTED) connChanged = false; }
      else if (off === BUFF_STATUS) buffStatus = (buffStatus & ~bits) >>> 0;
      else abortDone = (abortDone & ~bits) >>> 0;
      irq();
    }
    /** @param {number} off @param {number} v */
    function write(off, v) {
      switch (off) {
        case ADDR_ENDP: addrEndp = v & 0x000f007f; return;
        case MAIN_CTRL: case SIE_CTRL: {
          const was = pulledUp();
          if (off === MAIN_CTRL) mainCtrl = v & 0x80000003; else sieCtrl = v >>> 0;
          if (pulledUp() !== was) { connChanged = true; irq(); if (opt.onPullup) opt.onPullup(!was); }
          return;
        }
        case SIE_STATUS: case BUFF_STATUS: case EP_ABORT_DONE: clear(off, v); return;
        // Nothing is ever half-way through a transaction here, so an abort is complete as soon as it is asked for.
        // While an endpoint's bit stays set it answers NAK to everything (EP_ABORT in the SDK's usb.h).
        case EP_ABORT: abort = v >>> 0; abortDone = (abortDone | v) >>> 0; irq(); return;
        case EP_STALL_ARM: stallArm = v & 3; return;
        case MUXING: muxing = v & 15; return;
        case PWR: pwr = v & 0x3f; return;
        case INTE: inte = v & 0x000fffff; irq(); return;
        case INTF: intf = v & 0x000fffff; irq(); return;
        default: return;
      }
    }
    bus.map(USB_BASE, {
      read: read, write: write,
      alias(/** @type {number} */ off, /** @type {1 | 2 | 3} */ kind, /** @type {number} */ bits) {
        // The program acknowledges events through the CLEAR alias. On a write-1-to-clear register that clears the bits named.
        if (off === SIE_STATUS || off === BUFF_STATUS || off === EP_ABORT_DONE) { if (kind === 3) clear(off, bits); return; }
        const old = off === SOF_RD ? frame : read(off);
        write(off, (kind === 1 ? old ^ bits : kind === 2 ? old | bits : old & ~bits) >>> 0);
      },
    }, { atomic: true });

    return {
      IRQ: IRQ_USB,
      /** Plug the cable in or pull it out. @param {boolean} on */
      attach(on) { if (attached !== !!on) { attached = !!on; connChanged = true; irq(); } },
      /** True when the program has enabled the controller as a device and switched its pull-up on. */
      pulledUp: pulledUp,
      /** The host holds the bus in reset. The controller forgets its address; the program is told. */
      busReset() { if (!connected()) return; addrEndp = 0; events |= ST_BUS_RESET; irq(); },
      /** A start-of-frame packet, one each millisecond. @param {number} n the frame number */
      sof(n) { if (!connected()) return; frame = n & 0x7ff; sofSeen = true; irq(); },
      /**
       * A SETUP transaction. A device may not refuse one. @param {number} address @param {Uint8Array} packet eight bytes
       * @returns {'ack' | 'none'}
       */
      setup(address, packet) {
        if (!listening(address) || packet.length !== 8) return 'none';
        mem.set(packet, 0);
        events |= ST_SETUP_REC;
        stallArm = 0;                   // a SETUP ends any stall on endpoint 0 (datasheet, EP_STALL_ARM)
        irq();
        return 'ack';
      },
      /** An IN transaction: the host asks the endpoint for data. @param {number} address @param {number} ep @returns {InResult} */
      dataIn(address, ep) {
        const b = listening(address) ? pick(ep, true) : null;
        if (!b) return { status: 'none' };
        if (abort & (1 << b.index)) return { status: 'nak' };                // an aborted endpoint refuses everything until the program lets go
        if ((b.ctrl & BUF_STALL) && (ep !== 0 || (stallArm & 1))) return { status: 'stall' };
        if (!(b.ctrl & BUF_AVAIL) || !(b.ctrl & BUF_FULL)) return { status: 'nak' };
        const len = Math.min(b.ctrl & BUF_LEN, DPRAM_SIZE - b.data);
        const data = mem.slice(b.data, b.data + len);
        done(b, b.ctrl & ~(BUF_AVAIL | BUF_FULL));
        return { status: 'data', data: data, pid: b.ctrl & BUF_PID ? 1 : 0 };
      },
      /**
       * An OUT transaction: the host sends the endpoint data. @param {number} address @param {number} ep @param {Uint8Array} data
       * @returns {'ack' | 'nak' | 'stall' | 'none'}
       */
      dataOut(address, ep, data) {
        const b = listening(address) ? pick(ep, false) : null;
        if (!b) return 'none';
        if (abort & (1 << b.index)) return 'nak';
        if ((b.ctrl & BUF_STALL) && (ep !== 0 || (stallArm & 2))) return 'stall';
        if (!(b.ctrl & BUF_AVAIL) || (b.ctrl & BUF_FULL)) return 'nak';
        if (data.length > (b.ctrl & BUF_LEN) || b.data + data.length > DPRAM_SIZE) { events |= ST_RX_OVERFLOW; irq(); return 'none'; }
        mem.set(data, b.data);
        done(b, (b.ctrl & ~(BUF_AVAIL | BUF_LEN)) | BUF_FULL | data.length);
        return 'ack';
      },
      /** The chip was reset. The cable stays as it was. */
      reset() {
        const was = pulledUp();
        mem.fill(0); next.fill(0);
        addrEndp = mainCtrl = sieCtrl = events = buffStatus = shouldHandle = abort = abortDone = stallArm = muxing = pwr = inte = intf = frame = 0;
        sofSeen = false; connChanged = false;
        irq();
        if (was && opt.onPullup) opt.onPullup(false);
      },
    };
  }

  RP.createUsb = createUsb;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = RP;
})(typeof window !== 'undefined' ? window : globalThis);
