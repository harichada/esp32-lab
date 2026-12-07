/* Board facts for lessons and comparison.
 * Loaded only when SIM_LESSONS or SIM_COMPARE is on
 * (?lessons=1, ?compare=1). With both off this file is not requested.
 *
 * Sources, cited so the numbers can be checked:
 * - Espressif, ESP32 Series Datasheet (v4.3 and later): Xtensa dual-core LX6,
 *   up to 240 MHz, 520 KB SRAM, 3.0–3.6 V (3.3 V typical), GPIO34–39 input-only
 *   with no internal pulls, ADC1 on GPIO 32–39 and ADC2 on GPIO 0, 2, 4, 12–15,
 *   25–27. ADC2 readings are not reliable while Wi-Fi is running (ESP-IDF ADC docs).
 * - Espressif, ESP32-WROOM-32 datasheet: 4 MB flash is the common module variant
 *   on the 30-pin DevKit V1 this lab draws (parts.js ESP_TOP / ESP_BOT, USB at the left).
 *   Espressif's own DevKitC is a 38-pin board; the silkscreen here is the 30-pin DevKit V1.
 * - Espressif, ESP32 Technical Reference Manual: LEDC PWM, and the default Arduino-ESP32
 *   bus pins (I2C SDA GPIO21 / SCL GPIO22, VSPI MOSI 23 / MISO 19 / SCK 18, UART0 GPIO1/3,
 *   UART2 GPIO17/16). This lab does not simulate I2C, SPI, or UART traffic; the labels
 *   are the pin names only.
 * - BOOT is the GPIO0 button. Hold it low while EN (CHIP_PU) resets to enter the ROM download mode.
 * - Raspberry Pi, RP2040 datasheet: dual Cortex-M0+ at up to 133 MHz, 264 KB SRAM,
 *   30 GPIO of which the Pico brings out 26, 12-bit ADC on GP26–GP28, 3.3 V I/O
 *   that is not 5 V tolerant, 8 PWM slices (16 channels).
 * - Raspberry Pi, Pico datasheet: 2 MB QSPI flash, BOOTSEL at the USB end, onboard
 *   LED on GP25. On Pico W, GP25 is the CYW43439 SPI and the LED is the wireless
 *   GPIO that arduino-pico calls pin 64 (see parts/pico.js).
 * - Raspberry Pi list prices, raspberrypi.com: Pico $4, Pico W $6. Shop prices vary by seller.
 * Pin positions follow the same tables as the breadboard parts:
 * pico.js TOP/BOT (Pico datasheet Figure 2, rotated so USB is on the left)
 * and parts.js ESP_TOP/ESP_BOT (30-pin DevKit V1, USB on the left).
 */
(function (root) {
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  const ESP = {
    id: 'esp32',
    title: 'ESP32 DevKit V1',
    summary: 'A 30-pin DevKit built around the ESP32-WROOM-32. It runs Arduino sketches, speaks Wi-Fi and Bluetooth, and uses 3.3 V logic. USB sits on the left in this lab, the same way the part is drawn on the breadboard.',
    specs: [
      ['MCU', 'Xtensa LX6'],
      ['Cores', '2'],
      ['Clock', 'Up to 240 MHz'],
      ['Flash', '4 MB on the common WROOM-32'],
      ['RAM', '520 KB SRAM'],
      ['GPIO', 'Header pins on this 30-pin DevKit'],
      ['ADC', '12-bit SAR, ADC1 and ADC2'],
      ['PWM', 'LEDC, on the output-capable GPIO'],
      ['Wireless', 'Wi-Fi 802.11 b/g/n and Bluetooth'],
      ['Logic level', '3.3 V, not 5 V tolerant'],
      ['Typical price', 'About $6–12 for a DevKit V1'],
    ],
    pick: 'Pick the ESP32 when the project needs Wi-Fi or Bluetooth, or you already have an Arduino-ESP32 sketch.',
    pitfalls: [
      'The pins are 3.3 V. A 5 V signal on a GPIO can damage the chip. Power the DevKit from USB or VIN, and use the 3V3 pin for sensors.',
      'GPIO 34, 35, 36 (VP), and 39 (VN) are input-only. They cannot drive an LED, and they have no internal pull-up or pull-down.',
      'ADC2 (GPIO 0, 2, 4, 12, 13, 14, 15, 25, 26, and 27) shares the radio. analogRead on those pins fails while Wi-Fi is on. Use ADC1 (GPIO 32–36 and 39) for a sensor that must work with Wi-Fi.',
      'BOOT is GPIO0. Holding it while you press EN starts the serial download mode instead of your sketch. EN is the reset pin (CHIP_PU).',
    ],
    code: 'void setup() {\n  pinMode(LED_BUILTIN, OUTPUT); // GPIO2 on this DevKit\n}\nvoid loop() {\n  digitalWrite(LED_BUILTIN, HIGH);\n  delay(1000);\n  digitalWrite(LED_BUILTIN, LOW);\n  delay(1000);\n}',
    codeNote: 'LED_BUILTIN is GPIO2, the blue LED on the DevKit and the D2 pin on the bottom header.',
    examples: [
      ['blink', 'Blink'],
      ['button', 'Button + LED'],
      ['pot', 'Potentiometer to PWM'],
    ],
    missions: [
      ['esp-blink', 'Blink an external LED'],
      ['esp-button', 'Button lights an LED'],
      ['esp-serial', 'Serial hello'],
    ],
    // The top-view bake and its callouts use the same local coordinates as the simulator part.
    viewBox: '-66 -39 238 165',
    board: { x: -32, y: -12, w: 192, h: 114 },
    span: { x0: 0, pitch: 10, topY: 0, botY: 90 },
    spots: [
      { id: 'bridge', label: 'CP2102', x: 12, y: -36, w: 42, at: [40, 51], note: 'USB-to-serial bridge.' },
      { id: 'module', label: 'WROOM-32', x: 59, y: -36, w: 57, at: [98, 18], note: 'The ESP32 module sits under the metal shield.' },
      { id: 'gpio34', label: 'GPIO34', x: 122, y: -36, w: 44, groups: ['gpio', 'adc'], header: 'top', index: 11, gpio: 34, note: 'Input-only GPIO on ADC1.' },
      { id: 'en', label: 'EN', x: -61, y: 8, w: 27, at: [2.5, 20], note: 'Reset button.' },
      { id: 'usb', label: 'USB', x: -63, y: 36, w: 29, at: [-21, 45], note: 'Micro-USB connector for power and programming.' },
      { id: 'boot', label: 'BOOT', x: -65, y: 67, w: 32, groups: ['gpio'], gpio: 0, at: [2.5, 70], note: 'GPIO0 button. Hold during reset to enter download mode.' },
      { id: 'v33', label: '3V3', x: -28, y: 104, w: 26, groups: ['power'], header: 'bottom', index: 0, note: 'Regulated 3.3 V output.' },
      { id: 'gnd', label: 'GND', x: 0, y: 104, w: 26, groups: ['power'], header: 'bottom', index: 1, note: 'Ground, next to 3V3 on this header.' },
      { id: 'gpio2', label: 'GPIO2', x: 28, y: 104, w: 39, groups: ['gpio', 'adc', 'pwm'], header: 'bottom', index: 3, gpio: 2, note: 'D2 on the header; also drives the onboard blue LED.' },
      { id: 'i2c', label: 'I2C', x: 73, y: 104, w: 27, groups: ['i2c'], pointsAt: { header: 'bottom', index: 10, gpio: 21 }, note: 'GPIO21 (SDA), the default I2C data pin.' },
      { id: 'uart', label: 'UART', x: 103, y: 104, w: 32, groups: ['uart'], pointsAt: { header: 'bottom', index: 12, gpio: 1 }, note: 'TX0 (GPIO1), the USB serial transmit pin.' },
      { id: 'spi', label: 'SPI', x: 139, y: 104, w: 28, groups: ['spi'], pointsAt: { header: 'bottom', index: 14, gpio: 23 }, note: 'GPIO23 (MOSI), the default VSPI data output.' },
    ],
    groups: [
      { id: 'power', name: 'Power', text: '3V3 is the regulated 3.3 V output. VIN is the 5 V USB input after the diode. GND is the two ground pins on the headers.' },
      { id: 'gpio', name: 'GPIO', text: 'D2 is GPIO2. BOOT is GPIO0. Most other D pins are GPIO of the same number. VP is GPIO36 and VN is GPIO39.' },
      { id: 'adc', name: 'ADC', text: 'ADC1 is GPIO 32, 33, 34, 35, 36, and 39. ADC2 is GPIO 0, 2, 4, 12, 13, 14, 15, 25, 26, and 27. analogRead on GPIO34 is the pot mission.' },
      { id: 'pwm', name: 'PWM', text: 'LEDC can pulse the output-capable GPIO. analogWrite on GPIO25 dims an LED. Input-only pins cannot do PWM.' },
      { id: 'i2c', name: 'I2C', text: 'Arduino-ESP32 defaults to SDA on GPIO21 and SCL on GPIO22. This lab does not simulate I2C, but those are the labeled pins.' },
      { id: 'spi', name: 'SPI', text: 'The usual VSPI pins are MOSI GPIO23, MISO GPIO19, and SCK GPIO18. SPI is labeled here and not simulated.' },
      { id: 'uart', name: 'UART', text: 'UART0 is TX0 (GPIO1) and RX0 (GPIO3), the USB serial port. UART2 is TX2 (GPIO17) and RX2 (GPIO16).' },
    ],
  };

  const PICO = {
    id: 'pico',
    title: 'Raspberry Pi Pico',
    summary: 'A board built on the RP2040. The Pico in this lab has USB on the left, GP0 at the lower-left header pin, and the onboard LED on GP25. It has no radio. Pico W adds Wi-Fi, and that moves the LED off GP25.',
    specs: [
      ['MCU', 'RP2040, Cortex-M0+'],
      ['Cores', '2'],
      ['Clock', 'Up to 133 MHz'],
      ['Flash', '2 MB on the Pico board'],
      ['RAM', '264 KB SRAM'],
      ['GPIO', '26 GPIO on the headers (GP0–GP22, GP26–GP28)'],
      ['ADC', '3 channels, 12-bit, on GP26–GP28'],
      ['PWM', '16 channels (8 slices)'],
      ['Wireless', 'None on Pico. Pico W adds Wi-Fi 4'],
      ['Logic level', '3.3 V, not 5 V tolerant'],
      ['Typical price', 'List price about $4 for Pico and about $6 for Pico W. Prices vary by seller.'],
    ],
    pick: 'Pick the Pico when you want a small board and you do not need Wi-Fi. Pick Pico W when you do.',
    pitfalls: [
      'Every GPIO is 3.3 V. Do not feed a 5 V signal into a pin.',
      'The green onboard LED is GP25 on the Pico, and GP25 is not a header pin. On Pico W that GPIO talks to the radio, and the LED is the wireless chip pin that Arduino calls pin 64.',
      'Only GP26, GP27, and GP28 are ADC inputs. analogRead on any other GP pin does not measure a voltage.',
      'Hold BOOTSEL while plugging in USB to mount the board as a drive. RUN resets the RP2040. This model does not halt the sketch on RUN.',
    ],
    code: 'const LED_PIN = 15; // GP15, physical pin 20\nfunction setup() {\n  pinMode(LED_PIN, OUTPUT);\n  pinMode(LED_BUILTIN, OUTPUT); // GP25 on Pico, pin 64 on Pico W\n}\nfunction loop() {\n  digitalWrite(LED_PIN, HIGH);\n  digitalWrite(LED_BUILTIN, HIGH);\n  delay(1000);\n  digitalWrite(LED_PIN, LOW);\n  digitalWrite(LED_BUILTIN, LOW);\n  delay(1000);\n}',
    codeNote: 'The external LED is on GP15. LED_BUILTIN blinks the onboard LED: GP25 on Pico, pin 64 on Pico W.',
    examples: [
      ['pico-blink', 'Pico Blink'],
      ['pico-button', 'Pico button'],
      ['pico-pot', 'Pico pot'],
    ],
    missions: [
      ['pico-blink', 'Blink GP15 and the onboard LED'],
      ['pico-button', 'Button on GP15'],
      ['pico-ldr', 'Light sensor on GP26'],
    ],
    viewBox: '-69 -40 285 151',
    board: { x: -34, y: -12, w: 244, h: 94 },
    span: { x0: 0, pitch: 10, topY: 0, botY: 70 },
    spots: [
      { id: 'bootsel', label: 'BOOTSEL', x: -48, y: -37, w: 58, at: [28, 48], note: 'Hold this button while connecting USB to enter the bootloader.' },
      { id: 'v33', label: '3V3', x: 17, y: -37, w: 31, groups: ['power'], header: 'top', index: 4, pin: 36, note: 'Pin 36, the regulated 3.3 V output.' },
      { id: 'adc', label: 'GP26', x: 61, y: -37, w: 38, groups: ['gpio', 'adc'], header: 'top', index: 9, pin: 31, note: 'Pin 31, the ADC0 analog input.' },
      { id: 'rp2040', label: 'RP2040', x: 112, y: -37, w: 49, at: [102, 24], note: 'The dual-core microcontroller.' },
      { id: 'spi', label: 'SPI', x: 176, y: -37, w: 31, groups: ['spi'], pointsAt: { header: 'top', index: 15, pin: 25 }, note: 'GP19 (pin 25), the default SPI data output (MOSI).' },
      { id: 'usb', label: 'USB', x: -67, y: 24, w: 31, at: [-23, 35], note: 'Micro-USB connector for power and programming.' },
      { id: 'led', label: 'LED', x: -65, y: 56, w: 29, groups: ['gpio', 'pwm'], gpio: 25, at: [9, 53], note: 'The onboard LED is on GP25 on the non-wireless Pico.' },
      { id: 'gp0', label: 'GP0 / TX', x: -60, y: 85, w: 54, groups: ['gpio', 'pwm', 'uart'], header: 'bottom', index: 0, pin: 1, note: 'Pin 1, the default UART transmit pin.' },
      { id: 'gp1', label: 'GP1 / RX', x: -3, y: 85, w: 54, groups: ['gpio', 'uart'], header: 'bottom', index: 1, pin: 2, note: 'Pin 2, the default UART receive pin.' },
      { id: 'gnd', label: 'GND', x: 54, y: 85, w: 32, groups: ['power'], header: 'bottom', index: 2, pin: 3, note: 'Pin 3, ground.' },
      { id: 'i2c', label: 'I2C', x: 89, y: 85, w: 31, groups: ['i2c'], pointsAt: { header: 'bottom', index: 5, pin: 6 }, note: 'GP4 (pin 6), the default I2C data pin (SDA).' },
      { id: 'crystal', label: 'Crystal', x: 148, y: 85, w: 48, at: [122.5, 44], note: '12 MHz crystal.' },
    ],
    groups: [
      { id: 'power', name: 'Power', text: 'VBUS is 5 V from USB. VSYS is about 4.6 V after the diode. 3V3 is the regulator output, physical pin 36. Several GND pins share one ground, including AGND.' },
      { id: 'gpio', name: 'GPIO', text: 'GP0 is physical pin 1. GP15 is physical pin 20. GP16 is physical pin 21. The headers skip GP23–GP25; GP25 is the onboard LED.' },
      { id: 'adc', name: 'ADC', text: 'GP26, GP27, and GP28 are ADC0, ADC1, and ADC2. The chip measures 12 bits. analogRead in this lab returns 10 bits (0–1023).' },
      { id: 'pwm', name: 'PWM', text: 'Any GPIO can be a PWM output. There are 16 channels. The blink sketch pulses GP15 and the onboard LED as plain on and off.' },
      { id: 'i2c', name: 'I2C', text: 'In the arduino-pico core the default Wire pins are GP4 (SDA) and GP5 (SCL), physical pins 6 and 7. The RP2040 can route I2C to other GPIO. I2C is labeled here and not simulated.' },
      { id: 'spi', name: 'SPI', text: 'arduino-pico’s default SPI pins are GP19 (MOSI), GP16 (MISO), and GP18 (SCK). SPI is not simulated.' },
      { id: 'uart', name: 'UART', text: 'arduino-pico’s default Serial1 pins are GP0 (TX, physical pin 1) and GP1 (RX, physical pin 2). UART is not simulated.' },
    ],
  };

  function anchor(board) {
    const span = board.span;
    for (const spot of board.spots) {
      const pin = spot.pointsAt || spot;
      spot.h = board.id === 'esp32' ? 20 : 24;
      [spot.pinX, spot.pinY] = spot.at || [span.x0 + pin.index * span.pitch, pin.header === 'top' ? span.topY : span.botY];
    }
  }
  anchor(ESP);
  anchor(PICO);

  const BY_ID = { esp32: ESP, pico: PICO };

  function get(id) { return BY_ID[id] || null; }
  function list() { return [ESP, PICO]; }
  function spotIds(id) {
    const board = get(id);
    return board ? board.spots.map((s) => s.id) : [];
  }
  function diagram(id) {
    const board = get(id);
    if (!board) return '';
    const b = board.board;
    let s = '<svg class="learn-svg learn-plate" data-map="' + board.id + '" viewBox="' + board.viewBox +
      '" role="group" aria-label="' + esc(board.title) + ', labeled top view, USB on the left">' +
      '<image href="assets/boards/' + board.id + '-top.webp?v=1" x="' + b.x + '" y="' + b.y +
      '" width="' + b.w + '" height="' + b.h + '" aria-hidden="true"/>';
    for (const spot of board.spots) {
      const cx = spot.x + spot.w / 2, cy = spot.y + spot.h / 2;
      const left = spot.x + spot.w <= b.x && spot.y < b.y + b.h && spot.y + spot.h > b.y;
      const ax = left ? spot.x + spot.w : cx, ay = left ? cy : spot.y < b.y ? spot.y + spot.h : spot.y;
      const pinAttr = spot.pin != null ? ' data-pin="' + spot.pin + '"' : '';
      s += '<g class="learn-spot" data-spot="' + spot.id + '"' + pinAttr + ' data-groups="' + (spot.groups || []).join(' ') + '">' +
        '<path class="learn-leader-rim" d="M' + ax + ' ' + ay + 'L' + spot.pinX + ' ' + spot.pinY + '"/>' +
        '<line class="learn-leader" data-leader="' + spot.id + '" x1="' + ax + '" y1="' + ay + '" x2="' + spot.pinX + '" y2="' + spot.pinY + '"/>' +
        '<circle cx="' + spot.pinX + '" cy="' + spot.pinY + '" r="1.85"/>' +
        '<g tabindex="0" role="button" aria-pressed="false" aria-label="' + esc(spot.label + ': ' + spot.note) + '">' +
        '<rect x="' + spot.x + '" y="' + spot.y + '" width="' + spot.w + '" height="' + spot.h + '" rx="3"/>' +
        '<text x="' + cx + '" y="' + cy + '" text-anchor="middle" dominant-baseline="central">' + esc(spot.label) + '</text></g></g>';
    }
    s += '</svg>';
    return s;
  }

  let opener = null;
  function ensurePanel() {
    const doc = root.document;
    if (!doc) return null;
    let panel = doc.getElementById('learnPanel');
    if (panel) return panel;
    panel = doc.createElement('section');
    panel.id = 'learnPanel';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-labelledby', 'learnTitle');
    panel.innerHTML = '<header><h2 id="learnTitle"></h2><button type="button" id="learnClose">Close</button></header><div id="learnBody"></div>';
    doc.body.appendChild(panel);
    const dismiss = () => {
      panel.hidden = true;
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    };
    panel.querySelector('#learnClose').addEventListener('click', dismiss);
    panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); dismiss(); } });
    return panel;
  }
  function show(title, html) {
    const panel = ensurePanel();
    if (!panel) return null;
    if (panel.hidden) opener = root.document.activeElement;
    panel.querySelector('#learnTitle').textContent = title;
    panel.querySelector('#learnBody').innerHTML = html;
    panel.hidden = false;
    panel.scrollTop = 0;
    const close = panel.querySelector('#learnClose');
    if (close) close.focus({ preventScroll: true });
    return panel;
  }
  function close() {
    const panel = root.document && root.document.getElementById('learnPanel');
    if (panel) panel.hidden = true;
  }
  function pickBoard(id) {
    if (id !== 'esp32' && id !== 'pico') return;
    if (root.Boards) {
      if (root.Boards.clearBoardQuery) root.Boards.clearBoardQuery();
      if (root.Boards.remember) root.Boards.remember(id);
    }
    close();
    const ui = root.document && root.document.documentElement.dataset.ui;
    if (ui === '3' && root.UI3 && root.UI3.setHome) { root.UI3.setHome(true); return; }
    if (ui === '2') {
      const start = root.document.getElementById('ui2Start');
      if (start) start.hidden = true;
      const examples = root.document.getElementById('ui2Examples');
      if (examples) { examples.click(); return; }
    }
    if (root.Boards && root.Boards.mount) root.Boards.mount();
  }

  const cardFns = [];
  const barFns = [];
  function refresh() {
    const doc = root.document;
    if (!doc) return;
    if (root.Boards && root.Boards.refreshHome) root.Boards.refreshHome();
    const home = doc.getElementById('ui3home');
    if (home && !home.hidden && root.UI3 && root.UI3.setHome) root.UI3.setHome(true);
  }
  const host = {
    contribute(part) {
      if (part && part.card) cardFns.push(part.card);
      if (part && part.bar) barFns.push(part.bar);
      refresh();
    },
    forCard(id) { return cardFns.map((fn) => fn(id) || '').join(''); },
    bar() { return barFns.map((fn) => fn() || '').join(''); },
    attach(container, choice) {
      if (!container || !choice || choice.step === 'pick') return;
      const board = choice.board || 'esp32';
      let slot = container.querySelector(':scope > .learn-injected');
      if (!slot) {
        slot = root.document.createElement('div');
        slot.className = 'learn-injected';
        container.insertBefore(slot, container.firstChild);
      }
      const links = host.forCard(board);
      const bar = host.bar();
      slot.innerHTML = (bar ? '<div class="learn-bar">' + bar + '</div>' : '') +
        (links ? '<div class="learn-card-links">' + links + '</div>' : '');
    },
  };

  if (root.document) {
    root.document.addEventListener('click', (e) => {
      const learn = e.target.closest && e.target.closest('[data-learn]');
      const compare = e.target.closest && e.target.closest('[data-compare]');
      if (!learn && !compare) return;
      e.preventDefault();
      e.stopPropagation();
      if (learn && root.Lessons) root.Lessons.open(learn.getAttribute('data-learn'));
      else if (compare && root.Compare) root.Compare.open();
    }, true);
  }

  const api = {
    get: get, list: list, spotIds: spotIds, diagram: diagram, esc: esc,
    show: show, close: close, pickBoard: pickBoard,
  };
  root.BoardFacts = api;
  root.LearnHost = host;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
