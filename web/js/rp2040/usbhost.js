/* RP2040 emulator: the computer at the other end of the USB cable.
 *
 * A board's USB serial port only works once a host has found the device, given it an address, read
 * what it is, and opened the port. This file is that host, as small as it can honestly be: it
 * resets the bus, runs the standard enumeration requests (USB 2.0 specification, chapter 9), looks
 * through the configuration for a CDC serial port (USB Communications Class 1.2, PSTN subclass),
 * opens it at 115200 baud with DTR raised, and then moves bytes both ways.
 *
 * It talks to the device one transaction at a time through usb.js. It is not a general USB host:
 * hubs, other device classes, string descriptors and suspend are left out. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const RP = root.RP2040 || (root.RP2040 = {});

  const FRAME_US = 1000;                // a full-speed frame
  const SOON_US = 40;                   // how long after the device hands over a buffer the host next speaks
  const DEBOUNCE_MS = 100, RESET_MS = 20, ADDRESS_SETTLE_MS = 2;    // USB 2.0: attach debounce, reset and recovery, SetAddress recovery
  const REQUEST_TIMEOUT_MS = 1000, MAX_ATTEMPTS = 3;
  const RETRY_MS = 3000;                // after giving up, how long before the host tries the device again
  const DEVICE_ADDRESS = 1;
  const TX_LIMIT = 65536;               // bytes waiting to go to the board; more than this is refused
  // Standard and class requests.
  const GET_DESCRIPTOR = 6, SET_ADDRESS = 5, SET_CONFIGURATION = 9, DESC_DEVICE = 1, DESC_CONFIG = 2, DESC_INTERFACE = 4, DESC_ENDPOINT = 5;
  const CDC_SET_LINE_CODING = 0x20, CDC_SET_CONTROL_LINE_STATE = 0x22, CLASS_CDC = 2, SUBCLASS_ACM = 2, CLASS_CDC_DATA = 10;
  const DTR_AND_RTS = 3, BAUD = 115200;
  const FULL_SPEED_BULK_MAX = 64;

  /**
   * @typedef {'unplugged' | 'waiting' | 'attached' | 'resetting' | 'enumerating' | 'ready' | 'no-serial' | 'failed'} HostState
   *   waiting: the cable is in but the program has not switched its USB on. no-serial: the device works but has no serial port.
   */

  /**
   * Find the serial port in a configuration descriptor. @param {Uint8Array} cfg
   * @returns {{ config: number, control: number, epIn: number, epOut: number, sizeIn: number, sizeOut: number } | null}
   */
  function findSerial(cfg) {
    if (cfg.length < 9 || cfg[1] !== DESC_CONFIG) return null;
    let control = -1, inData = false, epIn = 0, epOut = 0, sizeIn = 0, sizeOut = 0;
    for (let at = 0; at + 2 <= cfg.length;) {
      const len = cfg[at], type = cfg[at + 1];
      if (len < 2 || at + len > cfg.length) break;                          // a damaged descriptor: stop rather than read past it
      if (type === DESC_INTERFACE && len >= 9) {
        if (epIn && epOut) break;                                           // the first complete port is the one we open
        if (cfg[at + 5] === CLASS_CDC && cfg[at + 6] === SUBCLASS_ACM && control < 0) control = cfg[at + 2];
        inData = cfg[at + 5] === CLASS_CDC_DATA;
        if (inData) { epIn = epOut = 0; }
      } else if (type === DESC_ENDPOINT && len >= 7 && inData && (cfg[at + 3] & 3) === 2) {
        const size = cfg[at + 4] | (cfg[at + 5] << 8);
        if (cfg[at + 2] & 0x80) { epIn = cfg[at + 2] & 15; sizeIn = size; } else { epOut = cfg[at + 2] & 15; sizeOut = size; }
      }
      at += len;
    }
    // A full-speed bulk packet is at most 64 bytes. A device that claims more is not one this host can talk to.
    if (!epIn || !epOut || sizeOut < 1 || sizeOut > FULL_SPEED_BULK_MAX || sizeIn > FULL_SPEED_BULK_MAX) return null;
    return { config: cfg[5], control: control < 0 ? 0 : control, epIn: epIn, epOut: epOut, sizeIn: sizeIn, sizeOut: sizeOut };
  }

  /**
   * @param {any} usb from createUsb @param {any} cpu @param {any} clock @param {() => number} cyclesPerMicro
   * @param {{ onData?: (bytes: Uint8Array) => void, onState?: (state: HostState, reason: string) => void }} [o]
   */
  function createUsbHost(usb, cpu, clock, cyclesPerMicro, o) {
    const opt = o || {};
    /** @type {HostState} */ let state = 'unplugged';
    let reason = '', plugged = false, address = 0, frame = 0, wait = 0, attempts = 0, packet0 = 8;
    let tickHandle = 0, soonHandle = 0;
    /** @type {ReturnType<typeof findSerial>} */ let port = null;
    /** @type {{ setup: Uint8Array, out: Uint8Array | null, want: number, stage: 'setup' | 'in' | 'out' | 'status-in' | 'status-out', got: number[], sent: number, waited: number, what: string, then: (data: Uint8Array) => void } | null} */
    let request = null;
    /** Bytes waiting to be sent to the board, and how many from the front have gone. @type {number[]} */ let tx = [];
    let txSent = 0;
    const txWaiting = () => tx.length - txSent;
    function txClear() { tx = []; txSent = 0; }

    /** @param {HostState} s @param {string} [why] */
    function setState(s, why) {
      if (s === state && (why || '') === reason) return;
      state = s; reason = why || '';
      if (opt.onState) opt.onState(state, reason);
    }
    const after = (/** @type {number} */ micros) => cpu.cycles + Math.max(1, Math.round(micros * cyclesPerMicro()));
    function stopTimers() {
      if (tickHandle) { clock.cancel(tickHandle); tickHandle = 0; }
      if (soonHandle) { clock.cancel(soonHandle); soonHandle = 0; }
    }
    function startTicking() { if (!tickHandle) tickHandle = clock.schedule(after(FRAME_US), tick); }
    /** Speak again shortly: the device has just handed over a buffer, or there is more to move. */
    function soon() {
      if (soonHandle || state === 'unplugged' || state === 'waiting') return;
      soonHandle = clock.schedule(after(SOON_US), () => { soonHandle = 0; service(); });
    }

    // ---- control transfers on endpoint 0 ----
    /**
     * @param {string} what for the failure message @param {number} type bmRequestType @param {number} req @param {number} value @param {number} index
     * @param {number | Uint8Array} data a length to read, or the bytes to send @param {(data: Uint8Array) => void} then
     */
    function control(what, type, req, value, index, data, then) {
      const out = typeof data === 'number' ? null : data, want = typeof data === 'number' ? data : data.length;
      const setup = Uint8Array.of(type, req, value & 0xff, value >> 8, index & 0xff, index >> 8, want & 0xff, want >> 8);
      request = { setup: setup, out: out, want: want, stage: 'setup', got: [], sent: 0, waited: 0, what: what, then: then };
      soon();
    }
    /** @param {string} why */
    function fail(why) {
      request = null; port = null; address = 0;
      if (++attempts < MAX_ATTEMPTS) { wait = DEBOUNCE_MS; setState('attached', why); return; }   // a real host resets the port and tries again
      // Three failures in a row are reported, but a program that was only slow to start its USB still gets found:
      // the host comes back and starts over, as a computer does with a device that keeps dropping out.
      attempts = 0; wait = RETRY_MS;
      setState('failed', why);
    }
    function finish() {
      const r = /** @type {NonNullable<typeof request>} */ (request);
      request = null;
      r.then(Uint8Array.from(r.got));
    }
    /** One transaction of the request in hand. Returns true when something moved. */
    function stepRequest() {
      const r = request;
      if (!r) return false;
      if (r.stage === 'setup') {
        if (usb.setup(address, r.setup) !== 'ack') return false;
        r.stage = r.want === 0 ? 'status-in' : r.out ? 'out' : 'in';
        return true;
      }
      if (r.stage === 'in' || r.stage === 'status-in') {
        const res = usb.dataIn(address, 0);
        if (res.status === 'stall') { fail('The board refused the USB request “' + r.what + '”.'); return true; }
        if (res.status !== 'data') return false;
        if (r.stage === 'status-in') { finish(); return true; }
        for (let i = 0; i < res.data.length; i++) r.got.push(res.data[i]);
        if (res.data.length < packet0 || r.got.length >= r.want) r.stage = 'status-out';
        return true;
      }
      if (r.stage === 'out') {
        const chunk = /** @type {Uint8Array} */ (r.out).subarray(r.sent, r.sent + packet0), res = usb.dataOut(address, 0, chunk);
        if (res === 'stall') { fail('The board refused the USB request “' + r.what + '”.'); return true; }
        if (res !== 'ack') return false;
        r.sent += chunk.length;
        if (r.sent >= r.want) r.stage = 'status-in';
        return true;
      }
      const res = usb.dataOut(address, 0, new Uint8Array(0));              // status-out: an empty packet ends a read
      if (res === 'stall') { fail('The board refused the USB request “' + r.what + '”.'); return true; }
      if (res !== 'ack') return false;
      finish();
      return true;
    }

    // ---- enumeration: each step asks for one thing and names the next ----
    function enumerate() {
      setState('enumerating');
      address = 0; packet0 = 8; port = null;
      control('read the device descriptor', 0x80, GET_DESCRIPTOR, DESC_DEVICE << 8, 0, 8, (d) => {
        if (d.length < 8 || d[1] !== DESC_DEVICE || [8, 16, 32, 64].indexOf(d[7]) < 0) { fail('The board sent a device descriptor that makes no sense.'); return; }
        packet0 = d[7];
        control('set the address', 0x00, SET_ADDRESS, DEVICE_ADDRESS, 0, 0, () => {
          address = DEVICE_ADDRESS; wait = ADDRESS_SETTLE_MS + 1;   // counted in whole ticks, and the next tick may be close
                         // the device may take 2 ms to start answering at its new address
          control('read the configuration size', 0x80, GET_DESCRIPTOR, DESC_CONFIG << 8, 0, 9, (head) => {
            if (head.length < 9 || head[1] !== DESC_CONFIG) { fail('The board sent a configuration descriptor that makes no sense.'); return; }
            const total = head[2] | (head[3] << 8);
            control('read the configuration', 0x80, GET_DESCRIPTOR, DESC_CONFIG << 8, 0, total, (cfg) => {
              const found = findSerial(cfg);
              const config = cfg.length >= 9 ? cfg[5] : 1;
              control('choose the configuration', 0x00, SET_CONFIGURATION, config, 0, 0, () => {
                if (!found) { setState('no-serial', 'This program’s USB device has no serial port.'); return; }
                const coding = new Uint8Array(7);
                new DataView(coding.buffer).setUint32(0, BAUD, true);
                coding[6] = 8;                                              // one stop bit, no parity, eight data bits
                control('set the serial speed', 0x21, CDC_SET_LINE_CODING, 0, found.control, coding, () => {
                  control('open the serial port', 0x21, CDC_SET_CONTROL_LINE_STATE, DTR_AND_RTS, found.control, 0, () => {
                    port = found; attempts = 0;
                    setState('ready');
                    soon();
                  });
                });
              });
            });
          });
        });
      });
    }

    /** Move serial bytes: at most one packet each way per call. Returns true when something moved. */
    function stepSerial() {
      if (!port) return false;
      let moved = false;
      const res = usb.dataIn(address, port.epIn);
      if (res.status === 'data') { moved = true; if (res.data.length && opt.onData) opt.onData(res.data); }
      if (txWaiting()) {
        const n = Math.min(txWaiting(), port.sizeOut);
        if (usb.dataOut(address, port.epOut, Uint8Array.from(tx.slice(txSent, txSent + n))) === 'ack') {
          txSent += n; moved = true;
          if (txSent === tx.length) txClear();
        }
      }
      return moved;
    }
    function service() {
      if (wait > 0) return;
      const moved = state === 'enumerating' ? stepRequest() : state === 'ready' ? stepSerial() : false;
      // After a transaction the program has work to do before the next one can succeed. If it has more to say it hands over
      // another buffer, which calls soon(); this covers a host that still has bytes of its own to send.
      if (moved && (request || txWaiting())) soon();
    }

    /** Once a millisecond: the frame marker, the waits the specification asks for, and a retry of anything refused. */
    function tick() {
      tickHandle = 0;
      if (!plugged) return;
      if (!usb.pulledUp()) { request = null; port = null; setState('waiting'); return; }   // onPullup starts the clock again
      tickHandle = clock.schedule(after(FRAME_US), tick);
      if (wait > 0) wait--;
      if (state === 'attached' || state === 'failed') { if (wait === 0) { usb.busReset(); wait = RESET_MS; setState('resetting', reason); } return; }
      frame = (frame + 1) & 0x7ff;
      usb.sof(frame);
      if (state === 'resetting') { if (wait === 0) enumerate(); return; }
      if (request && ++request.waited > REQUEST_TIMEOUT_MS) { fail('The board did not answer the USB request “' + request.what + '”.'); return; }
      service();
    }

    const host = {
      /** The program switched its USB pull-up on or off. Called by the controller. @param {boolean} on */
      pullup(on) {
        if (!plugged) return;
        request = null; port = null; address = 0;
        if (!on) { setState('waiting'); return; }
        attempts = 0; wait = DEBOUNCE_MS;
        setState('attached');
        startTicking();
      },
      /** The program handed the controller a buffer. Called by the controller. */
      armed: soon,
      /** Plug the cable in or pull it out. @param {boolean} on */
      plug(on) {
        if (plugged === !!on) return;
        plugged = !!on;
        usb.attach(plugged);
        request = null; port = null; address = 0; txClear();
        if (!plugged) { stopTimers(); setState('unplugged'); return; }
        setState('waiting');
        if (usb.pulledUp()) host.pullup(true);
      },
      /** Send bytes to the board's serial port. Returns false when the port is not open or too much is already waiting. @param {Uint8Array | number[]} bytes */
      write(bytes) {
        if (state !== 'ready' || txWaiting() + bytes.length > TX_LIMIT) return false;
        for (let i = 0; i < bytes.length; i++) tx.push(bytes[i] & 0xff);
        soon();
        return true;
      },
      state: () => state,
      reason: () => reason,
      /** The chip was reset, which also emptied the clock. The cable stays in; the device will connect again when its program does. */
      reset() {
        tickHandle = 0; soonHandle = 0;
        request = null; port = null; address = 0; txClear(); wait = 0; frame = 0; attempts = 0;
        setState(plugged ? 'waiting' : 'unplugged');
      },
    };
    return host;
  }

  RP.createUsbHost = createUsbHost;
  RP.usbFindSerial = findSerial;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = RP;
})(typeof window !== 'undefined' ? window : globalThis);
