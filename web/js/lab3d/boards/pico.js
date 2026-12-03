/* Raspberry Pi Pico (RP2040) board definition for the 3D explorer. Millimetres.
 * USB is at -x and GP0 is the bottom-row pin at the USB end, matching the lab's
 * 2D part (parts/pico.js TOP / BOT, the datasheet pinout turned so USB is on the left).
 *
 * Sources:
 * - Raspberry Pi Pico datasheet, mechanical drawing: 51 x 21 mm, 1 mm thick, 40 pins on a
 *   2.54 mm pitch in two rows 17.78 mm apart, four 2.1 mm holes, castellated edges,
 *   three SWD debug pads at the end away from the USB.
 * - Raspberry Pi Pico datasheet, pinout: GP0-GP22 and GP26-GP28 on the header, ADC0-2 on
 *   GP26-28, on-board LED on GP25, VBUS / VSYS / 3V3_EN / 3V3 / ADC_VREF / RUN.
 * - RP2040 datasheet: QFN-56, 7 x 7 mm.
 * - arduino-pico core defaults: Serial1 TX GP0 / RX GP1, I2C SDA GP4 / SCL GP5,
 *   SPI RX GP16 / CS GP17 / SCK GP18 / TX GP19.
 * - Raspberry Pi Pico datasheet, underside: every pin is labelled on the silkscreen, and there are six
 *   test points, TP1 ground, TP2 USB DM, TP3 USB DP, TP4 GPIO23 (regulator power-save, not for use),
 *   TP5 GPIO25 (the LED), TP6 BOOTSEL.
 * - The positions of the parts on the board face and of the test points are approximate. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Lab3D = root.Lab3D || (root.Lab3D = {});

  const TOP = ['VBUS', 'VSYS', 'GND.4', '3V3_EN', '3V3', 'ADC_VREF', 'GP28', 'AGND', 'GP27', 'GP26', 'RUN', 'GP22', 'GND.2', 'GP21', 'GP20', 'GP19', 'GP18', 'GND.3', 'GP17', 'GP16'];
  const BOT = ['GP0', 'GP1', 'GND', 'GP2', 'GP3', 'GP4', 'GP5', 'GND.5', 'GP6', 'GP7', 'GP8', 'GP9', 'GND.6', 'GP10', 'GP11', 'GP12', 'GP13', 'GND.7', 'GP14', 'GP15'];
  /** @type {Record<number, string>} */
  const BUS = { 0: 'UART0 TX', 1: 'UART0 RX', 4: 'I2C SDA', 5: 'I2C SCL', 16: 'SPI RX', 17: 'SPI CS', 18: 'SPI SCK', 19: 'SPI TX' };
  /** @type {Record<number, number>} */
  const ADC = { 26: 0, 27: 1, 28: 2 };
  /** @type {Record<string, [Lab.PinInfo['kind'], string]>} */
  const FIXED = {
    'VBUS': ['power', '5 V straight from the USB connector.'],
    'VSYS': ['power', 'Main system input, 1.8 V to 5.5 V. USB feeds it through a diode.'],
    '3V3_EN': ['control', 'Regulator enable. Pulling it low turns the 3.3 V supply off.'],
    '3V3': ['power', '3.3 V output from the on-board regulator.'],
    'ADC_VREF': ['power', 'Reference voltage for the ADC.'],
    'AGND': ['ground', 'Ground reference for the ADC pins.'],
    'RUN': ['control', 'RP2040 enable. Pulling it low resets the chip.'],
  };

  /** @param {string} name @returns {Lab.PinInfo} */
  function pin(name) {
    if (/^GND/.test(name)) return { name: name, gpio: null, kind: 'ground', roles: [], note: 'Ground.' };
    const fixed = FIXED[name];
    if (fixed) return { name: name, gpio: null, kind: fixed[0], roles: [], note: fixed[1] };
    const gpio = +name.slice(2);
    const roles = ['Digital', 'PWM'];
    if (ADC[gpio] !== undefined) roles.push('ADC' + ADC[gpio]);
    if (BUS[gpio]) roles.push(BUS[gpio]);
    return { name: name, gpio: gpio, kind: 'gpio', roles: roles, note: 'GPIO' + gpio + '. 3.3 V logic, not 5 V tolerant.' };
  }

  const X0 = -24.13, PITCH = 2.54, ROW_Z = 8.89;

  /** @type {Lab.Board3DSchema} */
  const schema = {
    id: 'pico',
    title: 'RP2040 Raspberry Pi Pico',
    partType: 'pico',
    pcb: { w: 51, d: 21, t: 1, color: '#0f6b46', corner: 1, castellated: true, headerPins: false },
    copperTarget: 'rp2040',
    holes: [
      { x: -23.5, z: -5.7, r: 1.05 }, { x: -23.5, z: 5.7, r: 1.05 },
      { x: 23.5, z: -5.7, r: 1.05 }, { x: 23.5, z: 5.7, r: 1.05 },
    ],
    headers: [
      { id: 'top', x0: X0, z: -ROW_Z, pitch: PITCH, pins: TOP },
      { id: 'bottom', x0: X0, z: ROW_Z, pitch: PITCH, pins: BOT },
    ],
    pins: TOP.concat(BOT).map(pin),
    components: [
      { id: 'rp2040', kind: 'qfn', x: 2.5, z: 0, w: 7, d: 7, h: 0.9, mark: 'RP2040',
        callout: { title: 'RP2040 microcontroller', body: 'Dual-core Arm Cortex-M0+ at up to 133 MHz with 264 KB of RAM. It has no built-in flash, so the program lives in the chip beside it.', capability: 'pico.firmware',
          ask: 'A sketch has locked up in an endless loop. Which part is the one executing it?' } },
      { id: 'flash', kind: 'soic', x: -6.2, z: 2.6, w: 3, d: 2, h: 0.6, mark: 'W25Q16',
        callout: { title: '2 MB QSPI flash', body: 'Stores the program. The RP2040 runs code straight from it.', capability: 'pico.power',
          ask: 'After a power cut your program is still there. Which part was holding it?' } },
      { id: 'usb', kind: 'usb', x: -24, z: 0, w: 5.6, d: 7.5, h: 2.6,
        callout: { title: 'Micro-USB', body: 'Powers the board through VBUS and is the RP2040’s own USB port. There is no separate USB-to-serial chip.', pins: ['VBUS'], capability: 'pico.power',
          ask: 'The computer does not see the board at all. Which part connects it to the computer?' } },
      { id: 'bootsel', kind: 'tact', x: -12.6, z: 3.6, w: 4, d: 3, h: 1.6,
        callout: { title: 'BOOTSEL button', body: 'Held while plugging in USB, it makes the Pico appear as a USB drive so you can drop a new program on it.', capability: 'pico.bootsel',
          ask: 'You want the Pico to appear as a USB drive so you can drop a new program on it. Which part do you hold while plugging in?' } },
      { id: 'led', kind: 'led', x: -19.4, z: 5.4, w: 1.6, d: 0.8, h: 0.6, color: '#22c55e', litByState: true,
        callout: { title: 'On-board LED (GP25)', body: 'The green LED on GP25, LED_BUILTIN in Arduino sketches. GP25 is not a header pin. Here the LED follows what the sketch writes to GP25 in the workbench circuit.', capability: 'pico.gpio',
          ask: 'A Blink sketch is running. Which part should be flashing?' } },
      { id: 'regulator', kind: 'qfn', x: -14.6, z: -3.8, w: 3, d: 3, h: 0.8, mark: 'RT6150',
        callout: { title: 'Buck-boost regulator', body: 'Makes 3.3 V from VSYS, anywhere from 1.8 V to 5.5 V, so the Pico can run from USB or a battery.', pins: ['VSYS', '3V3', '3V3_EN'], capability: 'pico.power',
          ask: 'The Pico must run from a battery that sags from 4.2 V down to 2 V. Which part keeps the chip at 3.3 V the whole time?' } },
      { id: 'crystal', kind: 'crystal', x: -3.6, z: -4, w: 3.2, d: 2.5, h: 0.8,
        callout: { title: '12 MHz crystal', body: 'The clock reference for the RP2040 and its USB.', capability: 'pico.power',
          ask: 'USB needs accurate timing. Which part is the clock reference?' } },
      { id: 'debug', kind: 'pad', x: 24.3, z: -2.54, w: 1.4, d: 1.6, h: 0.06, count: 3, gap: 2.54, axis: 'z',
        callout: { title: 'SWD debug pads', body: 'SWCLK, GND, and SWDIO for a hardware debugger.', capability: 'pico.power',
          ask: 'You want to step through code with a hardware debugger. Where does it connect?' } },
      { id: 'caps', kind: 'passive', x: 8.6, z: -4.6, w: 1, d: 0.5, h: 0.5, color: 'cap', count: 4, gap: 1.6 },
      { id: 'res', kind: 'passive', x: -10.4, z: -1.2, w: 1, d: 0.5, h: 0.35, color: 'res', count: 3, gap: 1.6 },
      { id: 'inductor', kind: 'passive', x: -17.8, z: -3.8, w: 2, d: 2, h: 1, color: 'res', count: 1, gap: 0, label: 'Inductor' },
    ],
    silk: [
      { text: 'Raspberry Pi Pico', x: 13, z: 4.4, size: 1.5 },
      { text: 'BOOTSEL', x: -12.6, z: 6.3, size: 0.9 },
      { text: 'LED', x: -19.4, z: 3.9, size: 0.9 },
      { text: 'DEBUG', x: 20.4, z: 0, size: 0.9, rot: 90 },
    ],
    bottom: {
      pinLabels: true,
      pads: [
        { x: -19.6, z: -1.6, r: 0.75, label: 'TP1' }, { x: -19.6, z: 1.6, r: 0.75, label: 'TP2' },
        { x: -15.4, z: 1.6, r: 0.75, label: 'TP3' }, { x: -15.4, z: -1.6, r: 0.75, label: 'TP4' },
        { x: -10.2, z: -1.6, r: 0.75, label: 'TP5' }, { x: -10.2, z: 1.6, r: 0.75, label: 'TP6' },
      ],
      silk: [{ text: 'Raspberry Pi Pico', x: 9, z: 0, size: 1.5 }],
    },
    sources: [
      'Raspberry Pi Pico datasheet (outline, holes, header pitch, pinout, underside pin labels and test points)',
      'RP2040 datasheet (package size)',
      'arduino-pico core (default bus pins)',
      'Part and test-point positions are approximate; the vias on the underside follow the illustrative copper',
    ],
    illustrativeCopper: true,
  };

  if (Lab3D.schema) Lab3D.schema.register(schema);
  if (typeof module !== 'undefined' && module && module.exports) module.exports = schema;
})(typeof window !== 'undefined' ? window : globalThis);
