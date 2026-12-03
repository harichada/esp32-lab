# ADR-0008: Our own RP2040 emulator

Date: 2026-12-03. Status: stage 1 of 5 built; not yet connected to the lab.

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
3. ADC, PWM, GPIO interrupts.
4. I2C and SPI, connected to the lab's virtual parts.
5. PIO, the second core, USB serial, flash storage, the watchdog.

## Known limits, stated here until the UI can state them
- Unprivileged mode is not enforced (CONTROL.nPRIV is stored only), and the memory protection unit's registers protect nothing.
- WFE and SEV do nothing, so a loop that waits with WFE spins instead of sleeping.
- A level-held interrupt is pended again when its handler returns, not sampled continuously.
- Stage 1's tests are hand-assembled programs. Real compiled firmware has not run on the core yet; that is the first job of stage 2.
- The RP2040's boot ROM is not present. Stage 2 has to provide the ROM routines the SDK calls (memory copy, bit counting, floating point) as host routines of our own.
- The Pico W's radio is a separate chip and is out of scope.
