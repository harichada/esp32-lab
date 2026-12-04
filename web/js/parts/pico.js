/* Raspberry Pi Pico / Pico W. The flag defaults on.
 *
 * No query and no meta means the board is on, and the page loads this file.
 * ?pico=0 or <meta name="pico" content="0"> (SIM_PICO=0) is the kill switch:
 * the script stays out, and a saved Pico project still loads it for that visit.
 *
 * Pin numbers follow the arduino-pico core. The sketch is the existing
 * JavaScript runtime (pinMode, digitalWrite, digitalRead, analogRead, delay,
 * Serial), not MicroPython and not QEMU. analogRead is 10-bit by default:
 * the RP2040 measures 12 bits and the core shifts the result.
 *
 * The onboard LED is GP25 on the Pico. GP25 is not a header pin. On Pico W
 * that GPIO is the wireless SPI, and the LED is on the CYW43439. arduino-pico
 * calls that LED pin 64. This module lights pin 64; it does not model the radio.
 *
 * Raspberry Pi 4 and 5 are a later board. They are Linux computers, so they
 * need their own 40-pin header and a Python GPIO runtime. They do not belong
 * on this microcontroller path. */
(function (root) {
  const ON = { '1': 1, 'true': 1, 'yes': 1, 'on': 1 };
  const OFF = { '0': 1, 'false': 1, 'no': 1, 'off': 1 };
  const G = 10;
  const LED_GPIO = 25;
  const LED_W = 64;
  const ADC = { 26: 0, 27: 1, 28: 2 };
  // Official pinout (datasheet Figure 2, USB at the top): pin 1 / GP0 is the
  // upper-left corner, pins 1–20 run down the left edge, pin 21 / GP16 is the
  // lower-right, and pin 40 / VBUS is the upper-right.
  // Rotated 90° counter-clockwise so the USB connector is on the left:
  //   upper-left  (top row, USB end)  = VBUS, pin 40
  //   lower-left  (bottom row, USB end) = GP0, pin 1
  //   upper-right = GP16, pin 21
  //   lower-right = GP15, pin 20
  //   pin 3 GND is the third bottom pin from the USB
  //   GP28 is the seventh top pin from the USB
  // The two rows are 0.7" (70 px) apart so the board straddles the breadboard channel.
  const TOP = ['VBUS', 'VSYS', 'GND.4', '3V3_EN', '3V3', 'ADC_VREF', 'GP28', 'AGND', 'GP27', 'GP26', 'RUN', 'GP22', 'GND.2', 'GP21', 'GP20', 'GP19', 'GP18', 'GND.3', 'GP17', 'GP16'];
  const BOT = ['GP0', 'GP1', 'GND', 'GP2', 'GP3', 'GP4', 'GP5', 'GND.5', 'GP6', 'GP7', 'GP8', 'GP9', 'GND.6', 'GP10', 'GP11', 'GP12', 'GP13', 'GND.7', 'GP14', 'GP15'];
  const GROUNDS = ['GND', 'GND.2', 'GND.3', 'GND.4', 'GND.5', 'AGND', 'GND.6', 'GND.7'];

  function truthy(v) { return !!ON[String(v == null ? '' : v).trim().toLowerCase()]; }
  function falsy(v) { return !!OFF[String(v == null ? '' : v).trim().toLowerCase()]; }

  function enabled(doc, search) {
    if (api._force === true) return true;
    if (api._force === false) return false;
    let q = search;
    if (q == null) {
      try { q = (typeof location !== 'undefined' && location && location.search) || ''; } catch (e) { q = ''; }
    }
    let param = '';
    try { param = new URLSearchParams(String(q || '')).get('pico') || ''; } catch (e) { param = ''; }
    if (truthy(param)) return true;
    if (falsy(param)) return false;
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (d && d.querySelector) {
      const meta = d.querySelector('meta[name="pico"]');
      if (meta) {
        const content = meta.getAttribute('content');
        if (falsy(content)) return false;
        if (truthy(content)) return true;
      }
    }
    return true;
  }

  function gpioOf(name) { const m = /^GP(\d+)$/.exec(name || ''); return m ? +m[1] : -1; }
  function isPicow(p) { return !!(p && p.props && p.props.variant === 'picow'); }
  function isWlPin(p, g) { return isPicow(p) && (+g === LED_W); }
  function ledBuiltin(p) { return isPicow(p) ? LED_W : LED_GPIO; }
  function headerPins() {
    return [...TOP.map((n, i) => ({ name: n, x: i * G, y: 0 })), ...BOT.map((n, i) => ({ name: n, x: i * G, y: 70 }))];
  }
  function silk(name) {
    if (name === 'GND' || name.indexOf('GND.') === 0) return 'GND';
    if (name === 'ADC_VREF') return 'VREF';
    if (name === '3V3_EN') return '3V3EN';
    return name;
  }
  function adcBits(rt) {
    const b = rt && rt.adcBits;
    if (b === undefined || b === null || !isFinite(+b)) return 10;
    return Math.max(1, Math.min(12, b | 0));
  }

  function writeLed(p, rt, g, v) {
    if (!isWlPin(p, g)) return false;
    const level = v ? 1 : 0;
    if (rt.wlLed !== level) { rt.wlLed = level; rt.version++; }
    return true;
  }
  function modeLed(p, rt, g, m) {
    if (!isWlPin(p, g)) return false;
    rt.wlOut = m === 'OUTPUT' || m === 1 || m === 3;
    rt.version++;
    return true;
  }
  function readLed(rt) { return rt && rt.wlLed ? 1 : 0; }
  function setReadResolution(rt, bits) {
    if (!rt) return;
    let b = bits | 0;
    if (b < 1) b = 1;
    if (b > 12) b = 12;
    rt.adcBits = b;
  }
  function analogRead(sim, p, g) {
    const gpio = +g;
    if (ADC[gpio] === undefined) return 0;
    const v = Math.max(0, Math.min(3.3, sim.pinVoltageGpio(p, gpio) || 0));
    const raw = Math.round(v / 3.3 * 4095);
    const shift = 12 - adcBits(sim.espRuntime(p));
    return shift > 0 ? (raw >> shift) : raw;
  }
  function analogMilliVolts(sim, p, g) {
    const gpio = +g;
    if (ADC[gpio] === undefined) return 0;
    const v = Math.max(0, Math.min(3.3, sim.pinVoltageGpio(p, gpio) || 0));
    return Math.round(v * 1000);
  }

  function sample(sim, p) {
    const rt = sim.espRuntime(p);
    const C = sim.circuit;
    rt.pinV = rt.pinV || [];
    for (const pin of headerPins()) {
      const g = gpioOf(pin.name);
      if (g < 0) continue;
      const n = sim.pinNet.get(p.id + ':' + pin.name);
      const v = n > 0 && C ? C.v(n) : 0;
      const prev = rt.pinInput[g];
      rt.pinInput[g] = v > 2.0 ? 1 : v < 1.3 ? 0 : prev;
      const ps = rt.pins[g];
      rt.pinLevel[g] = ps && ps.out ? (ps.pwm !== undefined ? ps.pwm : ps.level) : 0;
      rt.pinV[g] = v;
    }
    const ledPin = rt.pins[LED_GPIO];
    rt.pinLevel[LED_GPIO] = ledPin && ledPin.out ? (ledPin.pwm !== undefined ? ledPin.pwm : ledPin.level) : 0;
    const bright = isPicow(p) ? (rt.wlLed ? 1 : 0) : (rt.pinLevel[LED_GPIO] || 0);
    const st = sim.partState(p);
    st.led = bright > 0.05 ? 1 : 0;
    st.ledBright = bright;
    st.pinLevel = rt.pinLevel;
  }

  function svg(p, st) {
    const on = st && st.led ? 1 : 0;
    const glow = on ? '#39ff6a' : '#14381c';
    let s = `<rect x="-16" y="-8" width="222" height="86" rx="5" fill="#1f7a3a" stroke="#0d3d1c" stroke-width="1.2"/>`;
    s += `<rect x="-12" y="-4" width="214" height="78" rx="3" fill="#249143" stroke="#176b30" stroke-width=".6"/>`;
    s += `<rect x="-30" y="22" width="18" height="26" rx="2" fill="#c0c6ce" stroke="#6a727c" stroke-width=".6"/>`;
    s += `<rect x="-30" y="28" width="8" height="14" rx="1" fill="#8d96a1"/>`;
    s += `<rect x="78" y="22" width="42" height="26" rx="2" fill="#111814" stroke="#2a3a30" stroke-width=".5"/>`;
    s += `<text x="99" y="38" text-anchor="middle" fill="#d5e8d8" font-size="5" font-family="sans-serif">RP2040</text>`;
    s += `<text x="36" y="20" fill="#e9fff0" font-size="7" font-family="sans-serif" font-weight="700">Raspberry Pi Pico</text>`;
    if (isPicow(p)) s += `<text x="168" y="18" fill="#e9fff0" font-size="6" font-family="sans-serif">W</text>`;
    s += `<circle class="pico-led" data-led="1" data-on="${on}" cx="36" cy="40" r="3.4" fill="${glow}" stroke="#06210e" stroke-width=".5"/>`;
    s += `<text x="36" y="52" text-anchor="middle" fill="#e9fff0" font-size="4.5" font-family="sans-serif">LED</text>`;
    const row = (names, y, ty, anchor) => names.forEach((n, i) => {
      s += `<rect x="${i * G - 3.2}" y="${y - 3.2}" width="6.4" height="6.4" rx="1" fill="#d7b15a" stroke="#7a6230" stroke-width=".4" class="pin" data-pin="${n}"/>`;
      s += `<text x="${i * G}" y="${ty}" text-anchor="${anchor}" fill="#f4fff6" font-size="4.2" font-family="sans-serif" transform="rotate(-90 ${i * G} ${ty})">${silk(n)}</text>`;
    });
    row(TOP, 0, 12, 'end');
    row(BOT, 70, 58, 'start');
    return s;
  }

  function info(name) {
    const g = gpioOf(name);
    if (g >= 0) {
      const t = ['GP' + g];
      if (ADC[g] !== undefined) t.push('ADC' + ADC[g] + ' (12-bit, analogRead defaults to 10-bit)');
      return t.join(' · ');
    }
    if (name === 'GND' || String(name).indexOf('GND') === 0 || name === 'AGND') return name === 'AGND' ? 'Analog ground, tied to GND' : 'Ground';
    const notes = {
      '3V3': '3.3 V from the on-board regulator',
      VBUS: '5 V from the USB connector',
      VSYS: 'System supply, about 4.6 V from USB through the Schottky diode',
      RUN: 'Reset, pulled up to 3V3. This model does not halt the sketch.',
      '3V3_EN': 'Regulator enable, pulled up to VSYS',
      ADC_VREF: 'ADC reference, tied to 3V3 on this board',
    };
    return notes[name] || name;
  }

  const part = {
    type: 'pico',
    label: 'Raspberry Pi Pico',
    cat: 'Boards',
    layer: 1,
    keywords: 'raspberry pi pico w rp2040 picow',
    props: { power: 'usb', variant: 'pico' },
    edit: [
      { k: 'power', label: 'Power', t: 'sel', opts: ['usb', 'ext'] },
      { k: 'variant', label: 'Variant', t: 'sel', opts: ['pico', 'picow'] },
    ],
    groundPins: [['GND', 3]],
    pins: headerPins,
    size: () => ({ w: 200, h: 78 }),
    groups() { return [GROUNDS.slice()]; },
    svg, info,
    warn(p, cx) {
      const rt = cx.esp(p), out = [];
      for (const pin of headerPins()) {
        const g = gpioOf(pin.name); if (g < 0) continue;
        const ps = rt.pin(g); if (!ps || !ps.out) continue;
        const v = ps.pwm !== undefined ? 3.3 * ps.pwm : (ps.level ? 3.3 : 0);
        const i = (v - cx.pinV(p, pin.name)) / 40;
        if (Math.abs(i) > 0.04) out.push(`${pin.name} ${Math.abs(i) > 0.06 ? 'SHORT CIRCUIT' : 'over-current'}: ${Math.abs(i * 1000).toFixed(0)} mA`);
      }
      if (p.props.power === 'usb' && cx.pinV(p, '3V3') < 2.7) out.push('3V3 rail collapsed — short circuit on 3V3?');
      return out.join('; ');
    },
    stamp(p, cx) {
      const gnd = cx.node(p, 'GND');
      for (let i = 1; i < GROUNDS.length; i++) cx.join(gnd, cx.node(p, GROUNDS[i]));
      cx.markGround(gnd);
      const v33 = cx.node(p, '3V3');
      const vbus = cx.node(p, 'VBUS');
      const vsys = cx.node(p, 'VSYS');
      if (p.props.power !== 'ext') {
        cx.add({ kind: 'V', a: vbus, b: gnd, v: 5, rs: 0.2, tag: 'picovbus' }, p);
        cx.add({ kind: 'V', a: vsys, b: gnd, v: 4.65, rs: 0.3, tag: 'picovsys' }, p);
        cx.add({ kind: 'V', a: v33, b: gnd, v: 3.3, rs: 0.3, tag: 'pico3v3' }, p);
      } else {
        cx.add({ kind: 'R', a: v33, b: gnd, r: 3.3 / 0.04, tag: 'picoload' }, p);
      }
      cx.add({ kind: 'R', a: cx.node(p, 'RUN'), b: v33, r: 50e3 }, p);
      cx.add({ kind: 'R', a: cx.node(p, '3V3_EN'), b: vsys, r: 100e3 }, p);
      cx.add({ kind: 'R', a: cx.node(p, 'ADC_VREF'), b: v33, r: 100 }, p);
      const rt = cx.esp(p);
      for (const pin of headerPins()) {
        const g = gpioOf(pin.name); if (g < 0) continue;
        const nd = cx.node(p, pin.name), ps = rt.pin(g);
        if (ps.out) {
          const v = ps.pwm !== undefined ? 3.3 * ps.pwm : (ps.level ? 3.3 : 0);
          cx.add({ kind: 'G', a: nd, b: gnd, g: 1 / 40 }, p);
          cx.add({ kind: 'I', a: gnd, b: nd, i: v / 40, tag: 'drv' + g }, p);
        } else {
          if (ps.pu) { cx.add({ kind: 'G', a: nd, b: gnd, g: 1 / 45e3 }, p); cx.add({ kind: 'I', a: gnd, b: nd, i: 3.3 / 45e3 }, p); }
          if (ps.pd) cx.add({ kind: 'G', a: nd, b: gnd, g: 1 / 45e3 }, p);
          cx.add({ kind: 'G', a: nd, b: gnd, g: 1e-9 }, p);
        }
      }
    },
  };

  const BLINK = `// Pico Blink
// LED_PIN is GP15, physical pin 20 (bottom-right header pin). The yellow wire
// on that column goes through the 220 Ω resistor to the external LED. The LED
// cathode returns to the bottom GND rail. Physical pin 18 (GND, with GP14
// between it and GP15) ties the Pico ground to that rail.
// LED_BUILTIN is GP25, the green LED on the Pico. It is not a header pin.
// On Pico W, LED_BUILTIN is pin 64: the wireless-chip LED, not GP25.
// Both LEDs blink together, one second on and one second off.
const LED_PIN = 15;

function setup() {
  pinMode(LED_PIN, OUTPUT);
  pinMode(LED_BUILTIN, OUTPUT);
}
function loop() {
  digitalWrite(LED_PIN, HIGH);       // external LED on, through the 220 Ω resistor
  digitalWrite(LED_BUILTIN, HIGH);   // onboard LED on GP25
  delay(1000);
  digitalWrite(LED_PIN, LOW);
  digitalWrite(LED_BUILTIN, LOW);
  delay(1000);
}
`;
  const BUTTON = `// Button between GP15 (physical pin 20) and the bottom GND rail.
// The Pico ground on physical pin 18 holds that rail at 0 V. GP15 uses the
// internal pull-up, so it reads HIGH until the button closes to GND.
// GP16 (physical pin 21, top-right) drives the LED through 220 Ω. The LED
// cathode uses the top GND rail, tied by physical pin 23.
// Hold the button, or press B: the LED lights while it is pressed.
function setup() {
  pinMode(15, INPUT_PULLUP);
  pinMode(16, OUTPUT);
}
function loop() {
  digitalWrite(16, digitalRead(15) === 0 ? HIGH : LOW);
  delay(20);
}
`;
  const FIRMWARE = `// Real Pico firmware: this is Arduino C++, compiled for the RP2040.
// Button between GP15 (physical pin 20) and GND, with the internal pull-up.
// GP16 (physical pin 21) drives the LED through 220 Ω.
// The onboard LED on GP25 blinks on its own, to show the program is alive.
const int BUTTON_PIN = 15;
const int LED_PIN = 16;

bool wasPressed = false;
unsigned long lastBlink = 0;

void setup() {
  Serial.begin(115200);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  pinMode(LED_PIN, OUTPUT);
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  bool pressed = digitalRead(BUTTON_PIN) == LOW;
  digitalWrite(LED_PIN, pressed ? HIGH : LOW);
  if (pressed != wasPressed) {
    wasPressed = pressed;
    Serial.println(pressed ? "Button pressed" : "Button released");
  }
  if (millis() - lastBlink >= 250) {
    lastBlink = millis();
    digitalWrite(LED_BUILTIN, !digitalRead(LED_BUILTIN));
  }
  while (Serial.available()) {
    String line = Serial.readStringUntil('\\n');
    Serial.print("You typed: ");
    Serial.println(line);
  }
  delay(5);
}
`;
  const POT = `// Potentiometer across 3V3 (physical pin 36) and the bottom GND rail. Pico
// ground on physical pin 18 holds that rail at 0 V. The wiper is GP26,
// physical pin 31, ADC0.
// Pin 2 of the pot is the clockwise end, wired to 3V3, so a full clockwise
// turn reads high. analogRead is 10-bit by default.
// GP15 (physical pin 20) drives the LED through 220 Ω. Brighter means higher.
function setup() {
  pinMode(15, OUTPUT);
  Serial.begin(115200);
}
function loop() {
  const raw = analogRead(26);       // 0..1023, higher as the knob turns clockwise
  analogWrite(15, raw >> 2);        // 0..255 PWM on the external LED
  Serial.println(raw);
  delay(100);
}
`;

  function placed() {
    const P = root.Parts;
    const base = (P.T.pico && P.T.pico.props) || part.props;
    const b = { id: 'bb1', type: 'breadboard', x: 0, y: 0, rot: 0, props: Object.assign({}, P.T.breadboard.props, { cols: 63 }) };
    const pico = { id: 'pico', type: 'pico', x: 20, y: 60, rot: 0, props: Object.assign({}, base, { power: 'usb', variant: 'pico' }) };
    return { b, pico };
  }
  let wid = 0;
  function bb(b, row, col) {
    const h = root.Parts.T.breadboard.pins(b).find((z) => z.name === row + col);
    if (!h) throw new Error('no hole ' + row + col);
    return { x: b.x + h.x, y: b.y + h.y };
  }
  function path(color, ...pts) {
    const a = pts[0], z = pts[pts.length - 1];
    return {
      id: 'w' + (++wid),
      a: { x: a.x, y: a.y }, b: { x: z.x, y: z.y },
      pts: pts.slice(1, -1).map((q) => ({ x: q.x, y: q.y })),
      color: color || 'green',
    };
  }
  function chip(type, x, y, props, id) {
    const d = root.Parts.T[type];
    return { id, type, x, y, rot: 0, props: Object.assign({}, d.props, props || {}) };
  }

  function blank() {
    const { b, pico } = placed();
    return {
      name: 'New Pico project', mode: 'js', board: 'pico',
      code: 'function setup() {\n}\n\nfunction loop() {\n}\n',   // the same text as BLANK_JS below
      parts: [b, pico], wires: [],
      notes: 'Raspberry Pi Pico on a breadboard. The sketch is JavaScript with arduino-pico pin numbers (GP0–GP28). QEMU stays ESP32-only.',
    };
  }
  function exBlink() {
    const { b, pico } = placed();
    // GP15 is physical pin 20, seated in h21. The resistor and LED sit on the
    // rows below the Pico, to the right of the header, so they clear the board.
    const r = chip('resistor', bb(b, 'j', 25).x, bb(b, 'j', 25).y, { r: 220 }, 'R1');
    const led = chip('led', bb(b, 'i', 29).x, bb(b, 'i', 29).y, { color: 'red' }, 'LED1');
    return {
      name: 'Pico Blink', mode: 'js', board: 'pico', code: BLINK,
      parts: [b, pico, r, led],
      wires: [
        path('yellow', bb(b, 'j', 21), { x: bb(b, 'j', 21).x, y: 163 }, { x: bb(b, 'j', 25).x, y: 163 }, bb(b, 'j', 25)),
        path('black', bb(b, 'j', 30), bb(b, 'bn', 31)),
        path('black', bb(b, 'j', 19), bb(b, 'bn', 19)),
      ],
      notes: 'GP15 (physical pin 20) drives an external LED through 220 Ω. The cathode and the Pico ground on physical pin 18 share the bottom GND rail. LED_BUILTIN blinks GP25, the onboard LED, on the same one-second cycle. On a Pico W that onboard LED is pin 64. JavaScript in the browser, not MicroPython and not QEMU.',
    };
  }
  function exButton() {
    const { b, pico } = placed();
    // The button straddles the channel to the right of the Pico: one side on
    // GP15's column strip, the other on the bottom GND rail. The LED is on the
    // top half, driven by GP16 (physical pin 21).
    const btn = chip('pushbutton', bb(b, 'e', 28).x, bb(b, 'e', 28).y, { key: 'b', label: 'BTN (b)' }, 'BTN1');
    const r = chip('resistor', bb(b, 'a', 32).x, bb(b, 'a', 32).y, { r: 220 }, 'R1');
    const led = chip('led', bb(b, 'b', 36).x, bb(b, 'b', 36).y, { color: 'green' }, 'LED1');
    return {
      name: 'Pico button + LED', mode: 'js', board: 'pico', code: BUTTON,
      parts: [b, pico, btn, r, led],
      wires: [
        path('yellow', bb(b, 'j', 21), bb(b, 'j', 28)),
        path('black', bb(b, 'j', 30), bb(b, 'bn', 31)),
        path('black', bb(b, 'j', 19), bb(b, 'bn', 19)),
        path('orange', bb(b, 'a', 21), { x: bb(b, 'a', 21).x, y: 25 }, { x: bb(b, 'a', 32).x, y: 25 }, bb(b, 'a', 32)),
        path('black', bb(b, 'a', 37), bb(b, 'tn', 37)),
        path('black', bb(b, 'a', 19), bb(b, 'tn', 19)),
      ],
      notes: 'The button sits across the channel from GP15 (physical pin 20) to the bottom GND rail, with the internal pull-up. GP16 (physical pin 21) drives the LED through 220 Ω to the top GND rail. Hold the button, or press B, and the LED lights.',
    };
  }
  function exPot() {
    const { b, pico } = placed();
    // Pin 2 is the clockwise end. It is the right-hand pin, wired to 3V3, so
    // pos = 1 reads high. The wiper is the middle pin, on GP26 (ADC0).
    const pot = chip('potentiometer', bb(b, 'j', 28).x, bb(b, 'j', 28).y, { r: 10000, pos: 0.5 }, 'POT1');
    const r = chip('resistor', bb(b, 'j', 38).x, bb(b, 'j', 38).y, { r: 220 }, 'R1');
    const led = chip('led', bb(b, 'i', 42).x, bb(b, 'i', 42).y, { color: 'red' }, 'LED1');
    const j30 = bb(b, 'j', 30), j29 = bb(b, 'j', 29), a6 = bb(b, 'a', 6), a11 = bb(b, 'a', 11);
    return {
      name: 'Pico analog pot', mode: 'js', board: 'pico', code: POT,
      parts: [b, pico, pot, r, led],
      wires: [
        path('red', a6, { x: a6.x, y: 25 }, { x: 450, y: 25 }, { x: 450, y: 176 }, { x: j30.x, y: 176 }, j30),
        path('black', bb(b, 'j', 28), bb(b, 'bn', 28)),
        path('black', bb(b, 'j', 19), bb(b, 'bn', 19)),
        path('yellow', a11, { x: a11.x, y: 32 }, { x: 330, y: 32 }, { x: 330, y: 170 }, { x: j29.x, y: 170 }, j29),
        path('orange', bb(b, 'j', 21), { x: bb(b, 'j', 21).x, y: 163 }, { x: bb(b, 'j', 38).x, y: 163 }, bb(b, 'j', 38)),
        path('black', bb(b, 'j', 43), bb(b, 'bn', 43)),
      ],
      notes: 'The pot spans 3V3 (physical pin 36) and the GND rail (Pico ground on physical pin 18). The wiper is GP26 (physical pin 31, ADC0). Turning the knob clockwise, to 100%, raises the reading and brightens the LED on GP15. analogRead returns 0–1023. analogReadResolution(12) returns the raw 12-bit code.',
    };
  }

  // Not in the gallery yet: opened with ?ex=pico-firmware. Same circuit as the button example, as real firmware.
  function exFirmware() {
    const proj = exButton();
    return Object.assign({}, proj, {
      name: 'Pico button + LED (real firmware)', mode: 'qemu', code: FIRMWARE,
      notes: 'The same circuit as the Pico button example. This sketch is Arduino C++: it is compiled for the Raspberry Pi Pico and runs on the RP2040 emulator in the browser. Hold the button (or press B) to light the LED on GP16. The onboard LED blinks twice a second, and the serial monitor shows the button and echoes what you type.',
    });
  }
  const FACTORIES = { 'pico-blink': exBlink, 'pico-button': exButton, 'pico-pot': exPot, 'pico-firmware': exFirmware };
  const ROWS = [
    ['pico-blink', 'Pico Blink', 'Raspberry Pi Pico'],
    ['pico-button', 'Pico button + LED', 'Raspberry Pi Pico'],
    ['pico-pot', 'Pico analog pot', 'Raspberry Pi Pico'],
  ];

  function installExamples() {
    const E = root.Examples;
    if (!E || !E.EX || !E.LIST || !root.Parts || !root.Parts.T.pico) return false;
    if (!E.EX['pico-firmware']) E.EX['pico-firmware'] = FACTORIES['pico-firmware'];
    for (const [key, name, group] of ROWS) {
      if (!E.EX[key]) E.EX[key] = FACTORIES[key];
      let row = E.LIST.find((item) => item[0] === key);
      if (!row) {
        row = [key, name, group, 'pico'];
        const at = E.LIST.findIndex((item) => item[0] === 'blank');
        if (at >= 0) E.LIST.splice(at, 0, row); else E.LIST.push(row);
      } else if (!row[3]) row[3] = 'pico';
    }
    return true;
  }
  function registerBom() {
    const B = root.Bom;
    if (!B || !B.CATALOG || B.CATALOG.pico) return;
    B.CATALOG.pico = () => ({ key: 'pico', name: 'Raspberry Pi Pico (RP2040)', q: 'Raspberry Pi Pico RP2040', note: 'Pico W is the same footprint; its onboard LED is on the wireless chip' });
  }
  function install() {
    if (!enabled()) return false;
    if (root.Parts && root.Parts.T && !root.Parts.T.pico) root.Parts.T.pico = part;
    registerBom();
    installExamples();
    return true;
  }

  const BLANK_JS = 'function setup() {\n}\n\nfunction loop() {\n}\n';
  /** The lab's own starter sketches are plain enough to be written both ways. Only these exact texts are ever swapped. */
  function asCpp(js) {
    return js.replace(/^function (setup|loop)\(\)/gm, 'void $1()').replace(/^const (\w+) = (\d+);/gm, 'const int $1 = $2;').replace(/===/g, '==');
  }
  const TWINS = [BLANK_JS, BLINK, BUTTON].map((js) => ({ js: js, cpp: asCpp(js) }));
  /**
   * The same starter sketch in the other language, when `code` is one of the lab's own starters and has not been edited.
   * `mode` is the run mode being switched to: 'qemu' is Arduino C++ on the emulator, 'js' the JavaScript runtime.
   */
  function counterpart(code, mode) {
    for (const t of TWINS) {
      if (mode === 'qemu' && code === t.js) return t.cpp;
      if (mode === 'js' && code === t.cpp) return t.js;
    }
    return null;
  }
  const api = {
    enabled, install, installExamples, blank, counterpart,
    gpioOf, ledBuiltin, isWlPin, writeLed, modeLed, readLed,
    analogRead, analogMilliVolts, setReadResolution, sample,
    TOP, BOT, GROUNDS, ADC, LED_GPIO, LED_W,
    _force: undefined,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PicoBoards = api;
  if (typeof document !== 'undefined' && enabled()) install();
})(typeof window !== 'undefined' ? window : globalThis);
