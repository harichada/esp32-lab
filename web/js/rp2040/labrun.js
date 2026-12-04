/* RP2040 emulator in the lab: build a Pico sketch on the server, then run its firmware on the
 * emulated chip with its pins joined to the circuit and its serial ports joined to the monitor.
 *
 * The runner has the same shape as the JavaScript sketch runtime (running, now, runUntil, stop), so
 * the lab's main loop drives either one. Each frame it runs the chip in one-millisecond steps,
 * hands the chip's pin drive to the circuit solver, lets the solver move on, and gives the chip
 * back the levels the solver found. A program that keeps the processor busy cannot always be
 * emulated in real time: the frame's time budget ends the step early and emulated time simply
 * runs slower than the wall clock, for the chip and the circuit together. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const RP = root.RP2040 || (root.RP2040 = {});

  const STEP_S = 0.001;                 // how often the chip and the circuit exchange pin states
  const FRAME_BUDGET_MS = 12;           // wall-clock time one animation frame may spend emulating
  const HEADER_PINS = 29, LED_PIN = 25;
  const SERIAL_FLUSH_BYTES = 4096;      // the most serial text handed to the monitor in one go
  /** Hardware a program can touch that the emulator does not have, in the lab's words. @type {Record<string, string>} */
  const MISSING = {
    ADC: 'analog input (analogRead reads 0)', PWM: 'PWM (analogWrite, tone and servo output do nothing)',
    I2C0: 'I2C', I2C1: 'I2C', SPI0: 'SPI', SPI1: 'SPI', PIO0: 'PIO', PIO1: 'PIO', DMA: 'DMA',
  };

  /**
   * Compile a sketch for the Pico on the server and fetch the firmware.
   * @param {{ sketch: string, files?: Record<string, string>, defines?: string[], parts?: string[], fetch?: typeof fetch }} req
   * @returns {Promise<{ ok: true, bytes: Uint8Array, log: string, cached: boolean } | { ok: false, log: string, reason: string }>}
   */
  async function build(req) {
    const get = req.fetch || root.fetch.bind(root);
    /** @type {Record<string, any>} */
    const body = { sketch: req.sketch, files: req.files || {}, defines: req.defines || [], board: 'pico' };
    if (req.parts) body.parts = req.parts;
    let res;
    let reply;
    try { reply = await get('api/compile', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); }
    catch (e) { return { ok: false, reason: 'offline', log: 'The build server could not be reached.' }; }
    try { res = await reply.json(); }
    catch (e) {
      // An answer that is not the build server's own: a proxy's busy or timeout page.
      const busy = reply.status === 429 || reply.status === 503 || reply.status === 504;
      return { ok: false, reason: 'server', log: busy ? 'The build server is busy. Try again in a moment.' : 'The build server gave an answer the lab could not read (status ' + reply.status + ').' };
    }
    if (!res || !res.ok) return { ok: false, reason: String((res && res.reason) || 'compile'), log: String((res && res.log) || 'The sketch did not compile.') };
    if (res.board !== 'pico' || !/^[0-9a-f]{16}$/.test(String(res.id))) return { ok: false, reason: 'server', log: 'The build server answered with something other than Pico firmware.' };
    try {
      const f = await get('api/firmware/' + res.id);
      if (!f.ok) return { ok: false, reason: 'firmware', log: String(res.log || '') + '\nThe compiled firmware could not be fetched.' };
      return { ok: true, bytes: new Uint8Array(await f.arrayBuffer()), log: String(res.log || ''), cached: !!res.cached };
    } catch (e) {
      return { ok: false, reason: 'offline', log: 'The compiled firmware could not be fetched.' };
    }
  }

  /**
   * @param {{ sim: any, part: any, serial: (text: string) => void, onError: (message: string) => void, now?: () => number }} env
   *   sim: the lab's simulator. part: the Pico on the canvas. now: a wall clock in milliseconds (for tests).
   */
  function createRunner(env) {
    const sim = env.sim, part = env.part, rt = sim.espRuntime(part);
    const wall = env.now || (() => root.performance.now());
    // One queue and one decoder per port (two UARTs and USB), so a character split across calls on one port is not mixed with another's.
    /** @type {number[][]} */ const outBytes = [[], [], []];
    const decoders = outBytes.map(() => new root.TextDecoder('utf-8'));
    /** @type {number[]} */ const applied = new Array(HEADER_PINS + 1).fill(-2);   // the level last put on each pin from the circuit
    let applying = false;
    /** @type {Set<string>} */ const told = new Set();
    let pinsChanged = true;
    const machine = RP.createMachine({
      onSerial: (/** @type {number} */ port, /** @type {number} */ byte) => { (outBytes[port] || outBytes[0]).push(byte); },
      onPin: () => { if (!applying) pinsChanged = true; },                   // the circuit's own levels coming in are not news for the circuit
      onUsb: (/** @type {string} */ state, /** @type {string} */ reason) => { if ((state === 'failed' || state === 'no-serial') && reason) note('USB: ' + reason); },
      onReset: (/** @type {string} */ why) => { note('The board restarted (' + (why === 'watchdog' ? 'its watchdog timer ran out' : why === 'usb-boot' ? 'the program asked for the USB bootloader, which the emulator does not have' : 'the program asked for a reset') + ').'); },
    });
    /** A line from the lab itself, set apart from what the program prints. @param {string} text */
    function note(text) { flushSerial(); env.serial('\n[' + text + ']\n'); }
    function flushSerial() {
      for (let port = 0; port < outBytes.length; port++) {
        const queue = outBytes[port];
        while (queue.length) {
          const text = decoders[port].decode(Uint8Array.from(queue.splice(0, SERIAL_FLUSH_BYTES)), { stream: true });
          if (text) env.serial(text);
        }
      }
    }
    /** The chip's pin drive, written into the record the solver stamps the Pico from. */
    function pinsToCircuit() {
      pinsChanged = false;
      let changed = false;
      for (let g = 0; g <= HEADER_PINS; g++) {
        const d = machine.gpio.pin(g), p = rt.pins[g];
        if (!p) continue;
        if (p.out !== d.oe || p.level !== d.level || p.pu !== d.pullUp || p.pd !== d.pullDown || p.pwm !== undefined) {
          p.out = d.oe; p.level = d.level; p.pwm = undefined;
          p.pu = p.muxpu = d.pullUp; p.pd = p.muxpd = d.pullDown;
          changed = true;
        }
      }
      if (changed) rt.version++;
    }
    /** The levels the solver found, put on the chip's pins. A pin with no header position is left to the chip's own pulls. */
    function circuitToPins() {
      applying = true;
      for (let g = 0; g <= HEADER_PINS; g++) {
        if (g === LED_PIN) continue;                                        // the LED pin does not come out to the header
        const net = sim.pinNet ? sim.pinNet.get(part.id + ':GP' + g) : undefined;
        const level = net !== undefined && net >= 0 ? (rt.pinInput[g] ? 1 : 0) : -1;   // net 0 is ground: a real connection
        if (applied[g] === level) continue;
        applied[g] = level;
        machine.gpio.setInput(g, level);
      }
      applying = false;
    }
    function reportMissing() {
      for (const name of machine.untouched()) {
        const what = MISSING[name] || name;
        if (told.has(what)) continue;
        told.add(what);
        note('This program uses ' + what + '. The Pico emulator does not have that yet.');
      }
    }

    const runner = {
      running: false,
      /** Emulated seconds since the program started. */
      now: 0,
      machine: machine,
      /** Load firmware and start it. Throws with a plain reason when the file cannot be used. @param {Uint8Array} bytes */
      load(bytes) {
        machine.load(bytes);
        runner.now = 0; runner.running = true;
        // The chip starts with the circuit's real levels, not zeros: a pulled-up button reads high from the first instruction.
        pinsToCircuit();
        if (typeof sim.settle === 'function') sim.settle();
        circuitToPins();
      },
      /**
       * Run until emulated time `until` (seconds), or until this frame's time budget is spent.
       * @param {number} until @param {(seconds: number) => void} advance moves the circuit solver on
       */
      async runUntil(until, advance) {
        const deadline = wall() + FRAME_BUDGET_MS;
        let owed = 0;                   // circuit time not yet handed to the solver
        circuitToPins();                // what changed between frames: a pressed button, a turned knob
        while (runner.running && runner.now < until) {
          const step = Math.min(STEP_S, until - runner.now);
          let why;
          try { why = machine.run(Math.max(1, Math.round(step * machine.system.sysHz()))); }
          catch (e) { runner.running = false; flushSerial(); env.onError('The emulator stopped on an internal error: ' + String(e && /** @type {any} */ (e).message || e)); break; }
          runner.now += step; owed += step;
          if (why === 'lockup') {
            runner.running = false; flushSerial();
            env.onError('The program crashed and cannot continue (a fault inside its fault handler). Press Run to start it again.');
            break;
          }
          if (pinsChanged) {
            pinsToCircuit();
            advance(owed); owed = 0;
            circuitToPins();
          }
          if (wall() >= deadline) break;
        }
        if (owed > 0) { advance(owed); circuitToPins(); }
        flushSerial();
        reportMissing();
      },
      /** Type into the board's serial port: USB when a program has it open, the first UART otherwise. @param {string} text */
      write(text) {
        const bytes = new root.TextEncoder().encode(text);
        if (machine.usb.state() === 'ready') return machine.usb.write(bytes);
        let taken = true;
        for (let i = 0; i < bytes.length; i++) if (!machine.uarts[0].feed(bytes[i])) taken = false;
        return taken;
      },
      stop() { runner.running = false; flushSerial(); },
    };
    return runner;
  }

  RP.lab = { build: build, createRunner: createRunner };
  if (typeof module !== 'undefined' && module && module.exports) module.exports = RP;
})(typeof window !== 'undefined' ? window : globalThis);
