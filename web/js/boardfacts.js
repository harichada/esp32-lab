/* Board facts for the lesson, quiz, and compare pages.
 * Loaded only when SIM_LESSONS, SIM_QUIZ, or SIM_COMPARE is on
 * (?lessons=1, ?quiz=1, ?compare=1). With all three off this file is not requested.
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
    viewBox: '0 0 400 300',
    // 30-pin DevKit V1, USB on the left, matching parts.js ESP_TOP / ESP_BOT.
    // Bottom from the USB: 3V3, GND, D15, D2 (GPIO2), ...
    // Top from the USB: VIN, GND, D13, ... D34 is the 12th pin (index 11).
    board: { x: 8, y: 8, w: 384, h: 284 },
    fill: '#243044',
    span: { x0: 32, pitch: 22, topY: 20, botY: 276 },
    pinCount: 15,
    decal: '<rect x="210" y="108" width="160" height="92" rx="4" fill="#11161c"/>' +
      '<text x="290" y="152" text-anchor="middle" fill="#d5dbe3" font-size="13" font-family="sans-serif">ESP32-WROOM-32</text>' +
      '<text x="290" y="172" text-anchor="middle" fill="#9aa6b2" font-size="11" font-family="sans-serif">USB on the left</text>',
    spots: [
      { id: 'i2c', x: 16, y: 28, w: 64, h: 50, label: 'I2C', groups: ['i2c'], pointsAt: { header: 'bottom', index: 10, gpio: 21 } },
      { id: 'spi', x: 88, y: 28, w: 64, h: 50, label: 'SPI', groups: ['spi'], pointsAt: { header: 'bottom', index: 14, gpio: 23 } },
      { id: 'uart', x: 160, y: 28, w: 70, h: 50, label: 'UART', groups: ['uart'], pointsAt: { header: 'bottom', index: 12, gpio: 1 } },
      { id: 'gpio34', x: 246, y: 28, w: 84, h: 50, label: 'GPIO34', groups: ['gpio', 'adc'], header: 'top', index: 11, gpio: 34 },
      { id: 'en', x: 16, y: 96, w: 58, h: 50, label: 'EN', groups: [] },
      { id: 'boot', x: 86, y: 96, w: 72, h: 50, label: 'BOOT', groups: ['gpio'], gpio: 0 },
      { id: 'usb', x: 16, y: 156, w: 58, h: 50, label: 'USB', groups: [] },
      { id: 'v33', x: 16, y: 214, w: 58, h: 50, label: '3V3', groups: ['power'], header: 'bottom', index: 0 },
      { id: 'gnd', x: 82, y: 214, w: 58, h: 50, label: 'GND', groups: ['power'], header: 'bottom', index: 1 },
      { id: 'gpio2', x: 148, y: 214, w: 76, h: 50, label: 'GPIO2', groups: ['gpio', 'adc', 'pwm'], header: 'bottom', index: 3, gpio: 2 },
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
    quiz: [
      { prompt: 'Click the BOOT button', accept: ['boot'], hint: 'BOOT is the button on the lower edge of the module, marked BOOT. It is GPIO0.' },
      { prompt: 'Click GPIO2', accept: ['gpio2'], hint: 'GPIO2 is D2, the fourth pin on the bottom header counting from the USB. It is also the blue onboard LED.' },
      { prompt: 'Click a GND pin', accept: ['gnd'], hint: 'The bottom GND is the pin after 3V3, still at the USB end. The top header has another GND after VIN.' },
      { prompt: 'Click the EN button', accept: ['en'], hint: 'The EN button resets the chip. It sits to the left of BOOT, near the USB. The EN pin is the far top-header pin.' },
      { prompt: 'Click the 3V3 pin', accept: ['v33'], hint: '3V3 is the bottom-header pin closest to the USB.' },
      { prompt: 'Click GPIO34', accept: ['gpio34'], hint: 'GPIO34 is D34, the 12th pin on the top header from the USB. It is input-only and ADC1 channel 6.' },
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
    viewBox: '0 0 400 300',
    // Pico datasheet Figure 2, rotated so the USB is on the left (pico.js TOP/BOT).
    // Bottom from the USB: pin 1 GP0, pin 2 GP1, pin 3 GND.
    // Top from the USB: pin 40 VBUS, then VSYS, GND, 3V3_EN, pin 36 3V3(OUT). Pin 31 GP26 is further along.
    board: { x: 8, y: 8, w: 384, h: 284 },
    fill: '#1f7a3a',
    span: { x0: 30, pitch: 17, topY: 20, botY: 276 },
    pinCount: 20,
    decal: '',
    spots: [
      { id: 'v33', x: 70, y: 28, w: 70, h: 50, label: '3V3', groups: ['power'], header: 'top', index: 4, pin: 36 },
      { id: 'adc', x: 160, y: 28, w: 70, h: 50, label: 'GP26', groups: ['gpio', 'adc'], header: 'top', index: 9, pin: 31 },
      { id: 'usb', x: 16, y: 88, w: 58, h: 50, label: 'USB', groups: [] },
      { id: 'bootsel', x: 86, y: 88, w: 100, h: 50, label: 'BOOTSEL', groups: [] },
      { id: 'rp2040', x: 200, y: 96, w: 110, h: 56, label: 'RP2040', groups: [] },
      { id: 'spi', x: 318, y: 96, w: 62, h: 50, label: 'SPI', groups: ['spi'], pointsAt: { header: 'top', index: 15, pin: 25 } },
      { id: 'uart', x: 16, y: 156, w: 62, h: 50, label: 'UART', groups: ['uart'], pointsAt: { header: 'bottom', index: 0, pin: 1 } },
      { id: 'led', x: 86, y: 156, w: 72, h: 50, label: 'GP25', groups: ['gpio', 'pwm'], gpio: 25 },
      { id: 'gp0', x: 16, y: 214, w: 58, h: 50, label: 'GP0', groups: ['gpio', 'pwm', 'uart'], header: 'bottom', index: 0, pin: 1 },
      { id: 'gp1', x: 82, y: 214, w: 58, h: 50, label: 'GP1', groups: ['gpio', 'uart'], header: 'bottom', index: 1, pin: 2 },
      { id: 'gnd', x: 148, y: 214, w: 58, h: 50, label: 'GND', groups: ['power'], header: 'bottom', index: 2, pin: 3 },
      { id: 'i2c', x: 214, y: 214, w: 70, h: 50, label: 'I2C', groups: ['i2c'], pointsAt: { header: 'bottom', index: 5, pin: 6 } },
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
    quiz: [
      { prompt: 'Click the BOOTSEL button', accept: ['bootsel'], hint: 'BOOTSEL is the button at the USB end of the Pico. Hold it while plugging in USB to mount the drive.' },
      { prompt: 'Click the RP2040', accept: ['rp2040'], hint: 'The RP2040 is the black chip in the middle of the green board.' },
      { prompt: 'Click a GND pin', accept: ['gnd'], hint: 'Physical pin 3 is GND. On the bottom header it comes after GP0 (pin 1) and GP1 (pin 2).' },
      { prompt: 'Click GP0', accept: ['gp0'], hint: 'GP0 is physical pin 1, the bottom pin closest to the USB.' },
      { prompt: 'Click the onboard LED', accept: ['led'], hint: 'The onboard LED is GP25 on the Pico. It is not a header pin. On Pico W the LED is pin 64.' },
      { prompt: 'Click an ADC pin', accept: ['adc'], hint: 'GP26 is ADC0, physical pin 31, on the top header. 3V3 (pin 36) is closer to the USB than GP26 is.' },
    ],
  };

  function anchor(board) {
    const span = board.span;
    const b = board.board;
    let dots = '';
    for (let i = 0; i < board.pinCount; i++) {
      const x = span.x0 + i * span.pitch;
      dots += '<circle class="learn-pin" cx="' + x + '" cy="' + span.topY + '" r="2.4"/>';
      dots += '<circle class="learn-pin" cx="' + x + '" cy="' + span.botY + '" r="2.4"/>';
    }
    board.art = '<rect class="learn-board" x="' + b.x + '" y="' + b.y + '" width="' + b.w + '" height="' + b.h + '" rx="12" fill="' + board.fill + '"/>' + (board.decal || '') + dots;
    for (const spot of board.spots) {
      const at = spot.header ? spot : spot.pointsAt;
      if (!at || at.index == null || !at.header) continue;
      spot.pinX = span.x0 + at.index * span.pitch;
      spot.pinY = at.header === 'top' ? span.topY : span.botY;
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
  function quizOk(id) {
    const board = get(id);
    if (!board) return false;
    const ids = new Set(spotIds(id));
    return board.quiz.length >= 6 && board.quiz.every((q) => q.accept.every((a) => ids.has(a)));
  }
  function diagram(id) {
    const board = get(id);
    if (!board) return '';
    let s = '<svg class="learn-svg" viewBox="' + board.viewBox + '" role="img" aria-label="' + esc(board.title) + '">';
    s += board.art;
    for (const spot of board.spots) {
      if (spot.pinX != null) {
        const ax = spot.x + spot.w / 2;
        const ay = spot.pinY < spot.y ? spot.y : spot.y + spot.h;
        s += '<line class="learn-leader" data-leader="' + esc(spot.id) + '" x1="' + ax + '" y1="' + ay + '" x2="' + spot.pinX + '" y2="' + spot.pinY + '"/>';
      }
      const pinAttr = spot.pin != null ? ' data-pin="' + spot.pin + '"' : '';
      s += '<g class="learn-spot" data-spot="' + esc(spot.id) + '"' + pinAttr + ' data-groups="' + esc((spot.groups || []).join(' ')) + '" tabindex="0" role="button" aria-label="' + esc(spot.label) + '">';
      s += '<rect x="' + spot.x + '" y="' + spot.y + '" width="' + spot.w + '" height="' + spot.h + '" rx="8"/>';
      s += '<text x="' + (spot.x + spot.w / 2) + '" y="' + (spot.y + spot.h / 2 + 4) + '" text-anchor="middle" font-size="12" font-family="sans-serif">' + esc(spot.label) + '</text>';
      s += '</g>';
    }
    s += '</svg>';
    return s;
  }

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
    panel.querySelector('#learnClose').addEventListener('click', () => { panel.hidden = true; });
    panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') panel.hidden = true; });
    return panel;
  }
  function show(title, html) {
    const panel = ensurePanel();
    if (!panel) return null;
    panel.querySelector('#learnTitle').textContent = title;
    panel.querySelector('#learnBody').innerHTML = html;
    panel.hidden = false;
    const close = panel.querySelector('#learnClose');
    if (close) close.focus();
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
      const quiz = e.target.closest && e.target.closest('[data-quiz]');
      const compare = e.target.closest && e.target.closest('[data-compare]');
      if (!learn && !quiz && !compare) return;
      e.preventDefault();
      e.stopPropagation();
      if (learn && root.Lessons) root.Lessons.open(learn.getAttribute('data-learn'));
      else if (quiz && root.Quiz) root.Quiz.open(quiz.getAttribute('data-quiz'));
      else if (compare && root.Compare) root.Compare.open();
    }, true);
  }

  const api = {
    get: get, list: list, spotIds: spotIds, quizOk: quizOk, diagram: diagram, esc: esc,
    show: show, close: close, pickBoard: pickBoard,
  };
  root.BoardFacts = api;
  root.LearnHost = host;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
