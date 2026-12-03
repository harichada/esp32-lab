/* ESP32 DevKit V1 (30-pin) board definition for the 3D explorer. Millimetres.
 * USB is at -x, matching the lab's 2D part (parts.js ESP_TOP / ESP_BOT, USB on the left).
 *
 * Sources:
 * - Espressif, ESP32-WROOM-32 datasheet: module 18 x 25.5 x 3.1 mm, PCB antenna at one end.
 * - Espressif, ESP32 Series datasheet: ADC1/ADC2 channel map, input-only GPIO34-39,
 *   strapping pins GPIO0/2/5/12/15, 3.0-3.6 V supply.
 * - Arduino-ESP32 core defaults: I2C SDA 21 / SCL 22, VSPI MOSI 23 / MISO 19 / SCK 18 / SS 5,
 *   UART0 TX 1 / RX 3, UART2 TX 17 / RX 16, LED_BUILTIN 2.
 * - The 30-pin "DevKit V1" carrier is a third-party design with no maker drawing.
 *   Its outline (51.5 x 28 mm, the same figures js/view3d.js uses), the 25.4 mm row
 *   spacing, and the placement of the carrier parts are typical measured values. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Lab3D = root.Lab3D || (root.Lab3D = {});

  const TOP = ['VIN', 'GND.2', 'D13', 'D12', 'D14', 'D27', 'D26', 'D25', 'D33', 'D32', 'D35', 'D34', 'VN', 'VP', 'EN'];
  const BOT = ['3V3', 'GND.1', 'D15', 'D2', 'D4', 'RX2', 'TX2', 'D5', 'D18', 'D19', 'D21', 'RX0', 'TX0', 'D22', 'D23'];
  /** @type {Record<string, number>} */
  const NAMED = { RX0: 3, TX0: 1, RX2: 16, TX2: 17, VP: 36, VN: 39 };
  /** @type {Record<number, number>} */
  const ADC1 = { 36: 0, 39: 3, 32: 4, 33: 5, 34: 6, 35: 7 };
  /** @type {Record<number, number>} */
  const ADC2 = { 4: 0, 2: 2, 15: 3, 13: 4, 12: 5, 14: 6, 27: 7, 25: 8, 26: 9 };
  const INPUT_ONLY = [34, 35, 36, 39];
  const STRAPPING = [2, 5, 12, 15];
  /** @type {Record<number, string>} */
  const BUS = {
    1: 'UART0 TX', 3: 'UART0 RX', 16: 'UART2 RX', 17: 'UART2 TX',
    21: 'I2C SDA', 22: 'I2C SCL', 23: 'SPI MOSI', 19: 'SPI MISO', 18: 'SPI SCK', 5: 'SPI SS',
  };
  /** @type {Record<string, [Lab.PinInfo['kind'], string]>} */
  const FIXED = {
    'VIN': ['power', '5 V input from USB, after the protection diode. Also a supply input when the board is not on USB.'],
    '3V3': ['power', 'Regulated 3.3 V output from the on-board regulator.'],
    'GND.1': ['ground', 'Ground.'],
    'GND.2': ['ground', 'Ground.'],
    'EN': ['control', 'Chip enable (CHIP_PU). Pulling it low resets the ESP32.'],
  };

  /** @param {string} name @returns {Lab.PinInfo} */
  function pin(name) {
    const fixed = FIXED[name];
    if (fixed) return { name: name, gpio: null, kind: fixed[0], roles: [], note: fixed[1] };
    const m = /^D(\d+)$/.exec(name);
    const gpio = m ? +m[1] : NAMED[name];
    /** @type {string[]} */
    const roles = ['Digital'];
    /** @type {string[]} */
    const notes = [];
    if (ADC1[gpio] !== undefined) roles.push('ADC1 ch ' + ADC1[gpio]);
    if (ADC2[gpio] !== undefined) { roles.push('ADC2 ch ' + ADC2[gpio]); notes.push('ADC2 is shared with the radio on real hardware.'); }
    if (INPUT_ONLY.indexOf(gpio) >= 0) { roles.push('Input only'); notes.push('Input only, with no internal pull-up or pull-down.'); }
    else roles.push('PWM');
    if (BUS[gpio]) roles.push(BUS[gpio]);
    if (gpio === 25 || gpio === 26) notes.push('The chip has a DAC on this pin. The lab does not model the DAC.');
    if (STRAPPING.indexOf(gpio) >= 0) { roles.push('Strapping'); notes.push('Strapping pin: its level at reset selects a boot option.'); }
    if (gpio === 2) notes.push('Also the blue on-board LED (LED_BUILTIN).');
    return { name: name, gpio: gpio, kind: 'gpio', roles: roles, note: ('GPIO' + gpio + '. ' + notes.join(' ')).trim() };
  }

  const X0 = -19.25, PITCH = 2.54, ROW_Z = 12.7;

  /** @type {Lab.Board3DSchema} */
  const schema = {
    id: 'esp32',
    title: 'ESP32-WROOM-32 DevKit V1',
    partType: 'esp32',
    pcb: { w: 51.5, d: 28, t: 1.6, color: '#1b1f24', corner: 1.2, headerPins: true },
    copperTarget: 'module',
    holes: [],
    headers: [
      { id: 'top', x0: X0, z: -ROW_Z, pitch: PITCH, pins: TOP },
      { id: 'bottom', x0: X0, z: ROW_Z, pitch: PITCH, pins: BOT },
    ],
    pins: TOP.concat(BOT).map(pin),
    components: [
      { id: 'module', kind: 'module', x: 13, z: 0, w: 25.5, d: 18, h: 0.8, mark: 'ESP32-WROOM-32',
        callout: { title: 'ESP32-WROOM-32 module', body: 'The module carries the ESP32 chip, 4 MB of flash, the 40 MHz crystal, and the antenna. Every GPIO on the headers is routed from here.', capability: 'esp32.firmware',
          ask: 'One part carries the processor, its flash memory, and its crystal together. Which part is it?' } },
      { id: 'shield', kind: 'shield', x: 9.8, z: 0, w: 17.6, d: 15.8, h: 2.3, y: 0.8, mark: 'ESP-WROOM-32',
        callout: { title: 'RF shield', body: 'A metal can over the ESP32 chip, flash, and crystal. It keeps radio noise in and interference out.', capability: 'esp32.wifi',
          ask: 'A nearby motor is adding noise to the radio. Which part is there to keep interference away from the chip?' } },
      { id: 'antenna', kind: 'antenna', x: 22.7, z: 0, w: 6, d: 18, h: 0, y: 0.8,
        callout: { title: 'PCB antenna', body: 'A meandered copper trace on the module. Keep metal and wires away from it on a real board.', capability: 'esp32.wifi',
          ask: 'Wi-Fi range dropped after the board went into a metal box. Which part must be kept clear of metal?' } },
      { id: 'usb', kind: 'usb', x: -22.95, z: 0, w: 5.6, d: 7.5, h: 2.6,
        callout: { title: 'Micro-USB', body: 'Powers the board with 5 V and carries serial data through the USB-to-UART bridge.', pins: ['VIN'], capability: 'esp32.usb-uart',
          ask: 'The board is completely dead: no LED at all. Which part brings in the 5 V supply from the computer?' } },
      { id: 'usb-uart', kind: 'qfn', x: -11.5, z: 3.2, w: 5, d: 5, h: 0.75, mark: 'CP2102',
        callout: { title: 'CP2102 USB-to-UART bridge', body: 'Turns USB into the UART0 serial link on TX0 and RX0. It also drives EN and GPIO0 so the upload tool can reset the chip.', pins: ['TX0', 'RX0'], capability: 'esp32.usb-uart',
          ask: 'The power LED is on, but uploads fail and the Serial Monitor shows nothing. Which part carries serial data between USB and the ESP32?' } },
      { id: 'regulator', kind: 'sot223', x: -12.5, z: -5.2, w: 6.5, d: 3.5, h: 1.6, mark: 'AMS1117 3.3',
        callout: { title: 'AMS1117 3.3 V regulator', body: 'Drops the 5 V USB supply to the 3.3 V the ESP32 runs on. The 3V3 pin is its output.', pins: ['3V3', 'VIN'], capability: 'esp32.regulator',
          ask: 'VIN reads 5 V but the 3V3 pin reads 0 V. Which part should you check first?' } },
      { id: 'en', kind: 'tact', x: -20.4, z: -8.2, w: 4, d: 3, h: 1.6,
        callout: { title: 'EN button', body: 'Pulls EN low to reset the chip.', pins: ['EN'], capability: 'esp32.buttons',
          ask: 'You want to restart the sketch without unplugging the USB cable. Which part do you press?' } },
      { id: 'boot', kind: 'tact', x: -20.4, z: 8.2, w: 4, d: 3, h: 1.6,
        callout: { title: 'BOOT button', body: 'Holds GPIO0 low. Held during reset, it starts the serial download mode instead of your sketch. GPIO0 is not on the headers of this board.', capability: 'esp32.buttons',
          ask: 'The upload tool is stuck waiting to connect. Which part do you hold to start the serial download mode?' } },
      { id: 'led-power', kind: 'led', x: -16.6, z: -9.2, w: 1.6, d: 0.8, h: 0.6, color: '#ff3b30', litWhenRunning: true,
        callout: { title: 'Power LED', body: 'Lit whenever the board has power. Here it is lit while a run is active on an ESP32 circuit.',
          ask: 'You want to know at a glance whether the board has power. Which part tells you?' } },
      { id: 'led-d2', kind: 'led', x: -16.6, z: 9.2, w: 1.6, d: 0.8, h: 0.6, color: '#3b82f6', litBy: 'D2',
        callout: { title: 'On-board LED (GPIO2)', body: 'The blue LED on GPIO2, LED_BUILTIN in Arduino sketches. Here it follows the solved voltage on D2 in the workbench circuit.', pins: ['D2'], capability: 'esp32.gpio',
          ask: 'Your sketch calls digitalWrite(LED_BUILTIN, HIGH). Which part lights up?' } },
      { id: 'caps', kind: 'passive', x: -8.6, z: -9.4, w: 1.6, d: 0.8, h: 0.8, color: 'cap', count: 4, gap: 2.4 },
      { id: 'res', kind: 'passive', x: -8.6, z: 9.4, w: 1.6, d: 0.8, h: 0.45, color: 'res', count: 4, gap: 2.4 },
      { id: 'caps-usb', kind: 'passive', x: -16.4, z: 0, w: 0.8, d: 1.6, h: 0.8, color: 'cap', count: 2, gap: 2.2, axis: 'z' },
    ],
    silk: [
      { text: 'ESP32 DEVKIT V1', x: -9.5, z: -1.4, size: 1.5 },
      { text: 'EN', x: -20.4, z: -5.4, size: 1.1 },
      { text: 'BOOT', x: -20.4, z: 5.4, size: 1.1 },
    ],
    sources: [
      'Espressif ESP32-WROOM-32 datasheet (module size, antenna)',
      'Espressif ESP32 Series datasheet (ADC, input-only, and strapping pins)',
      'Arduino-ESP32 core (default bus pins)',
      'DevKit V1 carrier: typical measured outline and part placement; the maker publishes no drawing',
      'Underside: header pads only; the vias follow the illustrative copper',
    ],
    illustrativeCopper: true,
  };

  if (Lab3D.schema) Lab3D.schema.register(schema);
  if (typeof module !== 'undefined' && module && module.exports) module.exports = schema;
})(typeof window !== 'undefined' ? window : globalThis);
