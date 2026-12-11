/* Example projects for the IC / passive add-on parts: NE555 LED blinker (no MCU), LM358 op-amp test bench and clipping booster (no MCU) and ESP32 + 74HC595 8-LED chaser. */
(function (root) {
  const P = root.Parts, T = P.T, R = root.PartsReg, E = root.Examples;
  let uid = 0, wid = 0;
  const part = (type, x, y, props = {}, rot = 0, pid) => ({ id: pid || type.slice(0, 3) + 'x' + (++uid), type, x, y, rot, props: Object.assign({}, T[type].props, props) });
  const pin = (p, name) => { const q = T[p.type].pins(p).find((z) => z.name === name); if (!q) throw new Error('no pin ' + name + ' on ' + p.type); return P.pinWorld(p, q); };
  const pt = (x, y) => ({ x, y });
  const path = (color, ...q) => ({ id: 'iw' + (++wid), a: { x: q[0].x, y: q[0].y }, b: { x: q[q.length - 1].x, y: q[q.length - 1].y }, pts: q.slice(1, -1).map((z) => ({ x: z.x, y: z.y })), color });
  const basicCat = (E && E.BASIC_CAT) || 'Basic circuits (no ESP32)';

  R.example('ic_555blink', '555 timer LED blinker (no ESP32)', () => {
    const bat = part('battery9v', 120, 420, {}, 0, 'BAT1'), u = part('ne555', 300, 300, {}, 0, 'U1');
    const r1 = part('resistor', 310, 160, { r: 1000 }, 1, 'R1'), r2 = part('resistor', 310, 230, { r: 47000 }, 0, 'R2');
    const c1 = part('ecap', 390, 380, { c: '10u' }, 0, 'C1'), r3 = part('resistor', 200, 315, { r: 470 }, 0, 'R3'), led = part('led', 200, 340, { color: 'red' }, 1, 'LED1');
    const J1 = pt(300, 150), J2 = pt(310, 150), J3 = pt(350, 250), J4 = pt(390, 340), G1 = pt(200, 440), G2 = pt(300, 440);
    return { name: '555 timer LED blinker (astable, no ESP32)', mode: 'circuit', code: '// Basic circuit — no ESP32, no code. Press Run: the NE555 is simulated live.\n', parts: [bat, u, r1, r2, c1, r3, led], wires: [
      path('red', pin(bat, '+'), pt(120, 150), J1), path('red', J1, pin(u, 'VCC')), path('red', J1, J2), path('red', J2, pin(r1, '1')),
      path('red', pin(u, 'RESET'), pt(330, 320), pt(450, 320), pt(450, 150), J2),
      path('orange', pin(r1, '2'), pin(r2, '1')), path('orange', pin(u, 'DIS'), pin(r2, '1')),
      path('yellow', pin(r2, '2'), J3), path('yellow', J3, pt(320, 250), pin(u, 'THR')), path('yellow', J3, pt(390, 250), J4), path('yellow', J4, pin(c1, '+')), path('yellow', J4, pt(310, 340), pin(u, 'TRIG')),
      path('green', pin(u, 'OUT'), pt(320, 315), pin(r3, '2')), path('green', pin(r3, '1'), pin(led, 'A')),
      path('black', pin(bat, '-'), pt(140, 440), G1), path('black', G1, pin(led, 'C')), path('black', G1, G2), path('black', G2, pin(u, 'GND')), path('black', G2, pt(400, 440), pin(c1, '-')),
    ], notes: 'Classic NE555 astable: C1 charges through R1 + R2 to ⅔·VCC (THR) and discharges through R2 into DIS down to ⅓·VCC (TRIG). f ≈ 1.44 / ((R1 + 2·R2)·C1) ≈ 1.5 Hz with 1 k / 47 k / 10 µF. Change C1 (Inspector → Capacitance) or R2 to change the rate; pull RESET low to stop it. Add a Scope probe on C1 to see the ⅓–⅔ sawtooth.' };
  }, basicCat);

  // An op-amp on the bench: one half of an LM358 as a gain-of-3 amplifier, the other half as a comparator.
  // Every wire ends on a pin or on another wire's end, and each ground has its own symbol, so no two wires cross.
  R.example('b_opamp', 'Op-amp test bench (LM358)', () => {
    const bat = part('battery9v', 120, 300, {}, 0, 'BAT1'), gb = part('ground', 140, 330, {}, 0, 'G1');
    const u = part('lm358', 320, 320, {}, 0, 'U1'), gu = part('ground', 350, 350, {}, 0, 'G2');
    const src = part('acsource', 400, 480, { amp: 0.5, freq: 2, offset: 1.5 }, 0, 'V1'), gs = part('ground', 430, 510, {}, 0, 'G3');
    const rf = part('resistor', 270, 350, { r: 20000 }, 1, 'RF'), rg = part('resistor', 200, 390, { r: 10000 }, 0, 'RG'), gg = part('ground', 200, 420, {}, 0, 'G4');
    const ra = part('resistor', 560, 210, { r: 47000 }, 1, 'RA'), rb = part('resistor', 560, 250, { r: 10000 }, 1, 'RB'), gr = part('ground', 560, 310, {}, 0, 'G5');
    const rl = part('resistor', 380, 200, { r: 1000 }, 0, 'RL'), led = part('led', 430, 200, { color: 'green', vf: 2.1 }, 0, 'LED1'), gl = part('ground', 470, 200, {}, 0, 'G6');
    const ch1 = part('scope', 300, 480, { ch: 1 }, 0, 'CH1'), ch2 = part('scope', 230, 350, { ch: 2 }, 0, 'CH2'), ch3 = part('scope', 350, 180, { ch: 3 }, 0, 'CH3');
    const JV = pt(320, 160), JO1 = pin(rf, '1'), JN = pin(rf, '2'), JS = pt(370, 480), JO2 = pt(350, 200), JR = pin(ra, '2');
    return { name: 'Op-amp test bench (LM358: amplifier + comparator)', mode: 'circuit', code: '// Basic circuit — no ESP32, no code. Press Run: the LM358 is simulated live.\n', scope: { div: 0.1, trig: 1.5, ch: { 1: { vdiv: 1, pos: -3 }, 2: { vdiv: 1, pos: -3 }, 3: { vdiv: 2, pos: -4 } } }, parts: [bat, gb, u, gu, src, gs, rf, rg, gg, ra, rb, gr, rl, led, gl, ch1, ch2, ch3], wires: [
      // supply
      path('red', pin(bat, '+'), pt(120, 160), JV), path('red', pin(u, 'VCC'), JV), path('red', JV, pt(560, 160), pin(ra, '1')),
      path('black', pin(bat, '-'), pin(gb, 'GND')), path('black', pin(u, 'GND'), pin(gu, 'GND')),
      // the test signal: 1.5 V ± 0.5 V, to the amplifier's + input and the comparator's + input
      path('black', pin(src, '-'), pin(gs, 'GND')), path('yellow', pin(src, '+'), JS), path('yellow', JS, pt(370, 440), pt(340, 440), pin(u, 'IN1+')), path('yellow', JS, pin(ch1, 'P')),
      path('yellow', pin(u, 'IN2+'), pt(350, 270), pt(480, 270), pt(480, 540), pt(370, 540), JS),
      // amplifier: gain = 1 + RF / RG = 3
      path('blue', pin(u, 'OUT1'), pt(320, 350), JO1), path('blue', JO1, pin(ch2, 'P')),
      path('green', pin(u, 'IN1-'), pt(330, 390), JN), path('green', pin(rg, '2'), JN), path('black', pin(rg, '1'), pin(gg, 'GND')),
      // comparator: reference from RA / RB, output lights the LED
      path('orange', pin(u, 'IN2-'), pt(340, 250), JR), path('black', pin(rb, '2'), pin(gr, 'GND')),
      path('white', pin(u, 'OUT2'), pt(330, 200), JO2), path('white', JO2, pin(rl, '1')), path('white', JO2, pin(ch3, 'P')),
      path('white', pin(rl, '2'), pin(led, 'A')), path('black', pin(led, 'C'), pin(gl, 'GND')),
    ], notes: 'A test circuit for the LM358 op-amp on a single 9 V battery. V1 makes a slow sine, 1.5 V ± 0.5 V at 2 Hz. '
      + 'Amplifier (pins OUT1, IN1−, IN1+): non-inverting, gain = 1 + RF / RG = 1 + 20 k / 10 k = 3, so OUT1 swings 3 V to 6 V in step with the input. '
      + 'Comparator (pins OUT2, IN2−, IN2+): RA and RB hold IN2− at about 1.58 V; when the sine is above that, OUT2 jumps to about 7.5 V and the LED lights, otherwise it sits near 0 V. '
      + 'Open the Scope tab: CH1 is the input and CH2 the amplified output, on the same 1 V scale so the gain of 3 is plain to see; CH3 is the comparator at 2 V per division. '
      + 'Things to try: make RF 47 k and watch OUT1 clip at about 7.5 V (the LM358 cannot reach its positive supply); raise V1\'s frequency; change RB to move the comparator\'s threshold.' };
  }, basicCat);

  // A booster with diode clipping, the classic overdrive shape: a sine goes in, comes out bigger, and has its tops rounded or cut flat.
  // Half 2 of the LM358 buffers a 4.5 V half-supply (VREF) that the signal rides on; half 1 is the gain stage.
  // Wires join only at their ends. VREF crosses the supply wire once, above the chip; that crossing is not a connection.
  R.example('b_clip', 'Op-amp booster with diode clipping', () => {
    const bat = part('battery9v', 60, 300, {}, 0, 'BAT1'), gb = part('ground', 80, 330, {}, 0, 'G1');
    const u = part('lm358', 320, 320, {}, 0, 'U1'), gu = part('ground', 350, 350, {}, 0, 'G2');
    const r1 = part('resistor', 560, 180, { r: 10000 }, 1, 'R1'), r2 = part('resistor', 560, 220, { r: 10000 }, 1, 'R2'), gr = part('ground', 560, 280, {}, 0, 'G3');
    const src = part('acsource', 400, 480, { amp: 0.2, freq: 4, offset: 0 }, 0, 'V1');
    const rf = part('resistor', 290, 350, { r: 68000 }, 1, 'RF'), rg = part('resistor', 290, 450, { r: 10000 }, 1, 'RG');
    const d1 = part('diode', 250, 350, {}, 1, 'D1'), d2 = part('diode', 210, 380, {}, 3, 'D2'), sw = part('toggle', 210, 430, { on: true, label: 'CLIP' }, 0, 'S1');
    const rs = part('resistor', 170, 520, { r: 1000 }, 0, 'RS'), d3 = part('d1n5819', 210, 520, {}, 1, 'D3'), d4 = part('d1n5819', 250, 560, {}, 3, 'D4');
    const ch1 = part('scope', 370, 440, { ch: 1 }, 0, 'CH1'), ch2 = part('scope', 170, 350, { ch: 2 }, 0, 'CH2'), ch3 = part('scope', 250, 520, { ch: 3 }, 0, 'CH3');
    const JV = pt(320, 140), JR = pt(330, 250), JN = pt(290, 430), B1 = pt(210, 600), B2 = pt(250, 600), B3 = pt(290, 600), B4 = pt(430, 600);
    return { name: 'Op-amp booster with diode clipping (LM358)', mode: 'circuit', code: '// Basic circuit — no ESP32, no code. Press Run: the LM358 and the diodes are simulated live.\n', scope: { div: 0.05, trig: 4.5, ch: { 1: { vdiv: 0.2, pos: -20 }, 2: { vdiv: 0.5, pos: -9 }, 3: { vdiv: 0.2, pos: -25 } } }, parts: [bat, gb, u, gu, r1, r2, gr, src, rf, rg, d1, d2, sw, rs, d3, d4, ch1, ch2, ch3], wires: [
      // supply, and the half-supply divider
      path('red', pin(bat, '+'), pt(60, 140), JV), path('red', pin(u, 'VCC'), JV), path('red', JV, pt(560, 140), pin(r1, '1')),
      path('black', pin(bat, '-'), pin(gb, 'GND')), path('black', pin(u, 'GND'), pin(gu, 'GND')), path('black', pin(r2, '2'), pin(gr, 'GND')),
      path('orange', pin(u, 'IN2+'), pt(350, 220), pin(r1, '2')),
      // VREF: the buffered 4.5 V that the source, RG and the clipping pair all return to
      path('green', pin(u, 'OUT2'), JR), path('green', JR, pt(340, 250), pin(u, 'IN2-')), path('green', JR, pt(330, 160), pt(130, 160), pt(130, 600), B1),
      path('green', B1, B2), path('green', B2, B3), path('green', B3, B4), path('green', pin(src, '-'), B4), path('green', pin(rg, '2'), B3),
      path('green', pin(d3, 'K'), B1), path('green', pin(d4, 'A'), B2),
      // input
      path('yellow', pin(src, '+'), pt(370, 480), pin(ch1, 'P')), path('yellow', pin(ch1, 'P'), pt(340, 440), pin(u, 'IN1+')),
      // gain stage: 1 + RF / RG = 7.8, with D1 / D2 across RF when S1 is on
      path('blue', pin(u, 'OUT1'), pt(320, 350), pin(rf, '1')), path('blue', pin(rf, '1'), pin(d1, 'A')), path('blue', pin(d1, 'A'), pin(d2, 'K')), path('blue', pin(d2, 'K'), pin(ch2, 'P')),
      path('white', pin(u, 'IN1-'), pt(330, 430), JN), path('white', pin(rf, '2'), JN), path('white', JN, pin(rg, '1')), path('white', pin(sw, '2'), JN),
      path('orange', pin(d1, 'K'), pin(d2, 'A')), path('orange', pin(d2, 'A'), pin(sw, '1')),
      // hard clipping: RS into a Schottky pair to VREF
      path('blue', pin(ch2, 'P'), pin(rs, '1')), path('purple', pin(rs, '2'), pin(ch3, 'P')), path('purple', pin(ch3, 'P'), pin(d4, 'K')),
    ], notes: 'A booster with diode clipping on one 9 V battery, the circuit behind a guitar overdrive. V1 is a 0.2 V peak sine, slowed to 4 Hz so you can watch it. '
      + 'The lower half of the LM358 amplifies it: gain = 1 + RF / RG = 1 + 68 k / 10 k = 7.8. The upper half buffers 4.5 V (from R1 / R2) so the signal has room to swing both ways on a single battery. '
      + 'Soft clipping: with switch S1 on, diodes D1 and D2 sit across RF. Once the output is about 0.6 V away from 4.5 V, a diode conducts and the gain drops towards 1, so the tops are rounded off. '
      + 'Hard clipping: RS feeds two Schottky diodes (D3, D4) that hold the signal within about 0.3 V of 4.5 V, cutting the tops flat. '
      + 'Open the Scope tab: CH1 (top) is the input, CH2 (middle) the boosted output, CH3 (bottom) the hard-clipped output. All three ride on 4.5 V; the scope is preset to stack them. '
      + 'Things to try: click S1 off and CH2 becomes a clean sine about 3.1 V tall; with S1 off, raise V1\'s amplitude to 0.5 V and the LM358 itself runs out of room, flattening both ends (press AUTOSET on the scope to see all of it); swap D3 and D4 for 1N4148 diodes to clip at 0.6 V instead.' };
  }, basicCat);

  const CHASER = `// ESP32 + 74HC595: 8-LED chaser with shiftOut() (bit-banged on GPIO23 data, GPIO18 clock, GPIO5 latch)
const int DATA_PIN = 23, CLOCK_PIN = 18, LATCH_PIN = 5;

void show(uint8_t bits) {
  digitalWrite(LATCH_PIN, LOW);
  shiftOut(DATA_PIN, CLOCK_PIN, MSBFIRST, bits);   // QH gets bit 7 ... QA gets bit 0
  digitalWrite(LATCH_PIN, HIGH);                    // rising RCLK copies the shift register to the outputs
}

void setup() {
  Serial.begin(115200);
  pinMode(DATA_PIN, OUTPUT); pinMode(CLOCK_PIN, OUTPUT); pinMode(LATCH_PIN, OUTPUT);
  Serial.println("74HC595 chaser");
}

void loop() {
  for (int i = 0; i < 8; i++) { show(1 << i); delay(120); }
  for (int i = 6; i > 0; i--) { show(1 << i); delay(120); }
}
`;
  R.example('ic_595chaser', '★ 74HC595 8-LED chaser (shiftOut)', () => {
    const esp = part('esp32', 100, 100, {}, 0, 'ESP1'), u = part('ic74hc595', 300, 330, {}, 0, 'U1');
    const parts = [esp, u], wires = [], Q = ['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH'], cols = ['red', 'orange', 'yellow', 'green', 'blue', 'white', 'red', 'orange'];
    const J = pt(300, 230), gOE = part('ground', 330, 282, {}, 2, 'GND1'), gU = part('ground', 370, 350, {}, 0, 'GND2');
    parts.push(gOE, gU);
    wires.push(path('red', pin(esp, '3V3'), pt(100, 230), J), path('red', J, pin(u, 'VCC')), path('red', J, pt(360, 230), pin(u, 'SRCLR')));
    wires.push(path('black', pin(u, 'OE'), pin(gOE, 'GND')), path('black', pin(u, 'GND'), pin(gU, 'GND')));
    wires.push(path('blue', pin(esp, 'D23'), pt(240, 250), pt(320, 250), pin(u, 'SER')), path('yellow', pin(esp, 'D18'), pt(180, 260), pt(350, 260), pin(u, 'SRCLK')), path('green', pin(esp, 'D5'), pt(170, 270), pt(340, 270), pin(u, 'RCLK')));
    Q.forEach((n, i) => {
      const x = 200 + i * 30, lane = 345 + i * 7, pp = pin(u, n);
      const r = part('resistor', x, 410, { r: 330 }, 1, 'R' + (i + 1)), l = part('led', x, 470, { color: cols[i] }, 1, 'LED' + (i + 1)), g = part('ground', x, 500, {}, 0, 'G' + (i + 3));
      parts.push(r, l, g);
      wires.push(n === 'QA' ? path('orange', pp, pt(310, 290), pt(290, 290), pt(290, lane), pt(x, lane), pin(r, '1')) : path('orange', pp, pt(pp.x, lane), pt(x, lane), pin(r, '1')));
      wires.push(path('orange', pin(r, '2'), pin(l, 'A')), path('black', pin(l, 'C'), pin(g, 'GND')));
    });
    return { name: '74HC595 8-LED chaser (real firmware)', mode: 'qemu', code: CHASER, parts, wires, notes: 'shiftOut() bit-bangs GPIO23 (SER) and GPIO18 (SRCLK); a rising edge on GPIO5 (RCLK) latches the byte onto QA…QH. The 595 model evaluates every GPIO edge in lock-step with the emulated ESP32, so the chaser is exactly what the firmware sends. OE̅ is tied low, SRCLR̅ high.' };
  });
})(typeof window !== 'undefined' ? window : globalThis);
