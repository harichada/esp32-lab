/* RP2040 emulator: the whole chip. Processor, memory, our ROM, and the peripherals built so far,
 * with one object to load a firmware image and run it.
 *
 * A block that is not built yet answers reads with zero and ignores writes, and each first touch is
 * noted in machine.untouched(), so the lab can say plainly which hardware a program used that the
 * emulator does not have. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const RP = root.RP2040 || (root.RP2040 = {});
  const FLASH_BASE = 0x10000000, APP_VECTORS = 0x10000100;                  // the 256 bytes before it are the flash set-up stage
  const UART0 = 0x40034000, UART1 = 0x40038000, IRQ_UART0 = 20, IRQ_UART1 = 21;
  /** Blocks that later stages will build. @type {Record<string, number>} */
  const LATER = { SPI0: 0x4003c000, SPI1: 0x40040000, I2C0: 0x40044000, I2C1: 0x40048000, ADC: 0x4004c000, PWM: 0x40050000, DMA: 0x50000000,
    PIO0: 0x50200000, PIO1: 0x50300000 };
  /** The port number onSerial reports for the USB serial port. 0 and 1 are the two UARTs. */
  const SERIAL_USB = 2;

  /**
   * @param {{ onSerial?: (port: number, byte: number) => void, onReset?: (why: string) => void, onPin?: (pin: number) => void, flashSize?: number,
   *           onUsb?: (state: string, reason: string) => void, usbCable?: boolean }} [o]
   *   onSerial: port 0 and 1 are the UARTs, port 2 is USB serial. onUsb: the USB connection changed state (see usbhost.js).
   *   usbCable: false starts with the USB cable unplugged; machine.usb.plug() changes it later.
   */
  function createMachine(o) {
    const opt = o || {};
    const clock = RP.createClock(), bus = RP.createBus({ flashSize: opt.flashSize }), cpu = RP.createCpu(bus, clock);
    /** @type {any} */ let timer = null;
    let wantReset = '';
    const system = RP.createSystem(bus, cpu, clock, { onReset: (/** @type {string} */ why) => { wantReset = why; cpu.halt(); }, onClockChange: () => { if (timer) timer.clockChanged(); } });
    const ppb = RP.createPpb(bus, cpu, clock, { referenceCycles: system.cyclesPerMicro, onSystemReset: () => { wantReset = 'software'; cpu.halt(); } });
    const gpio = RP.createGpio(bus, cpu);
    const xip = RP.createXip(bus);
    timer = RP.createTimer(bus, cpu, clock, system.cyclesPerMicro);
    const uarts = [
      RP.createUart(bus, cpu, UART0, IRQ_UART0, { onTx: (/** @type {number} */ b) => { if (opt.onSerial) opt.onSerial(0, b); } }),
      RP.createUart(bus, cpu, UART1, IRQ_UART1, { onTx: (/** @type {number} */ b) => { if (opt.onSerial) opt.onSerial(1, b); } }),
    ];
    /** @type {any} */ let usbHost = null;
    const usb = RP.createUsb(bus, cpu, { onPullup: (/** @type {boolean} */ on) => { if (usbHost) usbHost.pullup(on); }, onArmed: () => { if (usbHost) usbHost.armed(); } });
    usbHost = RP.createUsbHost(usb, cpu, clock, system.cyclesPerMicro, {
      onData: (/** @type {Uint8Array} */ bytes) => { if (opt.onSerial) for (let i = 0; i < bytes.length; i++) opt.onSerial(SERIAL_USB, bytes[i]); },
      onState: (/** @type {string} */ state, /** @type {string} */ reason) => { if (built && opt.onUsb) opt.onUsb(state, reason); },
    });
    // The cable goes in while the machine is still being put together. Nothing is reported until the caller holds the
    // machine, so a callback never runs against a half-made one; machine.usb.state() gives the starting state.
    let built = false;
    usbHost.plug(opt.usbCable !== false);
    if (opt.onPin) gpio.watch(opt.onPin);
    /** @type {Set<string>} */ const missing = new Set();
    for (const name of Object.keys(LATER)) {
      bus.map(LATER[name], { read: () => { missing.add(name); return 0; }, write: () => { missing.add(name); } }, { atomic: LATER[name] < 0x50100000 || LATER[name] >= 0x50200000 });
    }
    const rom = RP.installRom(bus, cpu, { onUsbBoot: () => { wantReset = 'usb-boot'; cpu.halt(); } });
    if (RP.installFloat) RP.installFloat(rom, cpu, bus);
    rom.finish();
    let loaded = false;

    const machine = {
      cpu: cpu, bus: bus, clock: clock, gpio: gpio, timer: timer, uarts: uarts, system: system,
      /** The USB cable and the serial port on it: plug(on), write(bytes), state(), reason(). */
      usb: usbHost,
      /** Load a firmware file (UF2 or raw binary) into flash. Throws with a plain reason if it cannot be used. @param {Uint8Array} bytes */
      load(bytes) {
        const img = RP.readImage(bytes, { flashSize: bus.flash.length });
        bus.flash.fill(0xff);
        bus.loadFlash(img.flash);
        loaded = true;
        machine.reset();
        return { bytes: img.used, format: img.format };
      },
      /**
       * Start the program from its vector table. A power-on reset (the default) also clears RAM and the
       * watchdog's memory of why it last restarted. A warm reset is what the watchdog or the program
       * itself causes: RAM and the watchdog's scratch registers are kept, as on the chip.
       * @param {{ warm?: boolean }} [how]
       */
      reset(how) {
        if (!loaded) throw new Error('rp2040: no firmware is loaded');
        const warm = !!(how && how.warm);
        clock.reset(); ppb.reset();
        if (!warm) bus.reset();
        system.reset(!warm);                                  // before the timer, which takes its rate from the clock
        gpio.reset(); xip.reset(); timer.reset(); uarts[0].reset(); uarts[1].reset();
        usb.reset(); usbHost.reset();
        wantReset = '';
        cpu.reset(APP_VECTORS);
      },
      /**
       * Run for a number of processor cycles. Returns why it stopped: 'ok', 'lockup' (the program crashed
       * beyond recovery), or 'reset' (the program asked for a restart, and has been restarted).
       * @param {number} cycles
       */
      run(cycles) {
        const limit = cpu.cycles + cycles;
        while (cpu.cycles < limit) {
          cpu.run(limit);
          if (wantReset) { const why = wantReset; machine.reset({ warm: true }); if (opt.onReset) opt.onReset(why); return 'reset'; }
          if (cpu.lockup) return 'lockup';
        }
        return 'ok';
      },
      /** Emulated time since reset, in microseconds of the chip's own timer. */
      micros: () => timer.micros(),
      /** Hardware the program has touched that the emulator does not have yet. */
      untouched: () => Array.from(missing).sort(),
    };
    built = true;
    return machine;
  }

  RP.createMachine = createMachine;
  RP.FLASH_BASE = FLASH_BASE;
  RP.SERIAL_USB = SERIAL_USB;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = RP;
})(typeof window !== 'undefined' ? window : globalThis);
