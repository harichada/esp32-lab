/* Guided missions. Loaded only when ?missions=1 or <meta name="missions"> is on
 * (SIM_MISSIONS=1). With the flag off this file is not requested.
 *
 * A mission is a list of steps. Each step names the part, the breadboard holes,
 * and the pins that must share a net. The check uses the circuit solver.
 * "Wire it for me" adds that step's parts and wires. Run uses the JavaScript
 * sketch in the editor, which stays editable. */
(function (root) {
  const ON = { '1': 1, 'true': 1, 'yes': 1, 'on': 1 };
  const GUEST_FREE = ['esp32', 'breadboard', 'led', 'resistor', 'pushbutton', 'potentiometer', 'buzzer', 'ground', 'vcc33', 'vcc5', 'label', 'pico', 'key'];

  function param(search) {
    let q = search;
    if (q == null) {
      try { q = (root.location && root.location.search) || ''; } catch (e) { q = ''; }
    }
    try { return String(new URLSearchParams(String(q || '')).get('missions') || '').trim().toLowerCase(); }
    catch (e) { return ''; }
  }
  function meta(doc) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || !d.querySelector) return '';
    const el = d.querySelector('meta[name="missions"]');
    return el ? String(el.getAttribute('content') || '').trim().toLowerCase() : '';
  }
  function enabled(doc, search) {
    if (ON[param(search)]) return true;
    return !!ON[meta(doc)];
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function chip(type, x, y, props, id) {
    const d = root.Parts.T[type];
    if (!d) throw new Error('no part ' + type);
    return { id: id, type: type, x: x, y: y, rot: 0, props: Object.assign({}, d.props, props || {}) };
  }
  function kit() {
    let n = 0;
    const board = chip('breadboard', 0, 0, { cols: 63 }, 'bb1');
    function hole(row, col) {
      const name = row + col;
      const h = root.Parts.T.breadboard.pins(board).find((z) => z.name === name);
      if (!h) throw new Error('no hole ' + name);
      return { x: board.x + h.x, y: board.y + h.y, name: name };
    }
    function at(type, row, col, props, id) {
      const xy = hole(row, col);
      return chip(type, xy.x, xy.y, props, id);
    }
    function lead(color, a, b, id) {
      const pts = [];
      if (Math.round(a.x) !== Math.round(b.x) && Math.round(a.y) !== Math.round(b.y)) pts.push({ x: b.x, y: a.y });
      n += 1;
      return { id: id || ('w' + n), a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, pts: pts, color: color };
    }
    function seat(part, pin, row, col) { return { part: part, pin: pin, hole: row + col }; }
    return { board: board, hole: hole, at: at, lead: lead, seat: seat };
  }

  function makeEspBlink() {
    const k = kit();
    const esp = chip('esp32', 20, 50, { power: 'usb' }, 'esp');
    const r = k.at('resistor', 'g', 25, { r: 220 }, 'R1');
    const led = k.at('led', 'h', 29, { color: 'red' }, 'LED1');
    const code = `// External LED on GPIO2 (DevKit pin D2, hole i5).
// The 220 ohm resistor is in series. HIGH is about 3.3 V.
function setup() {
  pinMode(2, OUTPUT);
}
function loop() {
  digitalWrite(2, HIGH);
  delay(300);
  digitalWrite(2, LOW);
  delay(300);
}
`;
    return {
      code: code,
      explain: [
        { line: 'pinMode(2, OUTPUT)', why: 'GPIO2 (D2) becomes an output, so the pin can drive the LED.' },
        { line: 'digitalWrite(2, HIGH)', why: 'HIGH puts about 3.3 V on GPIO2. Current flows through the 220 Ω resistor and the LED lights.' },
        { line: 'digitalWrite(2, LOW)', why: 'LOW pulls GPIO2 to 0 V, so the LED turns off.' },
        { line: 'delay(300)', why: 'Waits 300 ms. loop() repeats, so the LED blinks.' },
      ],
      success: { kind: 'led', led: 'LED1' },
      steps: [
        {
          id: 'seat', title: 'Seat the DevKit',
          text: 'Place a breadboard. Seat the ESP32 DevKit V1 with the USB jack to the left. VIN (the first top-header pin) goes in hole b2. GPIO2, labelled D2 on the DevKit, is the fourth bottom-header pin and sits in hole i5. 3V3 is in i2 and GND is in i3.',
          parts: [k.board, esp], wires: [],
          seats: [k.seat('esp', 'VIN', 'b', 2), k.seat('esp', 'D2', 'i', 5), k.seat('esp', '3V3', 'i', 2), k.seat('esp', 'GND.1', 'i', 3)],
          links: [],
        },
        {
          id: 'parts', title: 'Place the resistor and LED',
          text: 'Seat a 220 Ω resistor with pin 1 in hole g25 and pin 2 in hole g29. Seat the red LED with the anode (pin A, the long lead) in hole h29 and the cathode (pin C, the short lead) in hole h30. Column 29 joins the resistor pin 2 to the LED anode.',
          parts: [r, led], wires: [],
          seats: [k.seat('R1', '1', 'g', 25), k.seat('R1', '2', 'g', 29), k.seat('LED1', 'A', 'h', 29), k.seat('LED1', 'C', 'h', 30)],
          links: [['R1:2', 'LED1:A']],
        },
        {
          id: 'signal', title: 'Wire GPIO2 to the resistor',
          text: 'Run a wire from hole j5 to hole j25. j5 is the same column strip as GPIO2 in i5. j25 is the same column strip as resistor pin 1 in g25.',
          parts: [], wires: [k.lead('yellow', k.hole('j', 5), k.hole('j', 25), 'w-sig')],
          seats: [],
          links: [['esp:D2', 'R1:1']],
        },
        {
          id: 'ground', title: 'Ground the LED',
          text: 'Run a wire from hole j30 (the LED cathode in h30) to bottom ground-rail hole bn31. Tie the DevKit ground: hole j3 (same strip as GND in i3) to bottom ground-rail hole bn3.',
          parts: [],
          wires: [k.lead('black', k.hole('j', 30), k.hole('bn', 31), 'w-led'), k.lead('black', k.hole('j', 3), k.hole('bn', 3), 'w-gnd')],
          seats: [],
          links: [['LED1:C', 'esp:GND.1']],
        },
      ],
    };
  }

  function makeEspButton() {
    const k = kit();
    const esp = chip('esp32', 20, 50, { power: 'usb' }, 'esp');
    const btn = k.at('pushbutton', 'e', 20, { key: 'b', label: 'BTN (b)' }, 'BTN1');
    const pull = k.at('resistor', 'g', 20, { r: 10000 }, 'R2');
    const r = k.at('resistor', 'c', 35, { r: 220 }, 'R1');
    const led = k.at('led', 'd', 39, { color: 'green' }, 'LED1');
    const code = `// Button on GPIO2, LED on GPIO13. The 10k pulldown holds GPIO2 low
// until the button connects it to 3.3 V.
function setup() {
  pinMode(13, OUTPUT);
  pinMode(2, INPUT);
}
function loop() {
  digitalWrite(13, digitalRead(2) === 1 ? HIGH : LOW);
  delay(20);
}
`;
    return {
      code: code,
      explain: [
        { line: 'pinMode(2, INPUT)', why: 'GPIO2 reads the button. The 10 kΩ resistor pulls it down to 0 V when the button is open.' },
        { line: 'pinMode(13, OUTPUT)', why: 'GPIO13 drives the LED through 220 Ω.' },
        { line: 'digitalRead(2) === 1', why: 'A press connects GPIO2 to 3.3 V, so the read is HIGH and the LED turns on.' },
      ],
      success: { kind: 'button-led', button: 'BTN1', led: 'LED1' },
      steps: [
        {
          id: 'seat', title: 'Seat the DevKit',
          text: 'Seat the ESP32 DevKit V1, USB to the left. VIN is in hole b2, GPIO2 (D2) in i5, GPIO13 (D13) in b4, 3V3 in i2, and the two GND pins in i3 and b3.',
          parts: [k.board, esp], wires: [],
          seats: [k.seat('esp', 'D2', 'i', 5), k.seat('esp', 'D13', 'b', 4), k.seat('esp', '3V3', 'i', 2), k.seat('esp', 'GND.1', 'i', 3), k.seat('esp', 'GND.2', 'b', 3)],
          links: [],
        },
        {
          id: 'button', title: 'Place the button and pulldown',
          text: 'Seat the pushbutton so pin 1.l is in hole e20 and pin 2.l is in e22. It straddles the channel: the other two pins land in f20 and f22. Seat a 10 kΩ resistor with pin 1 in g20 (same column as the button pin 1) and pin 2 in g24.',
          parts: [btn, pull], wires: [],
          seats: [k.seat('BTN1', '1.l', 'e', 20), k.seat('BTN1', '2.l', 'e', 22), k.seat('BTN1', '1.r', 'f', 20), k.seat('R2', '1', 'g', 20), k.seat('R2', '2', 'g', 24)],
          links: [['BTN1:1.l', 'R2:1']],
        },
        {
          id: 'button-wires', title: 'Wire the button',
          text: 'Wire j5 to j20 so GPIO2 meets the button. Wire j2 to bottom + rail bp2, and bp22 to j22, so the other side of the button is 3.3 V. Wire j3 to bottom ground bn3, and j24 to bn25, so the 10 kΩ pulldown goes to GND.',
          parts: [],
          wires: [
            k.lead('yellow', k.hole('j', 5), k.hole('j', 20), 'w-btn'),
            k.lead('red', k.hole('j', 2), k.hole('bp', 2), 'w-3a'),
            k.lead('red', k.hole('bp', 22), k.hole('j', 22), 'w-3b'),
            k.lead('black', k.hole('j', 3), k.hole('bn', 3), 'w-g1'),
            k.lead('black', k.hole('j', 24), k.hole('bn', 25), 'w-pd'),
          ],
          seats: [],
          links: [['esp:D2', 'BTN1:1.l'], ['esp:3V3', 'BTN1:2.l'], ['R2:2', 'esp:GND.1']],
        },
        {
          id: 'led', title: 'Place the LED',
          text: 'Seat a 220 Ω resistor with pin 1 in hole c35 and pin 2 in c39. Seat the green LED with anode A in d39 and cathode C in d40. Column 39 joins the resistor to the LED anode.',
          parts: [r, led], wires: [],
          seats: [k.seat('R1', '1', 'c', 35), k.seat('R1', '2', 'c', 39), k.seat('LED1', 'A', 'd', 39), k.seat('LED1', 'C', 'd', 40)],
          links: [['R1:2', 'LED1:A']],
        },
        {
          id: 'led-wires', title: 'Wire GPIO13 to the LED',
          text: 'Wire a4 to a35 so GPIO13 (hole b4) reaches the resistor. Wire a40 to top ground-rail tn40, and a3 to tn3, so the LED cathode and the DevKit GND in b3 share the top ground rail.',
          parts: [],
          wires: [
            k.lead('orange', k.hole('a', 4), k.hole('a', 35), 'w-led'),
            k.lead('black', k.hole('a', 40), k.hole('tn', 40), 'w-c'),
            k.lead('black', k.hole('a', 3), k.hole('tn', 3), 'w-g2'),
          ],
          seats: [],
          links: [['esp:D13', 'R1:1'], ['LED1:C', 'esp:GND.2']],
        },
      ],
    };
  }

  function makeEspPot() {
    const k = kit();
    const esp = chip('esp32', 20, 50, { power: 'usb' }, 'esp');
    const pot = k.at('potentiometer', 'j', 28, { r: 10000, pos: 0.5 }, 'POT1');
    const r = k.at('resistor', 'j', 36, { r: 220 }, 'R1');
    const led = k.at('led', 'i', 40, { color: 'blue' }, 'LED1');
    const code = `// Pot wiper on GPIO34 (ADC1 channel 6, input only). Pin 2 is the
// clockwise end, wired to 3.3 V, so a full clockwise turn reads high.
// GPIO25 PWM (analogWrite) sets the LED brightness.
function setup() {
  pinMode(25, OUTPUT);
  Serial.begin(115200);
}
function loop() {
  const raw = analogRead(34);
  analogWrite(25, raw >> 4);
  Serial.println(raw);
  delay(50);
}
`;
    return {
      code: code,
      explain: [
        { line: 'analogRead(34)', why: 'GPIO34 is ADC1 channel 6. It reads the pot wiper, from 0 up to 4095.' },
        { line: 'analogWrite(25, raw >> 4)', why: 'Shifts the reading down to 0–255 and drives GPIO25 as PWM. A higher duty makes the LED brighter.' },
        { line: 'Serial.println(raw)', why: 'Prints the reading so you can see the number move with the knob.' },
      ],
      success: { kind: 'pot-led', pot: 'POT1', led: 'LED1', low: 0.08, high: 0.92 },
      steps: [
        {
          id: 'seat', title: 'Seat the DevKit',
          text: 'Seat the ESP32 DevKit V1, USB to the left. GPIO25 (D25) is in hole b9. GPIO34 (D34, ADC1 channel 6) is in hole b13. 3V3 is in i2 and GND is in i3.',
          parts: [k.board, esp], wires: [],
          seats: [k.seat('esp', 'D25', 'b', 9), k.seat('esp', 'D34', 'b', 13), k.seat('esp', '3V3', 'i', 2), k.seat('esp', 'GND.1', 'i', 3)],
          links: [],
        },
        {
          id: 'parts', title: 'Place the pot, resistor, and LED',
          text: 'Seat the 10 kΩ pot with pin 1 in j28, the wiper W in j29, and pin 2 (the clockwise end) in j30. Seat a 220 Ω resistor with pin 1 in j36 and pin 2 in j40. Seat the blue LED with anode A in i40 and cathode C in i41. Column 40 joins the resistor to the LED anode.',
          parts: [pot, r, led], wires: [],
          seats: [k.seat('POT1', '1', 'j', 28), k.seat('POT1', 'W', 'j', 29), k.seat('POT1', '2', 'j', 30), k.seat('R1', '1', 'j', 36), k.seat('R1', '2', 'j', 40), k.seat('LED1', 'A', 'i', 40), k.seat('LED1', 'C', 'i', 41)],
          links: [['R1:2', 'LED1:A']],
        },
        {
          id: 'pot', title: 'Wire the pot',
          text: 'Wire j30 to j2 so pot pin 2 meets 3V3. Wire j28 to bottom ground bn28, and j3 to bn3, so pot pin 1 and the DevKit GND share the ground rail. Wire a13 to j29 so the wiper meets GPIO34.',
          parts: [],
          wires: [
            k.lead('red', k.hole('j', 30), k.hole('j', 2), 'w-3'),
            k.lead('black', k.hole('j', 28), k.hole('bn', 28), 'w-p'),
            k.lead('black', k.hole('j', 3), k.hole('bn', 3), 'w-g'),
            k.lead('yellow', k.hole('a', 13), k.hole('j', 29), 'w-w'),
          ],
          seats: [],
          links: [['POT1:2', 'esp:3V3'], ['POT1:1', 'esp:GND.1'], ['POT1:W', 'esp:D34']],
        },
        {
          id: 'led', title: 'Wire the PWM LED',
          text: 'Wire a9 to j36 so GPIO25 reaches the resistor. Wire j41 to bottom ground bn41 so the LED cathode uses the same ground rail.',
          parts: [],
          wires: [k.lead('orange', k.hole('a', 9), k.hole('j', 36), 'w-led'), k.lead('black', k.hole('j', 41), k.hole('bn', 41), 'w-c')],
          seats: [],
          links: [['esp:D25', 'R1:1'], ['LED1:C', 'esp:GND.1']],
        },
      ],
    };
  }

  function makeEspSerial() {
    const k = kit();
    const esp = chip('esp32', 20, 50, { power: 'usb' }, 'esp');
    const code = `// The DevKit is already powered from USB. This sketch only talks
// on the serial port.
function setup() {
  Serial.begin(115200);
}
function loop() {
  Serial.println("hello, open source box");
  delay(400);
}
`;
    return {
      code: code,
      explain: [
        { line: 'Serial.begin(115200)', why: 'Starts the serial port at 115200 bits per second. The Serial panel shows what the sketch prints.' },
        { line: 'Serial.println("hello, open source box")', why: 'Prints one line, then moves to the next line. loop() repeats it.' },
      ],
      success: { kind: 'serial', text: 'hello, open source box' },
      steps: [
        {
          id: 'board', title: 'Place the breadboard',
          text: 'Place a breadboard. The DevKit will sit across the channel.',
          parts: [k.board], wires: [], seats: [], links: [],
        },
        {
          id: 'seat', title: 'Seat the DevKit',
          text: 'Seat the ESP32 DevKit V1 with the USB jack to the left, so VIN is in hole b2 and GPIO2 is in hole i5. USB power is already on the board. Serial needs no extra wires.',
          parts: [esp], wires: [],
          seats: [k.seat('esp', 'VIN', 'b', 2), k.seat('esp', 'D2', 'i', 5), k.seat('esp', '3V3', 'i', 2)],
          links: [],
        },
      ],
    };
  }

  function makeEspBuzzer() {
    const k = kit();
    const esp = chip('esp32', 20, 50, { power: 'usb' }, 'esp');
    const buzz = k.at('buzzer', 'j', 20, {}, 'BZ1');
    const code = `// Active buzzer on GPIO4 (DevKit pin D4). HIGH makes it sound.
// The minus pin returns to GND.
function setup() {
  pinMode(4, OUTPUT);
}
function loop() {
  digitalWrite(4, HIGH);
  delay(200);
  digitalWrite(4, LOW);
  delay(200);
}
`;
    return {
      code: code,
      explain: [
        { line: 'pinMode(4, OUTPUT)', why: 'GPIO4 (D4) drives the buzzer. An active buzzer sounds from a steady HIGH; it does not need a tone.' },
        { line: 'digitalWrite(4, HIGH)', why: 'Puts about 3.3 V across the buzzer, from the + pin to GND, so it beeps.' },
        { line: 'digitalWrite(4, LOW)', why: 'Turns the beep off for 200 ms. loop() repeats that pattern.' },
      ],
      success: { kind: 'buzzer', buzzer: 'BZ1' },
      steps: [
        {
          id: 'seat', title: 'Seat the DevKit',
          text: 'Seat the ESP32 DevKit V1, USB to the left. GPIO4 (D4) is the fifth bottom-header pin, in hole i6. GND is in i3.',
          parts: [k.board, esp], wires: [],
          seats: [k.seat('esp', 'D4', 'i', 6), k.seat('esp', 'GND.1', 'i', 3)],
          links: [],
        },
        {
          id: 'part', title: 'Place the buzzer',
          text: 'Seat the active buzzer with the + pin in hole j20 and the − pin in hole j22.',
          parts: [buzz], wires: [],
          seats: [k.seat('BZ1', '+', 'j', 20), k.seat('BZ1', '-', 'j', 22)],
          links: [],
        },
        {
          id: 'wires', title: 'Wire GPIO4 and ground',
          text: 'Wire j6 to j20 so GPIO4 (hole i6) meets the buzzer +. Wire j22 to bottom ground bn22, and j3 to bn3, so the − pin meets the DevKit GND.',
          parts: [],
          wires: [
            k.lead('orange', k.hole('j', 6), k.hole('j', 20), 'w-sig'),
            k.lead('black', k.hole('j', 22), k.hole('bn', 22), 'w-m'),
            k.lead('black', k.hole('j', 3), k.hole('bn', 3), 'w-g'),
          ],
          seats: [],
          links: [['esp:D4', 'BZ1:+'], ['BZ1:-', 'esp:GND.1']],
        },
      ],
    };
  }

  function makePicoBlink() {
    const k = kit();
    const pico = chip('pico', 20, 60, { power: 'usb', variant: 'pico' }, 'pico');
    const r = k.at('resistor', 'j', 25, { r: 220 }, 'R1');
    const led = k.at('led', 'i', 29, { color: 'red' }, 'LED1');
    const code = `// GP15 is physical pin 20, seated in hole h21.
// The onboard LED is GP25 (pin 64 on Pico W). Both blink together.
const LED_PIN = 15;
function setup() {
  pinMode(LED_PIN, OUTPUT);
  pinMode(LED_BUILTIN, OUTPUT);
}
function loop() {
  digitalWrite(LED_PIN, HIGH);
  digitalWrite(LED_BUILTIN, HIGH);
  delay(300);
  digitalWrite(LED_PIN, LOW);
  digitalWrite(LED_BUILTIN, LOW);
  delay(300);
}
`;
    return {
      code: code,
      explain: [
        { line: 'const LED_PIN = 15', why: 'GP15 is physical pin 20 on the Pico datasheet. One change here moves the external LED.' },
        { line: 'pinMode(LED_PIN, OUTPUT)', why: 'GP15 becomes an output so it can drive the LED through 220 Ω.' },
        { line: 'pinMode(LED_BUILTIN, OUTPUT)', why: 'The onboard LED is GP25. On a Pico W that LED is pin 64, and LED_BUILTIN already points there.' },
        { line: 'digitalWrite(LED_PIN, HIGH)', why: 'HIGH is about 3.3 V on GP15, so the external LED lights. The next LOW turns it off.' },
      ],
      success: { kind: 'led', led: 'LED1' },
      steps: [
        {
          id: 'seat', title: 'Seat the Pico',
          text: 'Place a breadboard. Seat the Raspberry Pi Pico with the USB jack to the left. GP15, physical pin 20, sits in hole h21. GND, physical pin 18, sits in hole h19.',
          parts: [k.board, pico], wires: [],
          seats: [k.seat('pico', 'GP15', 'h', 21), k.seat('pico', 'GND.7', 'h', 19), k.seat('pico', 'GP0', 'h', 2)],
          links: [],
        },
        {
          id: 'parts', title: 'Place the resistor and LED',
          text: 'Seat a 220 Ω resistor with pin 1 in j25 and pin 2 in j29. Seat the red LED with anode A in i29 and cathode C in i30. Column 29 joins the resistor to the anode.',
          parts: [r, led], wires: [],
          seats: [k.seat('R1', '1', 'j', 25), k.seat('R1', '2', 'j', 29), k.seat('LED1', 'A', 'i', 29), k.seat('LED1', 'C', 'i', 30)],
          links: [['R1:2', 'LED1:A']],
        },
        {
          id: 'wires', title: 'Wire GP15 and ground',
          text: 'Wire j21 to j25 so GP15 (hole h21, physical pin 20) reaches the resistor. Wire j30 to bottom ground bn31, and j19 to bn19, so the cathode and physical pin 18 (GND) share the ground rail.',
          parts: [],
          wires: [
            k.lead('yellow', k.hole('j', 21), k.hole('j', 25), 'w-sig'),
            k.lead('black', k.hole('j', 30), k.hole('bn', 31), 'w-c'),
            k.lead('black', k.hole('j', 19), k.hole('bn', 19), 'w-g'),
          ],
          seats: [],
          links: [['pico:GP15', 'R1:1'], ['LED1:C', 'pico:GND']],
        },
      ],
    };
  }

  function makePicoButton() {
    const k = kit();
    const pico = chip('pico', 20, 60, { power: 'usb', variant: 'pico' }, 'pico');
    const btn = k.at('pushbutton', 'e', 28, { key: 'b', label: 'BTN (b)' }, 'BTN1');
    const r = k.at('resistor', 'a', 32, { r: 220 }, 'R1');
    const led = k.at('led', 'b', 36, { color: 'green' }, 'LED1');
    const code = `// Button between GP15 (physical pin 20) and GND (physical pin 18).
// The internal pull-up reads HIGH until the button closes to ground.
// GP16 (physical pin 21) drives the LED.
function setup() {
  pinMode(15, INPUT_PULLUP);
  pinMode(16, OUTPUT);
}
function loop() {
  digitalWrite(16, digitalRead(15) === 0 ? HIGH : LOW);
  delay(20);
}
`;
    return {
      code: code,
      explain: [
        { line: 'pinMode(15, INPUT_PULLUP)', why: 'GP15, physical pin 20, reads the button. The pull-up holds it HIGH until the button connects it to GND.' },
        { line: 'digitalRead(15) === 0', why: 'A press reads LOW. The LED on GP16 then turns on.' },
        { line: 'pinMode(16, OUTPUT)', why: 'GP16 is physical pin 21. It drives the LED through 220 Ω.' },
      ],
      success: { kind: 'button-led', button: 'BTN1', led: 'LED1' },
      steps: [
        {
          id: 'seat', title: 'Seat the Pico',
          text: 'Seat the Pico, USB to the left. GP15 (physical pin 20) is in hole h21. GP16 (physical pin 21) is in hole c21. GND physical pin 18 is in h19, and GND physical pin 23 is in c19.',
          parts: [k.board, pico], wires: [],
          seats: [k.seat('pico', 'GP15', 'h', 21), k.seat('pico', 'GP16', 'c', 21), k.seat('pico', 'GND.7', 'h', 19), k.seat('pico', 'GND.3', 'c', 19)],
          links: [],
        },
        {
          id: 'button', title: 'Place the button',
          text: 'Seat the button with pin 1.l in e28 and pin 2.l in e30. It straddles the channel, so the other pins land in f28 and f30. Press B, or click the button, to close it.',
          parts: [btn], wires: [],
          seats: [k.seat('BTN1', '1.l', 'e', 28), k.seat('BTN1', '2.l', 'e', 30), k.seat('BTN1', '1.r', 'f', 28)],
          links: [],
        },
        {
          id: 'button-wires', title: 'Wire the button to GP15 and GND',
          text: 'Wire j21 to j28 so GP15 meets the button. Wire j30 to bottom ground bn31, and j19 to bn19, so the other side of the button meets physical pin 18 (GND).',
          parts: [],
          wires: [
            k.lead('yellow', k.hole('j', 21), k.hole('j', 28), 'w-btn'),
            k.lead('black', k.hole('j', 30), k.hole('bn', 31), 'w-b'),
            k.lead('black', k.hole('j', 19), k.hole('bn', 19), 'w-g'),
          ],
          seats: [],
          links: [['pico:GP15', 'BTN1:1.l'], ['BTN1:2.l', 'pico:GND']],
        },
        {
          id: 'led', title: 'Place the LED',
          text: 'Seat a 220 Ω resistor with pin 1 in a32 and pin 2 in a36. Seat the green LED with anode A in b36 and cathode C in b37. Column 36 joins the resistor to the anode.',
          parts: [r, led], wires: [],
          seats: [k.seat('R1', '1', 'a', 32), k.seat('R1', '2', 'a', 36), k.seat('LED1', 'A', 'b', 36), k.seat('LED1', 'C', 'b', 37)],
          links: [['R1:2', 'LED1:A']],
        },
        {
          id: 'led-wires', title: 'Wire GP16 to the LED',
          text: 'Wire a21 to a32 so GP16 (hole c21, physical pin 21) reaches the resistor. Wire a37 to top ground tn37, and a19 to tn19, so the cathode meets physical pin 23 (GND).',
          parts: [],
          wires: [
            k.lead('orange', k.hole('a', 21), k.hole('a', 32), 'w-led'),
            k.lead('black', k.hole('a', 37), k.hole('tn', 37), 'w-c'),
            k.lead('black', k.hole('a', 19), k.hole('tn', 19), 'w-g2'),
          ],
          seats: [],
          links: [['pico:GP16', 'R1:1'], ['LED1:C', 'pico:GND']],
        },
      ],
    };
  }

  function makePicoLdr() {
    const k = kit();
    const pico = chip('pico', 20, 60, { power: 'usb', variant: 'pico' }, 'pico');
    const ldr = k.at('ldr', 'j', 28, { lux: 100 }, 'LDR1');
    const pull = k.at('resistor', 'h', 30, { r: 10000 }, 'R10');
    const r = k.at('resistor', 'j', 40, { r: 220 }, 'R1');
    const led = k.at('led', 'i', 44, { color: 'red' }, 'LED1');
    const code = `// LDR from 3V3 (physical pin 36) to a 10k pulldown.
// The join is GP26, physical pin 31, ADC0. A dark sensor reads low
// and lights the LED on GP15, physical pin 20.
function setup() {
  pinMode(15, OUTPUT);
  Serial.begin(115200);
}
function loop() {
  const raw = analogRead(26);
  Serial.println(raw);
  digitalWrite(15, raw < 500 ? HIGH : LOW);
  delay(50);
}
`;
    return {
      code: code,
      explain: [
        { line: 'analogRead(26)', why: 'GP26 is physical pin 31, ADC0. It reads the divider between the LDR and the 10 kΩ resistor. analogRead is 0–1023.' },
        { line: 'raw < 500', why: 'A dark LDR has a high resistance, so the pin voltage falls and the reading drops. Below 500 the LED turns on.' },
        { line: 'digitalWrite(15, raw < 500 ? HIGH : LOW)', why: 'GP15, physical pin 20, drives the LED. Cover the sensor and the LED lights.' },
      ],
      success: { kind: 'ldr', ldr: 'LDR1', led: 'LED1', dark: 2, bright: 8000 },
      steps: [
        {
          id: 'seat', title: 'Seat the Pico',
          text: 'Seat the Pico, USB to the left. 3V3, physical pin 36, is in hole c6. GP26, physical pin 31 (ADC0), is in hole c11. GND, physical pin 18, is in h19. GP15, physical pin 20, is in h21.',
          parts: [k.board, pico], wires: [],
          seats: [k.seat('pico', '3V3', 'c', 6), k.seat('pico', 'GP26', 'c', 11), k.seat('pico', 'GND.7', 'h', 19), k.seat('pico', 'GP15', 'h', 21)],
          links: [],
        },
        {
          id: 'parts', title: 'Place the sensor, pulldown, and LED',
          text: 'Seat the photoresistor with pin 1 in j28 and pin 2 in j30. Seat a 10 kΩ resistor with pin 1 in h30 (same column as the LDR pin 2) and pin 2 in h34. Seat a 220 Ω resistor with pin 1 in j40 and pin 2 in j44. Seat the LED with anode A in i44 and cathode C in i45.',
          parts: [ldr, pull, r, led], wires: [],
          seats: [k.seat('LDR1', '1', 'j', 28), k.seat('LDR1', '2', 'j', 30), k.seat('R10', '1', 'h', 30), k.seat('R10', '2', 'h', 34), k.seat('R1', '1', 'j', 40), k.seat('R1', '2', 'j', 44), k.seat('LED1', 'A', 'i', 44), k.seat('LED1', 'C', 'i', 45)],
          links: [['LDR1:2', 'R10:1'], ['R1:2', 'LED1:A']],
        },
        {
          id: 'sense', title: 'Wire the divider',
          text: 'Wire a6 to j28 so physical pin 36 (3V3) feeds the LDR. Wire a11 to j30 so GP26 reads the divider. Wire j34 to bottom ground bn34, and j19 to bn19, so the 10 kΩ returns to physical pin 18 (GND).',
          parts: [],
          wires: [
            k.lead('red', k.hole('a', 6), k.hole('j', 28), 'w-3'),
            k.lead('yellow', k.hole('a', 11), k.hole('j', 30), 'w-adc'),
            k.lead('black', k.hole('j', 34), k.hole('bn', 34), 'w-p'),
            k.lead('black', k.hole('j', 19), k.hole('bn', 19), 'w-g'),
          ],
          seats: [],
          links: [['LDR1:1', 'pico:3V3'], ['LDR1:2', 'pico:GP26'], ['R10:2', 'pico:GND']],
        },
        {
          id: 'led', title: 'Wire the LED on GP15',
          text: 'Wire j21 to j40 so GP15 (physical pin 20) reaches the 220 Ω resistor. Wire j45 to bottom ground bn45 so the cathode uses the same ground rail.',
          parts: [],
          wires: [k.lead('orange', k.hole('j', 21), k.hole('j', 40), 'w-led'), k.lead('black', k.hole('j', 45), k.hole('bn', 45), 'w-c')],
          seats: [],
          links: [['pico:GP15', 'R1:1'], ['LED1:C', 'pico:GND']],
        },
      ],
    };
  }

  const CATALOG = [
    { id: 'esp-blink', board: 'esp32', level: 'Easy', title: 'Blink an external LED', summary: 'GPIO2 blinks an LED through 220 Ω.', free: true, make: makeEspBlink },
    { id: 'esp-button', board: 'esp32', level: 'Easy', title: 'Button to LED', summary: 'A press on GPIO2 lights the LED on GPIO13.', free: true, make: makeEspButton },
    { id: 'esp-pot', board: 'esp32', level: 'Medium', title: 'Pot dimmer', summary: 'A potentiometer on GPIO34 sets PWM brightness on GPIO25.', free: true, make: makeEspPot },
    { id: 'esp-serial', board: 'esp32', level: 'Easy', title: 'Serial hello', summary: 'The sketch prints one line on the serial port.', free: true, make: makeEspSerial },
    { id: 'esp-buzzer', board: 'esp32', level: 'Medium', title: 'Buzzer beep', summary: 'GPIO4 beeps an active buzzer.', free: true, make: makeEspBuzzer },
    { id: 'pico-blink', board: 'pico', level: 'Easy', title: 'Blink an external LED', summary: 'GP15, physical pin 20, blinks an LED. The onboard LED blinks with it.', free: true, make: makePicoBlink },
    { id: 'pico-button', board: 'pico', level: 'Easy', title: 'Button to LED', summary: 'A button on GP15 lights the LED on GP16.', free: true, make: makePicoButton },
    { id: 'pico-ldr', board: 'pico', level: 'Medium', title: 'Light sensor', summary: 'An LDR on GP26 (ADC0, physical pin 31) lights an LED when it gets dark.', free: false, make: makePicoLdr },
  ];

  function picoReady() {
    return !!(root.Parts && root.Parts.T && root.Parts.T.pico);
  }
  function ensure(mission) {
    if (!mission._built) {
      const made = mission.make();
      mission.code = made.code;
      mission.explain = made.explain;
      mission.success = made.success;
      mission.steps = made.steps;
      mission._built = true;
    }
    return mission;
  }
  function byId(id) {
    for (let i = 0; i < CATALOG.length; i++) if (CATALOG[i].id === id) return CATALOG[i];
    return null;
  }
  function list() {
    return CATALOG.filter((m) => m.board !== 'pico' || picoReady()).map((m) => ({
      id: m.id, board: m.board, level: m.level, title: m.title, summary: m.summary, free: m.free,
    }));
  }
  function forBoard(board) {
    return list().filter((m) => m.board === board);
  }
  function typesOf(mission) {
    const built = ensure(mission);
    const seen = [];
    for (let i = 0; i < built.steps.length; i++) {
      const parts = built.steps[i].parts || [];
      for (let j = 0; j < parts.length; j++) if (seen.indexOf(parts[j].type) < 0) seen.push(parts[j].type);
    }
    return seen;
  }
  function guestLocked(mission, allow, isGuest) {
    if (!isGuest) return false;
    const list = allow || GUEST_FREE;
    const types = typesOf(typeof mission === 'string' ? byId(mission) : mission);
    for (let i = 0; i < types.length; i++) if (list.indexOf(types[i]) < 0) return true;
    return false;
  }
  function uiLocked(mission) {
    const G = root.GuestParts;
    if (!G || typeof G.guest !== 'function' || !G.guest()) return false;
    let allow = null;
    if (typeof G.allowList === 'function') allow = G.allowList();
    return guestLocked(mission, allow, true);
  }

  function findPart(proj, id) {
    const parts = proj && proj.parts || [];
    for (let i = 0; i < parts.length; i++) if (parts[i].id === id) return parts[i];
    return null;
  }
  function pinOnHole(proj, partId, pinName, holeName) {
    const board = (proj.parts || []).filter((p) => p.type === 'breadboard')[0];
    const part = findPart(proj, partId);
    if (!board || !part || !root.Parts.T[part.type]) return false;
    const pin = root.Parts.T[part.type].pins(part).find((q) => q.name === pinName);
    const hole = root.Parts.T.breadboard.pins(board).find((q) => q.name === holeName);
    if (!pin || !hole) return false;
    const w = root.Parts.pinWorld(part, pin);
    const h = root.Parts.pinWorld(board, hole);
    return Math.round(w.x) === Math.round(h.x) && Math.round(w.y) === Math.round(h.y);
  }
  function sameNet(proj, a, b) {
    const sim = new root.SimCore.Sim(proj);
    sim.topology();
    const na = sim.pinNet.get(a);
    const nb = sim.pinNet.get(b);
    return na !== undefined && nb !== undefined && na >= 0 && na === nb;
  }
  function stepOk(proj, step) {
    try {
      const parts = step.parts || [];
      for (let i = 0; i < parts.length; i++) {
        const have = findPart(proj, parts[i].id);
        if (!have || have.type !== parts[i].type) return false;
      }
      const seats = step.seats || [];
      for (let i = 0; i < seats.length; i++) {
        if (!pinOnHole(proj, seats[i].part, seats[i].pin, seats[i].hole)) return false;
      }
      const links = step.links || [];
      for (let i = 0; i < links.length; i++) {
        if (!sameNet(proj, links[i][0], links[i][1])) return false;
      }
      return true;
    } catch (e) { return false; }
  }
  function assess(proj, mission) {
    const built = ensure(typeof mission === 'string' ? byId(mission) : mission);
    const steps = built.steps.map((step, i) => ({ id: step.id, n: i + 1, title: step.title, ok: stepOk(proj, step) }));
    const first = steps.findIndex((s) => !s.ok);
    return { steps: steps, done: first < 0, current: first < 0 ? steps.length - 1 : first };
  }
  function projectFrom(mission, through) {
    const built = ensure(typeof mission === 'string' ? byId(mission) : mission);
    const n = through == null ? built.steps.length : through;
    const parts = [];
    const wires = [];
    for (let i = 0; i < n && i < built.steps.length; i++) {
      const step = built.steps[i];
      const sp = step.parts || [];
      const sw = step.wires || [];
      for (let j = 0; j < sp.length; j++) if (!parts.some((q) => q.id === sp[j].id)) parts.push(clone(sp[j]));
      for (let j = 0; j < sw.length; j++) if (!wires.some((q) => q.id === sw[j].id)) wires.push(clone(sw[j]));
    }
    return {
      name: built.title, mode: 'js', board: built.board, code: built.code,
      parts: parts, wires: wires, notes: built.summary, mission: built.id,
    };
  }
  function applyNext(proj, mission) {
    const built = ensure(typeof mission === 'string' ? byId(mission) : mission);
    const view = assess(proj, built);
    if (view.done) return { proj: proj, done: true, step: -1 };
    const next = projectFrom(built, view.current + 1);
    proj.parts = next.parts;
    proj.wires = next.wires;
    if (!proj.code) proj.code = next.code;
    proj.mode = 'js';
    proj.board = built.board;
    if (!proj.name) proj.name = built.title;
    return { proj: proj, done: false, step: view.current };
  }
  function holeProblems(proj) {
    const board = (proj.parts || []).filter((p) => p.type === 'breadboard')[0];
    const problems = [];
    if (!board) return ['no breadboard'];
    const holes = new Map();
    const pins = root.Parts.T.breadboard.pins(board);
    for (let i = 0; i < pins.length; i++) {
      const w = root.Parts.pinWorld(board, pins[i]);
      holes.set(Math.round(w.x) + ',' + Math.round(w.y), pins[i].name);
    }
    const used = new Map();
    for (let i = 0; i < proj.parts.length; i++) {
      const p = proj.parts[i];
      if (p.type === 'breadboard' || p.type === 'label') continue;
      const d = root.Parts.T[p.type];
      if (!d) { problems.push('missing ' + p.type); continue; }
      const list = d.pins(p);
      for (let j = 0; j < list.length; j++) {
        const w = root.Parts.pinWorld(p, list[j]);
        const key = Math.round(w.x) + ',' + Math.round(w.y);
        const id = p.id + ':' + list[j].name;
        if (!holes.has(key)) problems.push(id + ' is not in a hole');
        else if (used.has(key)) problems.push(holes.get(key) + ' holds ' + used.get(key) + ' and ' + id);
        else used.set(key, id);
      }
    }
    return problems;
  }

  function bright(sim, id) {
    const p = findPart(sim.project, id);
    if (!p) return 0;
    return +sim.partState(p).bright || 0;
  }
  function lastNumber(chunks) {
    const lines = chunks.join('').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
      if (/^-?\d+(\.\d+)?$/.test(lines[i])) return +lines[i];
    }
    return null;
  }
  async function advance(sk, sim, seconds) {
    await sk.runUntil(sk.now + seconds, (dt) => sim.advance(dt));
  }
  async function prove(mission, proj) {
    const built = ensure(typeof mission === 'string' ? byId(mission) : mission);
    const circuit = proj || projectFrom(built);
    const spec = built.success;
    const mcu = (circuit.parts || []).filter((p) => p.type === 'esp32' || p.type === 'pico')[0];
    if (!mcu) return { ok: false, detail: 'Seat the board first.' };
    const lines = [];
    const sim = new root.SimCore.Sim(circuit);
    const sk = new root.JsSketchMod.JsSketch(circuit.code || '', {
      sim: sim, espPart: mcu, serial: (s) => lines.push(String(s)),
    });
    try {
      await sk.start();
      let out;
      if (spec.kind === 'led') {
        let lo = 1, hi = 0;
        for (let t = 0; t < 1.2; t += 0.02) {
          await advance(sk, sim, 0.02);
          const b = bright(sim, spec.led);
          if (b < lo) lo = b;
          if (b > hi) hi = b;
        }
        const ok = lo < 0.08 && hi > 0.25;
        out = { ok: ok, detail: ok ? 'The LED turned on and off.' : 'The LED did not blink (brightness ' + lo.toFixed(2) + ' to ' + hi.toFixed(2) + ').' };
      } else if (spec.kind === 'serial') {
        await advance(sk, sim, 0.8);
        const text = lines.join('');
        const ok = text.indexOf(spec.text) >= 0;
        out = { ok: ok, detail: ok ? 'The serial line appeared: ' + spec.text : 'Serial did not show the expected line.' };
      } else if (spec.kind === 'button-led') {
        const btn = findPart(circuit, spec.button);
        sim.partState(btn).pressed = false;
        sim.dirty = true;
        await advance(sk, sim, 0.2);
        const off = bright(sim, spec.led);
        sim.partState(btn).pressed = true;
        sim.dirty = true;
        await advance(sk, sim, 0.25);
        const on = bright(sim, spec.led);
        sim.partState(btn).pressed = false;
        sim.dirty = true;
        await advance(sk, sim, 0.25);
        const off2 = bright(sim, spec.led);
        const ok = off < 0.08 && on > 0.25 && off2 < 0.08;
        out = { ok: ok, detail: ok ? 'Pressing the button lights the LED.' : 'Button check failed (off ' + off.toFixed(2) + ', pressed ' + on.toFixed(2) + ', released ' + off2.toFixed(2) + ').' };
      } else if (spec.kind === 'pot-led') {
        const pot = findPart(circuit, spec.pot);
        pot.props.pos = spec.low;
        sim.dirty = true;
        await advance(sk, sim, 0.35);
        const lo = bright(sim, spec.led);
        pot.props.pos = spec.high;
        sim.dirty = true;
        await advance(sk, sim, 0.35);
        const hi = bright(sim, spec.led);
        const ok = hi > lo + 0.12;
        out = { ok: ok, detail: ok ? 'Turning the pot changes the brightness.' : 'Pot check failed (low ' + lo.toFixed(2) + ', high ' + hi.toFixed(2) + ').' };
      } else if (spec.kind === 'buzzer') {
        let heard = false, quiet = false;
        for (let t = 0; t < 0.9; t += 0.02) {
          await advance(sk, sim, 0.02);
          const p = findPart(circuit, spec.buzzer);
          if (sim.partState(p).on) heard = true; else quiet = true;
        }
        const ok = heard && quiet;
        out = { ok: ok, detail: ok ? 'The buzzer turned on and off.' : 'The buzzer did not beep.' };
      } else if (spec.kind === 'ldr') {
        const ldr = findPart(circuit, spec.ldr);
        const mark = () => lines.length;
        ldr.props.lux = spec.dark;
        sim.dirty = true;
        const a = mark();
        await advance(sk, sim, 0.35);
        const darkLed = bright(sim, spec.led);
        const darkRaw = lastNumber(lines.slice(a));
        ldr.props.lux = spec.bright;
        sim.dirty = true;
        const b = mark();
        await advance(sk, sim, 0.35);
        const lightLed = bright(sim, spec.led);
        const lightRaw = lastNumber(lines.slice(b));
        const ok = darkRaw != null && lightRaw != null && Math.abs(lightRaw - darkRaw) > 200 && darkLed > lightLed + 0.12;
        out = {
          ok: ok,
          detail: ok ? 'Covering the sensor changes the reading and lights the LED.' : 'Light sensor check failed (dark ' + darkRaw + ' / ' + darkLed.toFixed(2) + ', light ' + lightRaw + ' / ' + lightLed.toFixed(2) + ').',
        };
      } else out = { ok: false, detail: 'This mission has no success check.' };
      sk.stop();
      return out;
    } catch (e) {
      try { sk.stop(); } catch (err) { /* the sketch already stopped */ }
      return { ok: false, detail: (e && e.message) || 'The sketch stopped.' };
    }
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }
  const state = { board: '', id: '', timer: 0 };

  function chosenBoard() {
    if (state.board === 'esp32' || state.board === 'pico') return state.board;
    if (root.Boards) {
      const q = root.Boards.queryBoard && root.Boards.queryBoard();
      if (q) return q;
      const mem = root.Boards.readStore && root.Boards.readStore();
      if (mem) return mem;
      if (root.app && root.app.proj && root.Boards.boardKind) return root.Boards.boardKind(root.app.proj);
    }
    return 'esp32';
  }
  function liveCode() {
    const ta = document.getElementById && document.getElementById('code');
    if (ta && root.app && root.app.proj && root.app.file === 'sketch') root.app.proj.code = ta.value;
  }

  function mount() {
    if (!enabled() || document.getElementById('missionsPanel')) return;
    const panel = document.createElement('section');
    panel.id = 'missionsPanel';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'false');
    panel.setAttribute('aria-labelledby', 'missionsTitle');
    panel.innerHTML = '<header><h2 id="missionsTitle">Missions</h2><button type="button" id="missionsClose">Close</button></header>' +
      '<div id="missionsBoard" role="radiogroup" aria-label="Board"></div>' +
      '<div id="missionsList"></div>' +
      '<div id="missionsBody" hidden><p id="missionsSummary"></p><ol id="missionsSteps"></ol><p id="missionsStepText"></p>' +
      '<div class="missions-actions"><button type="button" id="missionWire">Wire it for me</button><button type="button" id="missionRun">Run</button><button type="button" id="missionCode">Edit code</button><button type="button" id="missionBack">All missions</button><button type="button" id="missionRestart">Start over</button></div>' +
      '<p id="missionResult" role="status" data-state=""></p><h3>What the code does</h3><ul id="missionExplain"></ul>' +
      '<p class="missions-edit">Edit code opens the sketch. Closing this panel keeps the step you are on and any edits you made. Wire it for me does not replace your code.</p></div>';
    document.body.appendChild(panel);

    const launch = document.createElement('button');
    launch.id = 'bMissions';
    launch.type = 'button';
    // The icon shows only where a look asks for icon-only tools (css/afterglow/compact.css); the word is always the name.
    launch.innerHTML = '<svg class="hud-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg><span>Missions</span>';
    launch.title = 'Missions';
    launch.setAttribute('aria-haspopup', 'dialog');
    launch.setAttribute('aria-controls', 'missionsPanel');
    launch.setAttribute('aria-expanded', 'false');
    const tools = document.querySelector('.canvas-tools');
    if (tools) tools.insertBefore(launch, tools.firstChild);
    else document.body.appendChild(launch);

    const floatBtn = document.createElement('button');
    floatBtn.id = 'bMissionsFloat';
    floatBtn.type = 'button';
    floatBtn.textContent = 'Missions';
    floatBtn.setAttribute('aria-haspopup', 'dialog');
    floatBtn.setAttribute('aria-controls', 'missionsPanel');
    document.body.appendChild(floatBtn);

    const rail = document.getElementById('ui3rail');
    if (rail) {
      const b = document.createElement('button');
      b.id = 'ui3Mission';
      b.type = 'button';
      b.textContent = 'M';
      b.setAttribute('aria-label', 'Missions');
      b.title = 'Missions';
      b.addEventListener('click', toggle);
      rail.appendChild(b);
    }
    function setExpanded(open) {
      launch.setAttribute('aria-expanded', open ? 'true' : 'false');
      floatBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    function hidePanel() {
      liveCode();
      panel.hidden = true;
      setExpanded(false);
    }
    function toggle() {
      if (!panel.hidden) { hidePanel(); return; }
      panel.hidden = false;
      setExpanded(true);
      const id = currentMissionId();
      if (id) reveal(id, false);
      else showList();
    }
    launch.addEventListener('click', toggle);
    floatBtn.addEventListener('click', toggle);
    panel.querySelector('#missionsClose').addEventListener('click', hidePanel);
    panel.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      hidePanel();
    });
    panel.addEventListener('click', onClick);
    if (!state.timer) state.timer = setInterval(() => { if (!panel.hidden && state.id) paintSteps(); }, 500);
    showList();
  }

  function currentMissionId() {
    const proj = root.app && root.app.proj;
    const id = proj && proj.mission;
    return id && byId(id) ? id : '';
  }

  function showList() {
    const panel = document.getElementById('missionsPanel');
    if (!panel) return;
    panel.querySelector('#missionsBody').hidden = true;
    panel.querySelector('#missionsList').hidden = false;
    const board = chosenBoard();
    const pico = picoReady() && !(root.PicoBoards && root.PicoBoards.enabled && !root.PicoBoards.enabled());
    const boards = panel.querySelector('#missionsBoard');
    boards.innerHTML = '';
    const ids = pico ? ['esp32', 'pico'] : ['esp32'];
    if (!pico && board === 'pico') state.board = 'esp32';
    const current = ids.indexOf(chosenBoard()) >= 0 ? chosenBoard() : 'esp32';
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('data-missions-board', id);
      b.setAttribute('aria-checked', id === current ? 'true' : 'false');
      b.textContent = id === 'pico' ? 'Raspberry Pi Pico' : 'ESP32 DevKit';
      boards.appendChild(b);
    }
    const list = panel.querySelector('#missionsList');
    list.innerHTML = '';
    const rows = forBoard(current);
    for (let i = 0; i < rows.length; i++) {
      const mission = byId(rows[i].id);
      const locked = uiLocked(mission);
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-mission', mission.id);
      b.setAttribute('data-board', mission.board);
      if (locked) b.setAttribute('data-locked', '1');
      const note = locked ? 'Sign in free to use this part' : mission.summary;
      b.innerHTML = '<strong>' + esc(mission.title) + '</strong><small>' + esc(mission.level) + ' · ' + esc(note) + '</small>';
      list.appendChild(b);
    }
    if (!rows.length) list.innerHTML = '<p>No missions for this board.</p>';
  }

  function onClick(e) {
    const board = e.target.closest && e.target.closest('[data-missions-board]');
    if (board) {
      state.board = board.getAttribute('data-missions-board');
      if (root.Boards && root.Boards.remember) root.Boards.remember(state.board);
      if (root.Boards && root.Boards.clearBoardQuery) root.Boards.clearBoardQuery();
      showList();
      return;
    }
    const pick = e.target.closest && e.target.closest('[data-mission]');
    if (pick) { open(pick.getAttribute('data-mission')); return; }
    if (e.target.id === 'missionBack') showList();
    if (e.target.id === 'missionWire') wireCurrent();
    if (e.target.id === 'missionRun') runCurrent();
    if (e.target.id === 'missionCode') editCode();
    if (e.target.id === 'missionRestart') restartCurrent();
  }

  function reveal(id, fresh) {
    const mission = byId(id);
    const panel = document.getElementById('missionsPanel');
    if (!mission || !panel) return false;
    state.id = id;
    state.board = mission.board;
    panel.querySelector('#missionsList').hidden = true;
    panel.querySelector('#missionsBody').hidden = false;
    panel.querySelector('#missionsSummary').textContent = mission.level + ' · ' + mission.summary;
    const explain = panel.querySelector('#missionExplain');
    explain.innerHTML = (mission.explain || []).map((row) => '<li><code>' + esc(row.line) + '</code> ' + esc(row.why) + '</li>').join('');
    if (fresh) {
      const result = panel.querySelector('#missionResult');
      result.textContent = '';
      result.setAttribute('data-state', '');
    }
    paintSteps();
    return true;
  }

  function editCode() {
    liveCode();
    const panel = document.getElementById('missionsPanel');
    if (panel) panel.hidden = true;
    const launch = document.getElementById('bMissions');
    const floatBtn = document.getElementById('bMissionsFloat');
    if (launch) launch.setAttribute('aria-expanded', 'false');
    if (floatBtn) floatBtn.setAttribute('aria-expanded', 'false');
    if (document.body && document.body.classList.contains('m') && root.Mobile && root.Mobile.setSheet) root.Mobile.setSheet('code');
    const ta = document.getElementById('code');
    if (ta && ta.focus) setTimeout(() => ta.focus(), 0);
  }

  function restartCurrent() {
    const id = currentMissionId();
    if (!id) return false;
    const ask = root.confirm;
    if (typeof ask === 'function' && !ask('Start this mission over from step 1? Your code edits stay.')) return false;
    liveCode();
    const app = root.app;
    const code = app && app.proj ? app.proj.code : '';
    return begin(id, code);
  }

  function open(id) {
    const mission = byId(id);
    if (!mission) return false;
    if (uiLocked(mission)) {
      const G = root.GuestParts;
      const types = typesOf(mission);
      let blocked = '';
      for (let i = 0; i < types.length; i++) if (G && G.blocks && G.blocks(types[i])) blocked = types[i];
      if (G && G.promptType && blocked) G.promptType(blocked);
      else if (G && G.prompt) G.prompt('');
      return false;
    }
    const app = root.app;
    if (app && app.proj && app.proj.mission === id) return reveal(id, false);
    return begin(id, null);
  }

  /** The mission whose project is still being opened, if any. */
  let pending = null;
  function begin(id, keepCode) {
    const mission = byId(id);
    if (!mission) return false;
    ensure(mission);
    const app = root.app;
    if (!app || !app.importProject) return false;
    const proj = projectFrom(mission, 0);
    if (keepCode != null) proj.code = keepCode;
    const finish = () => {
      if (app.proj) app.proj.mission = id;
      if (root.Boards && root.Boards.hideHome) root.Boards.hideHome();
      if (root.UI3 && root.UI3.setHome) root.UI3.setHome(false);
      const shown = reveal(id, true);
      const wire = document.getElementById('missionWire');
      if (wire) wire.focus();
      return shown;
    };
    if (pending && pending.id === id) return pending.promise;   // a second click while the first is still loading
    const opened = app.importProject(proj);
    // A Pico mission may have to wait for the Pico part to load. Until the mission's own project is open,
    // nothing is tagged: the project on screen is still the visitor's previous one.
    if (opened && typeof opened.then === 'function') {
      const promise = opened.then((ok) => (ok ? finish() : false)).catch((e) => { if (root.console && root.console.warn) root.console.warn('mission did not open', e); return false; });
      const mine = pending = { id: id, promise: promise.then((r) => { if (pending === mine) pending = null; return r; }) };
      return mine.promise;
    }
    if (!opened) return false;
    return finish();
  }

  function paintSteps() {
    const mission = byId(state.id);
    const panel = document.getElementById('missionsPanel');
    if (!mission || !panel || !root.app || !root.app.proj) return;
    const view = assess(root.app.proj, mission);
    const list = panel.querySelector('#missionsSteps');
    if (list.childElementCount !== mission.steps.length) {
      list.innerHTML = mission.steps.map((step, i) =>
        '<li data-step="' + i + '"><span class="tick" aria-hidden="true"></span><span><strong>' + (i + 1) + '. ' + esc(step.title) + '</strong></span></li>'
      ).join('');
    }
    const items = list.querySelectorAll('li');
    for (let i = 0; i < items.length; i++) {
      const ok = view.steps[i].ok;
      items[i].classList.toggle('ok', ok);
      items[i].classList.toggle('now', i === view.current && !view.done);
      const tick = items[i].querySelector('.tick');
      tick.textContent = ok ? '✓' : String(i + 1);
      items[i].setAttribute('aria-current', i === view.current && !view.done ? 'step' : 'false');
    }
    const step = mission.steps[view.done ? mission.steps.length - 1 : view.current];
    panel.querySelector('#missionsStepText').textContent = view.done
      ? 'Every step matches the circuit. Press Run. The sketch in the Code panel is still yours to edit.'
      : step.text;
    const wire = panel.querySelector('#missionWire');
    wire.disabled = view.done;
    wire.textContent = view.done ? 'Wired' : 'Wire it for me';
  }

  function showCircuit(proj) {
    const app = root.app;
    if (!app || !app.editor) return;
    app.proj.parts = proj.parts;
    app.proj.wires = proj.wires;
    app.proj.mode = 'js';
    app.proj.board = proj.board;
    if (app.sim) { app.sim.topoDirty = true; app.sim.dirty = true; }
    app.editor.setProject(app.proj);
    if (app.editor.hooks && app.editor.hooks.changed) app.editor.hooks.changed(true);
    const mode = document.getElementById('selMode');
    if (mode && mode.value !== 'js') { mode.value = 'js'; mode.dispatchEvent(new Event('change')); }
    if (app.editor.fit) app.editor.fit();
  }

  function wireCurrent() {
    const mission = byId(state.id);
    const app = root.app;
    if (!mission || !app || !app.proj) return false;
    liveCode();
    const result = applyNext(app.proj, mission);
    showCircuit(app.proj);
    paintSteps();
    return result;
  }

  async function illustrate(mission) {
    const app = root.app;
    const spec = mission.success;
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    const part = (id) => findPart(app.proj, id);
    if (spec.kind === 'button-led') {
      await wait(350);
      const btn = part(spec.button);
      if (!btn || !app.sim) return;
      app.sim.partState(btn).pressed = true;
      app.sim.dirty = true;
      if (app.editor) app.editor.refreshDynamic();
      await wait(700);
      app.sim.partState(btn).pressed = false;
      app.sim.dirty = true;
    } else if (spec.kind === 'pot-led') {
      const pot = part(spec.pot);
      if (!pot) return;
      pot.props.pos = spec.low;
      app.sim.dirty = true;
      await wait(600);
      pot.props.pos = spec.high;
      app.sim.dirty = true;
    } else if (spec.kind === 'ldr') {
      const ldr = part(spec.ldr);
      if (!ldr) return;
      ldr.props.lux = spec.dark;
      app.sim.dirty = true;
      await wait(600);
      ldr.props.lux = spec.bright;
      app.sim.dirty = true;
    }
  }

  async function runCurrent() {
    const mission = byId(state.id);
    const app = root.app;
    const panel = document.getElementById('missionsPanel');
    if (!mission || !app || !app.proj || !panel) return;
    const resultEl = panel.querySelector('#missionResult');
    resultEl.setAttribute('data-state', 'checking');
    resultEl.textContent = 'Checking the circuit…';
    liveCode();
    const copy = clone(app.proj);
    const check = prove(mission, copy);
    if (app.cmd && app.cmd.run) {
      try { app.cmd.run(); } catch (e) { /* the status line reports a run error */ }
    }
    illustrate(mission);
    const result = await check;
    resultEl.setAttribute('data-state', result.ok ? 'pass' : 'fail');
    resultEl.textContent = result.detail;
    return result;
  }

  const api = {
    enabled: enabled, list: list, forBoard: forBoard, get: (id) => { const m = byId(id); return m ? ensure(m) : null; },
    typesOf: (id) => typesOf(typeof id === 'string' ? byId(id) : id),
    guestLocked: guestLocked, uiLocked: uiLocked, GUEST_FREE: GUEST_FREE,
    projectFrom: (id, n) => projectFrom(id, n), applyNext: applyNext, assess: assess,
    stepOk: stepOk, holeProblems: holeProblems, prove: prove,
    open: open, wireCurrent: wireCurrent, runCurrent: runCurrent, mount: mount,
  };
  root.Missions = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document !== 'undefined' && enabled()) {
    const start = () => setTimeout(mount, 0);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
  }
})(typeof window !== 'undefined' ? window : globalThis);
