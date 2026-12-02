/* Board facts for the Learn and Compare pages, as data. Pure: no DOM, no drawing.
 *
 * Sources, so the numbers can be checked:
 * - Espressif, ESP32 Series datasheet: dual-core Xtensa LX6 up to 240 MHz, 520 KB SRAM,
 *   Wi-Fi 802.11 b/g/n, Bluetooth 4.2 BR/EDR and BLE, 12-bit SAR ADC, LEDC with 16 channels.
 * - Espressif, ESP32-WROOM-32 datasheet: 4 MB SPI flash inside the module.
 * - Raspberry Pi, RP2040 datasheet: dual Arm Cortex-M0+ up to 133 MHz, 264 KB SRAM,
 *   12-bit ADC, 8 PWM slices (16 channels), 2 PIO blocks of 4 state machines each.
 * - Raspberry Pi, Pico datasheet: 2 MB QSPI flash, VBUS to VSYS through a Schottky diode,
 *   RT6150 buck-boost regulator taking 1.8 V to 5.5 V on VSYS, 3V3_EN switches it off.
 * - The DevKit V1 carrier is a third-party design with no maker drawing. Its power path (USB,
 *   diode, VIN, AMS1117, 3V3) is the usual arrangement and the one this lab's model draws; the
 *   notes say "usually" where clones differ.
 * Pin counts, example counts, and mission counts are not written here. They are read from
 * the board schema, the example list, and the mission list by whoever calls matrix(). */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);

  /** @type {Record<Lab.BoardId, Lab.BoardSpec>} */
  const SPECS = {
    esp32: {
      cpu: 'Xtensa LX6 (ESP32)', cores: 2, clockMHz: 240, flash: '4 MB, inside the WROOM-32 module', sram: '520 KB',
      logic: '3.3 V. Not 5 V tolerant.', wireless: 'Wi-Fi 802.11 b/g/n and Bluetooth 4.2 with BLE', wifi: true,
      adcBits: 12, pwm: 'LEDC, 16 channels', pioMachines: 0,
    },
    pico: {
      cpu: 'Arm Cortex-M0+ (RP2040)', cores: 2, clockMHz: 133, flash: '2 MB QSPI, a separate chip', sram: '264 KB',
      logic: '3.3 V. Not 5 V tolerant.', wireless: 'None. The Pico W adds a radio.', wifi: false,
      adcBits: 12, pwm: '8 slices, 16 channels', pioMachines: 8,
    },
  };

  /** Which capability record says how the lab treats each comparison row. */
  /** @type {Record<string, Partial<Record<Lab.BoardId, string>>>} */
  const ROW_CAPS = {
    cpu: { esp32: 'esp32.firmware', pico: 'pico.firmware' },
    wireless: { esp32: 'esp32.wifi', pico: 'pico.wireless' },
    adc: { esp32: 'esp32.adc', pico: 'pico.adc' },
    pwm: { esp32: 'esp32.pwm', pico: 'pico.pwm' },
    pio: { pico: 'pico.pio' },
  };
  /** @type {[string, string][]} */
  const ROWS = [
    ['cpu', 'CPU'], ['cores', 'Cores'], ['clock', 'Clock'], ['flash', 'Flash'], ['sram', 'SRAM'], ['logic', 'Logic voltage'],
    ['wireless', 'Wireless'], ['adc', 'ADC'], ['pwm', 'PWM'], ['pio', 'PIO state machines'], ['examples', 'Examples in this lab'],
  ];

  // ---------------- pin filters ----------------
  /** @type {Lab.PinFilter[]} */
  const FILTERS = [
    { id: 'all', label: 'All', note: 'Every pin on the two header rows.' },
    { id: 'power', label: 'Power', note: 'Supply and ground pins.' },
    { id: 'digital', label: 'Digital GPIO', note: 'Pins a sketch can use as digital. Input-only pins can be read but not written.' },
    { id: 'adc', label: 'ADC', note: 'Pins that analogRead can measure.' },
    { id: 'pwm', label: 'PWM', note: 'Pins that can output PWM.' },
    { id: 'bus', label: 'I2C/SPI/UART', note: 'The default bus pins in the Arduino core for this board.' },
    { id: 'boot', label: 'Strapping & Boot', note: 'Header pins that affect reset, the boot option, or the regulator. The BOOT and BOOTSEL buttons are not header pins.' },
  ];
  /** @param {string} filter @param {Lab.PinInfo} pin */
  function pinMatches(filter, pin) {
    switch (filter) {
      case 'all': return true;
      case 'power': return pin.kind === 'power' || pin.kind === 'ground';
      case 'digital': return pin.kind === 'gpio';
      case 'adc': return pin.roles.some((r) => /^ADC/.test(r));
      case 'pwm': return pin.roles.indexOf('PWM') >= 0;
      case 'bus': return pin.roles.some((r) => /^(I2C|SPI|UART)/.test(r));
      case 'boot': return pin.kind === 'control' || pin.roles.indexOf('Strapping') >= 0;
      default: return false;
    }
  }
  /** Pins of a board that pass a filter, in header order from the USB end. @param {Lab.Board3DSchema} schema @param {string} filter */
  function pinsFor(schema, filter) {
    /** @type {Lab.PinInfo[]} */
    const out = [];
    for (const h of schema.headers) {
      for (const name of h.pins) {
        const pin = schema.pins.find((p) => p.name === name);
        if (pin && pinMatches(filter, pin)) out.push(pin);
      }
    }
    return out;
  }
  /** The capability records that describe how the lab treats this pin. @param {Lab.BoardId} board @param {Lab.PinInfo} pin */
  function pinCapabilities(board, pin) {
    /** @type {string[]} */
    const ids = [];
    if (pin.kind === 'gpio') ids.push(board + '.gpio');
    if (pinMatches('adc', pin)) ids.push(board + '.adc');
    if (pinMatches('pwm', pin)) ids.push(board + '.pwm');
    if (pin.kind === 'power' || pin.kind === 'ground') ids.push(board === 'esp32' ? 'esp32.regulator' : 'pico.power');
    return ids;
  }

  // ---------------- power path ----------------
  /** @type {Record<Lab.BoardId, Lab.PowerPath>} */
  const POWER = {
    esp32: {
      capability: 'esp32.regulator',
      stages: [
        { id: 'usb', label: 'Micro-USB', rail: '5 V', note: 'The computer or charger supplies 5 V here.', target: { kind: 'component', id: 'usb' } },
        { id: 'diode', label: 'Protection diode', rail: 'just under 5 V', note: 'Most DevKit boards have a diode here. It stops current flowing back into the USB port when the board is fed from VIN. It is too small to pick out on this model.', target: null },
        { id: 'vin', label: 'VIN pin', rail: 'about 5 V', note: 'The 5 V rail on the header. It is also where an outside 5 V supply goes in when USB is not connected.', target: { kind: 'pin', id: 'VIN' } },
        { id: 'regulator', label: 'AMS1117 regulator', rail: '3.3 V', note: 'A linear regulator, usually an AMS1117 on this board. It drops the 5 V rail to 3.3 V and loses the difference as heat.', target: { kind: 'component', id: 'regulator' } },
        { id: '3v3', label: '3V3 pin', rail: '3.3 V', note: 'The regulated 3.3 V rail on the header. Sensors are powered from here.', target: { kind: 'pin', id: '3V3' } },
        { id: 'load', label: 'ESP32-WROOM-32 module', rail: '3.3 V', note: 'The chip, its flash, and the radio all run from 3.3 V.', target: { kind: 'component', id: 'module' } },
      ],
      control: { label: 'EN pin', note: 'Pulling EN low resets the ESP32. It does not switch the 3.3 V supply off.', target: { kind: 'pin', id: 'EN' } },
    },
    pico: {
      capability: 'pico.power',
      stages: [
        { id: 'usb', label: 'Micro-USB', rail: '5 V', note: 'The computer or charger supplies 5 V here.', target: { kind: 'component', id: 'usb' } },
        { id: 'vbus', label: 'VBUS pin', rail: '5 V', note: '5 V straight from the USB connector.', target: { kind: 'pin', id: 'VBUS' } },
        { id: 'diode', label: 'Schottky diode', rail: 'just under 5 V', note: 'Lets USB feed VSYS, and stops a battery on VSYS from pushing current back into USB. It is too small to pick out on this model.', target: null },
        { id: 'vsys', label: 'VSYS pin', rail: '1.8 V to 5.5 V', note: 'The main system input. A battery can be connected here instead of USB.', target: { kind: 'pin', id: 'VSYS' } },
        { id: 'regulator', label: 'RT6150 buck-boost regulator', rail: '3.3 V', note: 'A switching regulator. It makes 3.3 V whether VSYS is above or below 3.3 V.', target: { kind: 'component', id: 'regulator' } },
        { id: '3v3', label: '3V3 pin', rail: '3.3 V', note: 'The regulated 3.3 V rail on the header. Sensors are powered from here.', target: { kind: 'pin', id: '3V3' } },
        { id: 'load', label: 'RP2040 microcontroller', rail: '3.3 V', note: 'The chip and its flash run from 3.3 V.', target: { kind: 'component', id: 'rp2040' } },
      ],
      control: { label: '3V3_EN pin', note: 'Pulling 3V3_EN low switches the regulator, and so the whole board, off.', target: { kind: 'pin', id: '3V3_EN' } },
    },
  };

  // ---------------- comparison ----------------
  /**
   * The comparison rows for a list of boards.
   * @param {Lab.BoardId[]} boards
   * @param {Lab.CompareContext} ctx
   * @returns {Lab.CompareRow[]}
   */
  function matrix(boards, ctx) {
    return ROWS.map((row) => {
      /** @type {Lab.CompareRow} */
      const out = { id: row[0], label: row[1], cells: {} };
      for (const b of boards) {
        const s = SPECS[b], schema = ctx.schemas[b];
        let text = '';
        switch (row[0]) {
          case 'cpu': text = s.cpu; break;
          case 'cores': text = String(s.cores); break;
          case 'clock': text = 'Up to ' + s.clockMHz + ' MHz'; break;
          case 'flash': text = s.flash; break;
          case 'sram': text = s.sram; break;
          case 'logic': text = s.logic; break;
          case 'wireless': text = s.wireless; break;
          case 'adc': {
            const n = schema ? pinsFor(schema, 'adc').length : 0;
            text = s.adcBits + '-bit' + (schema ? ', ' + n + ' header pin' + (n === 1 ? '' : 's') : '');
            break;
          }
          case 'pwm': {
            const n = schema ? pinsFor(schema, 'pwm').length : 0;
            text = s.pwm + (schema ? ', on ' + n + ' header pins' : '');
            break;
          }
          case 'pio': text = s.pioMachines ? String(s.pioMachines) : 'None'; break;
          case 'examples': {
            const n = ctx.examples ? ctx.examples[b] : undefined;
            text = typeof n === 'number' && n >= 0 ? String(n) : 'Not available';
            break;
          }
        }
        const cap = ROW_CAPS[row[0]] ? ROW_CAPS[row[0]][b] : undefined;
        out.cells[b] = cap ? { text: text, capability: cap } : { text: text };
      }
      return out;
    });
  }

  /** @type {Lab.CompareChip[]} */
  const CHIPS = [
    { id: 'wifi', label: 'Wi-Fi Built-in', row: 'wireless', rule: 'The board has a Wi-Fi radio on it.' },
    { id: 'dual', label: 'Dual-Core', row: 'cores', rule: 'The chip has two processor cores.' },
    { id: 'pio', label: 'PIO State Machines', row: 'pio', rule: 'The chip has programmable I/O state machines.' },
    { id: 'beginner', label: 'Beginner Friendly', row: 'examples', rule: 'This lab has at least one Easy guided mission for the board.' },
  ];
  /** Does the real board have this? @param {string} chip @param {Lab.BoardId} board @param {Lab.CompareContext} ctx */
  function chipMatches(chip, board, ctx) {
    const s = SPECS[board];
    if (!s) return false;
    switch (chip) {
      case 'wifi': return s.wifi;
      case 'dual': return s.cores >= 2;
      case 'pio': return s.pioMachines > 0;
      case 'beginner': return !!(ctx.easyMissions && (ctx.easyMissions[board] || 0) > 0);
      default: return false;
    }
  }
  /** Boards that pass every chosen chip. @param {string[]} chips @param {Lab.BoardId[]} boards @param {Lab.CompareContext} ctx */
  function matching(chips, boards, ctx) {
    return boards.filter((b) => chips.every((c) => chipMatches(c, b, ctx)));
  }
  /** The capability record that says how the lab treats what a chip asks for. @param {string} chip @param {Lab.BoardId} board */
  function chipCapability(chip, board) {
    if (chip === 'wifi') return board === 'esp32' ? 'esp32.wifi' : 'pico.wireless';
    if (chip === 'pio') return board === 'pico' ? 'pico.pio' : '';
    return '';
  }

  const api = {
    SPECS: SPECS, ROWS: ROWS, FILTERS: FILTERS, POWER: POWER, CHIPS: CHIPS,
    pinMatches: pinMatches, pinsFor: pinsFor, pinCapabilities: pinCapabilities,
    matrix: matrix, chipMatches: chipMatches, matching: matching, chipCapability: chipCapability,
  };
  root.LabBoardSpecs = api;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
