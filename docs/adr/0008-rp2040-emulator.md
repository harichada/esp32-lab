# ADR-0008: Our own RP2040 emulator

Date: 2026-12-03. Status: stage 1 built; stage 2 part built (the chip runs real compiled firmware); not yet connected to the lab.

## Problem
A Pico sketch runs in the in-browser JavaScript runtime (`web/js/jssketch.js`). The sketch is JavaScript written to look like Arduino. It is not compiled, it has no libraries, buses, or interrupts, and it cannot be flashed to a real board. The owner wants the Pico to be usable for real prototyping.

## Decisions
1. **Write the emulator here, from primary sources.** The ARMv6-M Architecture Reference Manual, the Cortex-M0+ Technical Reference Manual, and the RP2040 datasheet. No code from another simulator or emulator is used. This is the owner's rule, not a technical one.
2. **It runs in the browser.** Firmware is compiled on the server with the standard arduino-pico toolchain, through the existing compile queue. The image is executed in the page, so a run costs the server nothing and the pins reach the circuit solver directly.
3. **Time is processor cycles.** Peripherals schedule callbacks on one event clock (`bus.js`), and the processor runs up to the next one. Sleep (WFI) skips straight to it.
4. **Each stage is usable and tested before the next.** A peripheral is listed as emulated in the capability map only when it passes tests. Until stage 2 lands, the capability map is unchanged and the JavaScript runtime stays the Pico's runtime. It remains the fallback afterwards for a backend with no Pico toolchain.

## Stages
1. Processor core, memory bus, event clock, SysTick, interrupt controller, system control block. **Built**: `web/js/rp2040/{bus,cpu,ppb}.js`, `web/tests/rp2040_cpu.test.js`.
2. Clocks, resets, GPIO, timer, UART; the boot path; the server compile path; the bridge to the solver and the serial monitor.
   **Built**: our ROM with the SDK's routines and the float library (`rom.js`, `float.js`), housekeeping (`system.js`), pins and the hardware divider (`gpio.js`), the flash interface (`xip.js`), the timer, the UARTs, the UF2 reader, and `machine.js`. Compiled Arduino-Pico sketches boot and run: LED timing, serial both ways, a pin interrupt, division, float and double arithmetic (`web/tests/rp2040_machine.test.js`; the firmware tests need a local Pico toolchain and are skipped without one).
   **Still to do**: USB serial (Arduino's `Serial` and MicroPython's prompt both use it), the server compile path, and the bridge to the solver and serial monitor.
3. ADC, PWM, GPIO interrupts.
4. I2C and SPI, connected to the lab's virtual parts.
5. PIO, the second core, USB serial, flash storage, the watchdog.

## Known limits, stated here until the UI can state them
- Unprivileged mode is not enforced (CONTROL.nPRIV is stored only), and the memory protection unit's registers protect nothing.
- WFE sleeps until an interrupt it could take is pending, as WFI does. SEVONPEND is not modelled.
- A level-held interrupt is pended again when its handler returns, not sampled continuously.
- The ROM is our own. Its floating-point routines give IEEE 754 results, which are at least as accurate as the real ROM's but not bit-identical in every case, and a call costs a few cycles, not the real routine's time.
- Oscillators and PLLs lock instantly. The real-time clock reports running but does not keep time. The interpolators, the inter-core FIFO, and the flash mirrors above 2 MB are not built.
- The UART hands bytes over at once: baud rate, framing and line errors are not simulated.
- MicroPython's official firmware boots, but its prompt is on USB serial, which is not built yet. A languages list for the lab waits on that.
- The Pico W's radio is a separate chip and is out of scope.
