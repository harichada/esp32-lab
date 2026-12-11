/* Lab3D workbench parts: procedural models for the parts a learner wires first.
 * Every model is drawn in the part's own frame (millimetres; x along the pin row, -z toward
 * the side where the 2D artwork sits, y up from the seat). Anything that changes while the
 * circuit runs is set in update() from the simulator's own part state. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Lab3D = root.Lab3D || (root.Lab3D = {});
  const U = 0.254;   // one 2D unit in millimetres (10 units = 0.1 inch)
  /** @type {Record<string, number>} */
  const LED_HEX = { red: 0xff2a2a, green: 0x22e06a, blue: 0x3b82f6, yellow: 0xffd60a, white: 0xf3f6ff, orange: 0xff8a1f };

  /** @typedef {Lab.PartCtx} Ctx */
  /** @typedef {Lab.PartBuilt} Built */

  /** @param {Ctx} c @param {number} top */
  function legs(c, top) { for (const p of c.pins) c.leg(p.x, p.z, top); }
  /** Middle of the pin row. @param {Ctx} c */
  function mid(c) {
    let x = 0, z = 0;
    for (const p of c.pins) { x += p.x; z += p.z; }
    return { x: x / c.pins.length, z: z / c.pins.length };
  }

  /** 5 mm LED: flange, barrel, and dome in one lathe. Brightness is the solver's own value. @param {Ctx} c @returns {Built} */
  function led(c) {
    const T = c.T, m = mid(c), ir = c.part.type === 'irled';
    legs(c, 5);
    /** @type {any[]} */
    const prof = [new T.Vector2(0, 0), new T.Vector2(2.9, 0), new T.Vector2(2.9, 1), new T.Vector2(2.5, 1), new T.Vector2(2.5, 6.2)];
    for (let i = 1; i <= 6; i++) { const a = (i / 6) * Math.PI / 2; prof.push(new T.Vector2(2.5 * Math.cos(a), 6.2 + 2.5 * Math.sin(a))); }
    const hex = ir ? 0xb388ff : (LED_HEX[String(c.part.props && c.part.props.color)] || LED_HEX.red);
    const mat = c.bin.track(new T.MeshStandardMaterial({
      color: new T.Color(ir ? 0xc9d4ff : hex).convertSRGBToLinear().multiplyScalar(ir ? 0.55 : 0.8), emissive: new T.Color(hex).convertSRGBToLinear(), emissiveIntensity: 0,
      transparent: true, opacity: 0.86, roughness: 0.25, metalness: 0, envMapIntensity: c.engine && c.engine.scene.environment ? Lab3D.ENV_INTENSITY : 0,
    }));
    const mesh = new T.Mesh(c.bin.track(new T.LatheGeometry(prof, 18)), mat);
    mesh.position.set(m.x, 5, m.z);
    c.group.add(mesh);
    return {
      h: 14,
      update(st) {
        const b = st && !st.burned ? (st.bright || 0) : 0;
        mat.emissiveIntensity = b * 2.6;
        mat.opacity = 0.86 + 0.12 * b;
      },
    };
  }

  /** Axial resistor with its four colour bands, read from the lab's own band table. @param {Ctx} c @returns {Built} */
  function resistor(c) {
    const a = c.pins[0], b = c.pins[c.pins.length - 1], cx = (a.x + b.x) / 2, len = Math.abs(b.x - a.x);
    legs(c, 3);
    c.put('cylX', 'tin', cx, 3, a.z, len, 0.28, 0.28);
    c.put('cylX', 'resBody', cx, 3, a.z, 6.3, 1.15, 1.15);
    const P = root.Parts;
    const bands = P && P.bands ? P.bands(+c.part.props.r) : ['#000', '#000', '#000', '#c9a227'];
    const at = [-2.1, -1.2, -0.3, 1.9];
    bands.forEach((/** @type {string} */ hex, /** @type {number} */ i) => {
      c.put('cylX', 'tint', cx + at[i], 3, a.z, 0.55, 1.22, 1.22, new c.T.Color(hex).convertSRGBToLinear().getHex());
    });
    return { h: 5 };
  }

  /** 6 mm tactile switch. The cap goes down while the simulator holds the button pressed. @param {Ctx} c @returns {Built} */
  function pushbutton(c) {
    const T = c.T, m = mid(c);
    legs(c, 1.5);
    c.put('box', 'ic', m.x, 2.2, m.z, 6, 3.4, 6);
    c.put('box', 'steel', m.x, 4.05, m.z, 5.2, 0.3, 5.2);
    const cap = new T.Mesh(c.bin.track(new T.CylinderGeometry(1.7, 1.7, 1.6, 18)), c.mats.get('capRed'));
    cap.position.set(m.x, 5, m.z);
    c.group.add(cap);
    return { h: 6.5, update(st) { cap.position.y = st && st.pressed ? 4.3 : 5; } };
  }

  /** Rotary potentiometer. The knob angle follows the part's position, as the 2D knob does. @param {Ctx} c @returns {Built} */
  function potentiometer(c) {
    const T = c.T, m = mid(c);
    legs(c, 1);
    c.put('cylY', 'potBase', m.x, 3.25, m.z, 4.6, 5.5, 4.6);
    const knob = new T.Mesh(c.bin.track(new T.CylinderGeometry(2.7, 3, 4.5, 20)), c.mats.get('knob'));
    knob.position.set(m.x, 8.25, m.z);
    const mark = new T.Mesh(c.bin.track(new T.BoxGeometry(0.6, 0.5, 2.6)), c.mats.get('ic'));
    mark.position.set(0, 2.3, -1.4);
    knob.add(mark);
    c.group.add(knob);
    return {
      h: 11,
      update(st, part) { knob.rotation.y = -((-135 + 270 * (+part.props.pos || 0)) * Math.PI) / 180; },
    };
  }

  /** Piezo buzzer. The ring on top shows only while the solver says current is flowing through it. @param {Ctx} c @returns {Built} */
  function buzzer(c) {
    const T = c.T, m = mid(c);
    legs(c, 1);
    c.put('cylY', 'plastic', m.x, 5, m.z, 6, 9, 6);
    c.put('cylY', 'ic', m.x, 9.56, m.z, 1.1, 0.1, 1.1);
    const geo = c.bin.track(new T.TorusGeometry(3.6, 0.32, 8, 28));
    geo.rotateX(Math.PI / 2);
    const ring = new T.Mesh(geo, c.bin.track(new T.MeshBasicMaterial({ color: 0xf59e0b, toneMapped: false })));
    ring.position.set(m.x, 9.75, m.z);
    ring.visible = false;
    c.group.add(ring);
    return { h: 10.5, update(st) { ring.visible = !!(st && st.on); } };
  }

  /** SSD1306 OLED module. The screen is redrawn from the simulated display's own pixels when they change. @param {Ctx} c @returns {Built} */
  function ssd1306(c) {
    const T = c.T, m = mid(c);
    legs(c, 2.5);
    c.put('box', 'plastic', m.x, 1.25, m.z, c.pins.length * 2.54, 2.5, 2.5);
    c.put('box', 'oledPcb', m.x, 3.1, m.z - 11.5, 27, 1.2, 27.3);
    c.put('box', 'ic', m.x, 3.82, m.z - 12, 25, 0.24, 14.5);
    const cv = root.document.createElement('canvas');
    cv.width = 128; cv.height = 64;
    const g = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d'));
    const img = g.createImageData(128, 64);
    for (let i = 0; i < img.data.length; i += 4) { img.data[i] = 4; img.data[i + 1] = 8; img.data[i + 2] = 12; img.data[i + 3] = 255; }
    g.putImageData(img, 0, 0);
    const tex = c.bin.track(new T.CanvasTexture(cv));
    tex.magFilter = T.NearestFilter; tex.minFilter = T.LinearFilter; tex.generateMipmaps = false; tex.encoding = T.sRGBEncoding;
    const geo = c.bin.track(new T.PlaneGeometry(22.4, 11.2));
    geo.rotateX(-Math.PI / 2);
    const screen = new T.Mesh(geo, c.bin.track(new T.MeshBasicMaterial({ map: tex, toneMapped: false })));
    screen.position.set(m.x, 3.96, m.z - 12);
    c.group.add(screen);
    let drawn = -1, hadDev = false;
    return {
      h: 5, box: [m.x - 13.5, m.z - 25.2, m.x + 13.5, m.z + 1.4],
      update(st, part, env) {
        const dev = env.i2c ? env.i2c[part.id] : null;
        if (!dev) {
          if (hadDev) { for (let i = 0; i < img.data.length; i += 4) { img.data[i] = 4; img.data[i + 1] = 8; img.data[i + 2] = 12; } g.putImageData(img, 0, 0); tex.needsUpdate = true; hadDev = false; drawn = -1; }
          return;
        }
        if (dev.version === drawn) return;
        drawn = dev.version; hadDev = true;
        const d = img.data;
        for (let y = 0; y < 64; y++) {
          for (let x = 0; x < 128; x++) {
            const o = (y * 128 + x) * 4, on = dev.lit(x, y);
            d[o] = on ? 120 : 4; d[o + 1] = on ? 220 : 8; d[o + 2] = on ? 255 : 12;
          }
        }
        g.putImageData(img, 0, 0);
        tex.needsUpdate = true;
      },
    };
  }

  /** VS1838B IR receiver. The dot lights only while the part's output is being pulled low by a frame. @param {Ctx} c @returns {Built} */
  function irrecv(c) {
    const T = c.T, m = mid(c);
    legs(c, 4);
    c.put('box', 'ic', m.x, 7.5, m.z - 0.3, 6, 7, 4.5);
    const dome = new T.Mesh(c.bin.track(new T.SphereGeometry(2.2, 14, 10)), c.mats.get('ic'));
    dome.position.set(m.x, 8, m.z + 1.9);
    const dot = new T.Mesh(c.bin.track(new T.SphereGeometry(0.75, 10, 8)), c.bin.track(new T.MeshBasicMaterial({ color: 0xb388ff, toneMapped: false })));
    dot.position.set(m.x, 11.7, m.z - 0.3);
    dot.visible = false;
    c.group.add(dome, dot);
    return { h: 12.5, update(st) { dot.visible = !!(st && st.lvl === 0); } };
  }

  /** A part with no detailed model yet: a labelled block over its footprint, so the circuit is still complete. @param {Ctx} c @returns {Built} */
  function block(c) {
    const T = c.T;
    legs(c, 1.2);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of c.pins) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    if (!c.pins.length) { x0 = z0 = 0; x1 = z1 = 2.54; }
    const oneRow = z1 - z0 < 1;
    x0 -= 1.4; x1 += 1.4;
    if (oneRow) { z1 = z0 + 1.4; z0 -= 7; } else { z0 += 1.2; z1 -= 1.2; if (z1 - z0 < 2) { z0 -= 1.4; z1 += 1.4; } }
    const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    c.put('box', 'block', cx, 2.7, cz, w, 3, d);
    const label = String((c.def && c.def.label) || c.part.type).replace(/\s*\(.*$/, '').slice(0, 22);
    const k = 22, cv = root.document.createElement('canvas');
    cv.width = Math.max(32, Math.round(w * k)); cv.height = Math.max(24, Math.round(d * k));
    const g = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d'));
    g.fillStyle = '#2a2f38'; g.fillRect(0, 0, cv.width, cv.height);
    g.fillStyle = '#cfd6df'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const px = Math.max(9, Math.min(cv.height * 0.42, (cv.width * 0.9) / Math.max(4, label.length) / 0.6));
    g.font = '600 ' + Math.round(px) + 'px ui-monospace, Menlo, Consolas, monospace';
    g.fillText(label, cv.width / 2, cv.height / 2);
    const tex = c.bin.track(new T.CanvasTexture(cv));
    tex.encoding = T.sRGBEncoding;
    const geo = c.bin.track(new T.PlaneGeometry(w * 0.96, d * 0.96));
    geo.rotateX(-Math.PI / 2);
    const face = new T.Mesh(geo, c.bin.track(new T.MeshStandardMaterial({ map: tex, roughness: 0.8, metalness: 0 })));
    face.position.set(cx, 4.22, cz);
    c.group.add(face);
    return { h: 4.5, box: [x0, z0, x1, z1] };
  }

  /** @type {Record<string, (c: Ctx) => Built>} */
  const BUILDERS = { led: led, irled: led, resistor: resistor, pushbutton: pushbutton, potentiometer: potentiometer, buzzer: buzzer, ssd1306: ssd1306, irrecv: irrecv };

  Lab3D.parts3d = {
    U: U,
    /** Part types that have a detailed model. Everything else is drawn as a labelled block. */
    MODELLED: Object.keys(BUILDERS),
    legs: legs, mid: mid,
    /** Add a model for a part type. @param {string} type @param {(c: Ctx) => Built} fn */
    register(type, fn) { BUILDERS[type] = fn; if (Lab3D.parts3d.MODELLED.indexOf(type) < 0) Lab3D.parts3d.MODELLED.push(type); },
    /** @param {string} type */
    has: (type) => Object.prototype.hasOwnProperty.call(BUILDERS, type),
    /** @param {Ctx} c @returns {Built} */
    build(c) { return (BUILDERS[c.part.type] || block)(c); },
  };
  if (typeof module !== 'undefined' && module && module.exports) module.exports = { U: U, MODELLED: Object.keys(BUILDERS) };
})(typeof window !== 'undefined' ? window : globalThis);
