/* What the lab really emulates, as data. The wording follows the About panel
 * ("What is emulated — honestly", app.js) and the header of parts/pico.js.
 * Status values: fully_implemented, partially_emulated, visual_only, unsupported. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);

  /** @type {Lab.Capability[]} */
  const LIST = [
    { id: 'esp32.firmware', board: 'esp32', label: 'Arduino C++ firmware', status: 'fully_implemented',
      note: 'Your sketch is compiled on the server with arduino-cli and runs in Espressif’s QEMU.' },
    { id: 'esp32.gpio', board: 'esp32', label: 'Digital GPIO', status: 'fully_implemented',
      note: 'Pin writes reach the circuit solver and the solved level is read back in lock-step.' },
    { id: 'esp32.uart0', board: 'esp32', label: 'UART0 serial', status: 'fully_implemented',
      note: 'UART0 is connected to the Serial tab.' },
    { id: 'esp32.adc', board: 'esp32', label: 'ADC', status: 'partially_emulated',
      note: 'analogRead returns the solved pin voltage. ADC noise is not modelled.' },
    { id: 'esp32.pwm', board: 'esp32', label: 'LEDC PWM', status: 'partially_emulated',
      note: 'Duty is applied as an average drive. The per-cycle waveform is not modelled.' },
    { id: 'esp32.wifi', board: 'esp32', label: 'Wi-Fi', status: 'partially_emulated',
      note: 'WiFi.begin() brings up a real lwIP stack over an emulated Ethernet link. The 802.11 radio is not emulated: no scan, RSSI, or access point.' },
    { id: 'esp32.rmt', board: 'esp32', label: 'RMT transmit (IR)', status: 'fully_implemented',
      note: 'RMT transmit items and the carrier are forwarded, decoded, and delivered only if the IR LED conducts in the solved circuit.' },
    { id: 'esp32.bluetooth', board: 'esp32', label: 'Bluetooth', status: 'unsupported',
      note: 'Bluetooth is not modelled.' },
    { id: 'esp32.analog-extras', board: 'esp32', label: 'Touch, DAC, hall sensor', status: 'unsupported',
      note: 'Touch pins, the DAC, the hall sensor, and deep-sleep currents are not modelled.' },
    { id: 'esp32.usb-uart', board: 'esp32', label: 'USB-to-UART bridge', status: 'visual_only',
      note: 'The bridge chip is drawn on the board. Serial data goes straight from UART0 to the Serial tab.' },
    { id: 'esp32.regulator', board: 'esp32', label: '3.3 V regulator', status: 'visual_only',
      note: 'The regulator is drawn on the board. Its dropout and heating are not modelled.' },
    { id: 'esp32.buttons', board: 'esp32', label: 'EN and BOOT buttons', status: 'visual_only',
      note: 'The buttons are drawn on the board and cannot be pressed in this view. Use Run and Stop to restart the firmware.' },
    { id: 'pico.firmware', board: 'pico', label: 'Sketch runtime', status: 'partially_emulated',
      note: 'A JavaScript Pico sketch runs in the in-browser JavaScript runtime (pinMode, digitalWrite, digitalRead, analogRead, analogWrite, delay, Serial) and is not compiled to RP2040 code. A Pico project set to Arduino C++ is compiled for the RP2040 and runs on an in-browser emulator of the chip: digital pins, timing, UART and USB Serial work there, and analog input, PWM, I2C, SPI, PIO and the second core do not yet. Neither runs in QEMU.' },
    { id: 'pico.gpio', board: 'pico', label: 'Digital GPIO', status: 'partially_emulated',
      note: 'Pin calls from the JavaScript runtime drive the circuit solver. RP2040 pad timing is not modelled.' },
    { id: 'pico.adc', board: 'pico', label: 'ADC', status: 'partially_emulated',
      note: 'analogRead returns the solved voltage on GP26 to GP28, 10-bit by default as in the arduino-pico core.' },
    { id: 'pico.pwm', board: 'pico', label: 'PWM', status: 'partially_emulated',
      note: 'analogWrite in the JavaScript runtime applies the duty as an average drive. PWM slices, frequency, and the waveform are not modelled, and analogWriteFreq, analogWriteRange, and analogWriteResolution are not provided.' },
    { id: 'pico.pio', board: 'pico', label: 'PIO state machines', status: 'unsupported',
      note: 'PIO is not modelled.' },
    { id: 'pico.wireless', board: 'pico', label: 'Pico W radio', status: 'unsupported',
      note: 'The Pico W radio is not modelled. Only its onboard LED pin is.' },
    { id: 'pico.power', board: 'pico', label: 'Power circuitry', status: 'visual_only',
      note: 'The regulator, flash, and crystal are drawn on the board and are not simulated.' },
    { id: 'pico.bootsel', board: 'pico', label: 'BOOTSEL button', status: 'visual_only',
      note: 'The button is drawn on the board and cannot be pressed in this view.' },
    { id: 'model.board', board: 'all', label: '3D board model', status: 'visual_only',
      note: 'The model is drawn from published dimensions. The copper shown in X-ray mode is an illustration, not the maker’s artwork.' },
  ];

  const STATUS_LABEL = {
    fully_implemented: 'Fully implemented',
    partially_emulated: 'Partially emulated',
    visual_only: 'Visual only',
    unsupported: 'Not supported',
  };

  /** @param {string} id @returns {Lab.Capability | null} */
  function get(id) { return LIST.find((c) => c.id === id) || null; }
  /** @param {Lab.BoardId} board @returns {Lab.Capability[]} */
  function forBoard(board) { return LIST.filter((c) => c.board === board || c.board === 'all'); }
  /** @param {Lab.CapabilityStatus} status */
  function label(status) { return STATUS_LABEL[status] || String(status); }

  const api = { LIST: LIST, get: get, forBoard: forBoard, label: label, STATUSES: Object.keys(STATUS_LABEL) };
  root.LabCapabilities = api;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
