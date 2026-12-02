/* Environment stimuli: which inputs of which sensor a person can change, and how they are shown.
 * Every key here is a property the part's own emulator already reads (the same field the
 * Inspector edits). Ranges are taken from the part definition at run time, so the HUD can never
 * offer a value the emulator does not accept. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);

  /**
   * @typedef {{ key: string, label: string, unit: string, digits?: number }} Slider
   * @typedef {{ title: string, sliders: Slider[], toggle?: { key: string, label: string },
   *   pulse?: { label: string, ms: number }, shake?: boolean, tilt?: boolean, note: string }} Stimulus
   */
  /** @type {Record<string, Stimulus>} */
  const TABLE = {
    hcsr04: { title: 'Distance to the obstacle', sliders: [{ key: 'cm', label: 'Distance', unit: 'cm', digits: 0 }],
      note: 'Sets how long the ECHO pulse lasts after each TRIG pulse.' },
    pir: { title: 'Motion in front of the lens', sliders: [{ key: 'hold', label: 'Hold time', unit: 's', digits: 1 }],
      toggle: { key: 'motion', label: 'Motion present' }, pulse: { label: 'Trigger motion', ms: 400 },
      note: 'OUT goes high on motion and stays high for the hold time. More motion restarts the timer.' },
    ldr: { title: 'Light on the cell', sliders: [{ key: 'lux', label: 'Light', unit: 'lux', digits: 0 }],
      note: 'More light lowers the cell’s resistance.' },
    ldrmod: { title: 'Light on the cell', sliders: [{ key: 'lux', label: 'Light', unit: 'lux', digits: 0 }, { key: 'thr', label: 'Trimpot threshold', unit: '', digits: 2 }],
      note: 'AO follows the light level. DO switches at the trimpot threshold.' },
    sound: { title: 'Sound at the microphone', sliders: [{ key: 'db', label: 'Ambient noise', unit: 'dB', digits: 0 }, { key: 'thr', label: 'Trimpot threshold', unit: '', digits: 2 }],
      pulse: { label: 'Clap', ms: 250 }, note: 'AO follows the sound level. DO switches at the trimpot threshold.' },
    soil: { title: 'Moisture around the probe', sliders: [{ key: 'moist', label: 'Moisture', unit: '%', digits: 0 }, { key: 'thr', label: 'Threshold', unit: '', digits: 2 }],
      note: 'AO falls as the probe gets wetter.' },
    mq2: { title: 'Gas around the sensor', sliders: [{ key: 'ppm', label: 'Gas', unit: 'ppm', digits: 0 }, { key: 'thr', label: 'Trimpot threshold', unit: '', digits: 2 }],
      note: 'AO follows the gas level. DO switches at the trimpot threshold.' },
    dht11: { title: 'Air around the sensor', sliders: [{ key: 'temp', label: 'Temperature', unit: '°C', digits: 0 }, { key: 'hum', label: 'Humidity', unit: '%', digits: 0 }],
      note: 'The sensor answers on its single data wire with these values.' },
    dht22: { title: 'Air around the sensor', sliders: [{ key: 'temp', label: 'Temperature', unit: '°C', digits: 1 }, { key: 'hum', label: 'Humidity', unit: '%', digits: 1 }],
      note: 'The sensor answers on its single data wire with these values.' },
    ds18b20: { title: 'Temperature at the sensor', sliders: [{ key: 'temp', label: 'Temperature', unit: '°C', digits: 1 }],
      note: 'The sensor reports this value over 1-Wire.' },
    bme280: { title: 'Air around the sensor', sliders: [{ key: 'temp', label: 'Temperature', unit: '°C', digits: 1 }, { key: 'hum', label: 'Humidity', unit: '%', digits: 0 }, { key: 'press', label: 'Pressure', unit: 'hPa', digits: 0 }],
      note: 'The sensor’s I2C registers decode to these values.' },
    bmp280: { title: 'Air around the sensor', sliders: [{ key: 'temp', label: 'Temperature', unit: '°C', digits: 1 }, { key: 'press', label: 'Pressure', unit: 'hPa', digits: 0 }],
      note: 'The sensor’s I2C registers decode to these values.' },
    mpu6050: { title: 'Motion of the board', tilt: true, shake: true,
      sliders: [{ key: 'ax', label: 'Accel X', unit: 'g', digits: 2 }, { key: 'ay', label: 'Accel Y', unit: 'g', digits: 2 }, { key: 'az', label: 'Accel Z', unit: 'g', digits: 2 },
        { key: 'gx', label: 'Gyro X', unit: '°/s', digits: 0 }, { key: 'gy', label: 'Gyro Y', unit: '°/s', digits: 0 }, { key: 'gz', label: 'Gyro Z', unit: '°/s', digits: 0 }],
      note: 'The accelerometer and gyro registers follow these values. Tilting sets the direction of gravity.' },
    tilt: { title: 'Angle of the switch', sliders: [{ key: 'tilt', label: 'Tilt angle', unit: '\u00b0', digits: 0 }],
      note: 'Tilting the switch moves the ball inside, which opens or closes the contact.' },
    reed: { title: 'Magnet near the switch', sliders: [], toggle: { key: 'magnet', label: 'Magnet near the switch' },
      note: 'A magnet brought close operates the contact.' },
    photodiode: { title: 'Light on the diode', sliders: [{ key: 'lux', label: 'Light', unit: 'lux', digits: 0 }],
      note: 'More light means more photocurrent.' },
    phototransistor: { title: 'Light on the transistor', sliders: [{ key: 'lux', label: 'Light', unit: 'lux', digits: 0 }],
      note: 'More light lets more current through.' },
    ntc: { title: 'Temperature at the thermistor', sliders: [{ key: 'temp', label: 'Temperature', unit: '\u00b0C', digits: 0 }],
      note: 'The resistance falls as the temperature rises.' },
    hx711: { title: 'Weight on the load cell', sliders: [{ key: 'grams', label: 'Weight', unit: 'g', digits: 0 }],
      note: 'The amplifier clocks out a reading for this weight.' },
  };

  /** @param {number} v @param {number} lo @param {number} hi */
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  /**
   * The controls for one part, with ranges read from its definition.
   * @param {any} part
   * @param {any} def the part definition (Parts.T[type])
   */
  function forPart(part, def) {
    const spec = part && TABLE[part.type];
    if (!spec || !def) return null;
    /** @type {any[]} */
    const edit = def.edit || [];
    const sliders = [];
    for (const s of spec.sliders) {
      const e = edit.find((q) => q.k === s.key && q.t === 'range');
      if (!e) continue;   // the emulator has no such input, so the HUD does not offer one
      sliders.push({ key: s.key, label: s.label, unit: s.unit, digits: s.digits || 0, min: +e.min, max: +e.max, step: e.log ? 0 : (+e.step || 1), log: !!e.log });
    }
    const toggle = spec.toggle && edit.some((q) => q.k === /** @type {any} */ (spec.toggle).key && q.t === 'bool') ? spec.toggle : null;
    const pulse = spec.pulse && def.interactive ? spec.pulse : null;
    return { type: String(part.type), title: spec.title, note: spec.note, sliders: sliders, toggle: toggle, pulse: pulse, shake: !!spec.shake, tilt: !!spec.tilt };
  }
  /** @param {{ min: number, max: number, log: boolean }} s @param {number} value @returns {number} 0..1 */
  function toUnit(s, value) {
    const v = clamp(+value, s.min, s.max);
    return s.log ? (Math.log10(v) - Math.log10(s.min)) / (Math.log10(s.max) - Math.log10(s.min)) : (v - s.min) / (s.max - s.min);
  }
  /** @param {{ min: number, max: number, log: boolean, step: number }} s @param {number} u 0..1 @returns {number} */
  function fromUnit(s, u) {
    const t = clamp(u, 0, 1);
    if (s.log) return Math.pow(10, Math.log10(s.min) + t * (Math.log10(s.max) - Math.log10(s.min)));
    const raw = s.min + t * (s.max - s.min);
    return s.step > 0 ? clamp(Math.round(raw / s.step) * s.step, s.min, s.max) : raw;
  }
  /** Gravity as the accelerometer sees it for a pitch and roll in degrees, in g. @param {number} pitch @param {number} roll */
  function gravity(pitch, roll) {
    const p = (pitch * Math.PI) / 180, r = (roll * Math.PI) / 180;
    return { ax: -Math.sin(p), ay: Math.sin(r) * Math.cos(p), az: Math.cos(r) * Math.cos(p) };
  }
  /** Pitch and roll, in degrees, for an accelerometer reading. @param {number} ax @param {number} ay @param {number} az */
  function attitude(ax, ay, az) {
    return { pitch: (Math.atan2(-ax, Math.sqrt(ay * ay + az * az)) * 180) / Math.PI, roll: (Math.atan2(ay, az) * 180) / Math.PI };
  }

  const api = { TABLE: TABLE, TYPES: Object.keys(TABLE), forPart: forPart, toUnit: toUnit, fromUnit: fromUnit, gravity: gravity, attitude: attitude };
  root.LabStimuli = api;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
