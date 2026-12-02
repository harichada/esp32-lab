/* Lab3D sensors: models for the library's environmental and physical sensors, each with a
 * visible stimulus (a sensing cone, a light beam, a liquid level) and, where it is natural,
 * a part of the scene you can drag. The stimulus is drawn from the part's own properties,
 * which are the values the emulator reads; dragging only proposes a new value, and the
 * bridge's setProp command is what changes it. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Lab3D = root.Lab3D || (root.Lab3D = {});
  const P3 = Lab3D.parts3d;
  if (!P3) return;
  const S = () => root.LabStimuli;
  /** @typedef {Lab.PartCtx} Ctx */
  const reg = /** @type {(type: string, fn: (c: Lab.PartCtx) => Lab.PartBuilt) => void} */ (P3.register);

  /** A see-through, unlit shape for something that is not a physical part: a cone of sound, a beam of light. */
  function ghost(/** @type {Ctx} */ c, /** @type {any} */ geo, /** @type {number} */ hex, /** @type {number} */ opacity) {
    const T = c.T;
    const mat = c.bin.track(new T.MeshBasicMaterial({ color: hex, transparent: true, opacity: opacity, depthWrite: false, side: T.DoubleSide, toneMapped: false }));
    const mesh = new T.Mesh(c.bin.track(geo), mat);
    mesh.renderOrder = 3;
    c.group.add(mesh);
    return mesh;
  }
  function solid(/** @type {Ctx} */ c, /** @type {any} */ geo, /** @type {string} */ mat) {
    const mesh = new c.T.Mesh(c.bin.track(geo), c.mats.get(mat));
    c.group.add(mesh);
    return mesh;
  }
  /** The stimulus slider for a key, with its range, or null. */
  function slider(/** @type {Ctx} */ c, /** @type {string} */ key) {
    const spec = S() ? S().forPart(c.part, c.def) : null;
    return spec ? (spec.sliders.find((/** @type {{ key: string }} */ s) => s.key === key) || null) : null;
  }
  /** 0..1 position of a property within its slider range. */
  function unit(/** @type {any} */ s, /** @type {any} */ part, /** @type {string} */ key) { return s && S() ? S().toUnit(s, +part.props[key]) : 0; }
  /** A drag that moves one slider: right and up raise it. */
  function dragSlider(/** @type {any} */ mesh, /** @type {any} */ s, /** @type {string} */ key, /** @type {number} */ px) {
    if (!s) return undefined;
    return {
      mesh: mesh, kind: /** @type {'stim'} */ ('stim'),
      begin: (/** @type {any} */ part) => S().toUnit(s, +part.props[key]),
      move: (/** @type {number} */ dx, /** @type {number} */ dy, /** @type {number} */ u0) => ({ [key]: S().fromUnit(s, u0 + (dx - dy) / px) }),
    };
  }
  /** A bar that grows and warms with temperature. */
  function thermo(/** @type {Ctx} */ c, /** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ base) {
    const T = c.T;
    const mat = c.bin.track(new T.MeshBasicMaterial({ color: 0x3b82f6, toneMapped: false }));
    const bar = new T.Mesh(c.bin.track(new T.BoxGeometry(1.2, 1, 1.2)), mat);
    c.group.add(bar);
    const cold = new T.Color(0x3b82f6), hot = new T.Color(0xef4444);
    return (/** @type {number} */ u) => {
      const h = 2 + u * 14;
      bar.scale.y = h; bar.position.set(x, base + h / 2, z);
      mat.color.copy(cold).lerp(hot, u);
    };
  }

  // HC-SR04: two transducer cans, the cone they listen in, and the obstacle the echo comes back from.
  reg('hcsr04', (c) => {
    const T = c.T, m = P3.mid(c), s = slider(c, 'cm');
    P3.legs(c, 3);
    c.put('box', 'pcbBlue', m.x, 13, m.z - 1.2, 45, 20, 1.6);
    c.put('cylZ', 'aluminium', m.x - 13, 13, m.z - 8, 8, 8, 12);
    c.put('cylZ', 'aluminium', m.x + 13, 13, m.z - 8, 8, 8, 12);
    c.put('cylZ', 'ic', m.x - 13, 13, m.z - 14.1, 6.6, 6.6, 0.2);
    c.put('cylZ', 'ic', m.x + 13, 13, m.z - 14.1, 6.6, 6.6, 0.2);
    c.put('box', 'steel', m.x, 20, m.z - 3, 9, 3, 2.4);   // the crystal
    const coneGeo = new T.ConeGeometry(1, 1, 28, 1, true);
    coneGeo.rotateX(Math.PI / 2);        // apex toward +z, opening toward -z
    coneGeo.translate(0, 0, -0.5);       // apex at the origin
    const cone = ghost(c, coneGeo, 0x00f0ff, 0.14);
    cone.position.set(m.x, 13, m.z - 14);
    const wall = solid(c, new T.BoxGeometry(34, 26, 2), 'white');
    const place = (/** @type {any} */ part) => {
      const d = 8 + unit(s, part, 'cm') * 70;   // 2..400 cm drawn as 8..78 mm: the scene is not to scale
      wall.position.set(m.x, 13, m.z - 14 - d);
      cone.scale.set(d * 0.27, d * 0.27, d);
    };
    place(c.part);
    return { h: 24, box: [m.x - 23, m.z - 15, m.x + 23, m.z + 2], update: (st, part) => place(part), handle: dragSlider(wall, s, 'cm', 220) };
  });

  // HC-SR501: Fresnel dome, the zone it watches, and something moving in or out of that zone.
  reg('pir', (c) => {
    const T = c.T, m = P3.mid(c), cz = m.z - 12;
    P3.legs(c, 2);
    c.put('box', 'pcbGreen', m.x, 3, cz, 32, 1.6, 24);
    c.put('box', 'white', m.x, 5, cz, 23, 2.4, 23);
    const dome = new T.Mesh(c.bin.track(new T.SphereGeometry(11.5, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2)),
      c.bin.track(new T.MeshStandardMaterial({ color: 0xf4f4f0, emissive: 0xf59e0b, emissiveIntensity: 0, roughness: 0.45, metalness: 0 })));
    dome.position.set(m.x, 6, cz);
    c.group.add(dome);
    const coneGeo = new T.ConeGeometry(26, 36, 28, 1, true);
    coneGeo.rotateX(Math.PI);            // apex down, on the dome
    coneGeo.translate(0, 18, 0);
    const cone = ghost(c, coneGeo, 0xf59e0b, 0.12);
    cone.position.set(m.x, 16, cz);
    const target = solid(c, new T.SphereGeometry(3.2, 16, 12), 'capRed');
    return {
      h: 18, box: [m.x - 17, cz - 13, m.x + 17, m.z + 2],
      update(st, part) {
        const inZone = part.props.motion === true || part.props.motion === 'true' || !!(st && st.pressed);
        target.position.set(m.x + (inZone ? 0 : 36), 38, cz);
        dome.material.emissiveIntensity = st && st.out ? 0.9 : 0;   // OUT, as the emulator drives it
      },
      handle: {
        mesh: target, kind: 'stim',
        begin: (part) => (part.props.motion === true || part.props.motion === 'true' ? 1 : 0),
        // Dragging the target toward the lens (left) puts it in the zone; away (right) takes it out.
        move: (dx, dy, u0) => ({ motion: (u0 - dx / 90) > 0.5 }),
      },
    };
  });

  /** A cadmium-sulphide cell face: the serpentine track between two electrodes. */
  function cdsFace(/** @type {Ctx} */ c, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, /** @type {number} */ r) {
    const T = c.T, cv = root.document.createElement('canvas');
    cv.width = cv.height = 96;
    const g = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d'));
    g.fillStyle = '#c2552d'; g.beginPath(); g.arc(48, 48, 47, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#f0e6d0'; g.lineWidth = 5; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(14, 20);
    for (let i = 0; i < 6; i++) { const yy = 20 + i * 11; g.lineTo(i % 2 ? 14 : 82, yy); g.lineTo(i % 2 ? 14 : 82, yy + 11); }
    g.stroke();
    const tex = c.bin.track(new T.CanvasTexture(cv));
    tex.encoding = T.sRGBEncoding;
    const geo = c.bin.track(new T.CircleGeometry(r, 24));
    geo.rotateX(-Math.PI / 2);
    const face = new T.Mesh(geo, c.bin.track(new T.MeshStandardMaterial({ map: tex, roughness: 0.8, metalness: 0 })));
    face.position.set(x, y, z);
    c.group.add(face);
  }
  /** Light falling on a cell from above. Brighter light is a more solid beam. */
  function lightBeam(/** @type {Ctx} */ c, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) {
    const geo = new c.T.ConeGeometry(7, 30, 24, 1, true);
    geo.translate(0, 15, 0);             // base (wide end) on the cell, apex at the lamp above
    const beam = ghost(c, geo, 0xfde68a, 0.1);
    beam.position.set(x, y, z);
    return beam;
  }

  reg('ldr', (c) => {
    const m = P3.mid(c), s = slider(c, 'lux');
    P3.legs(c, 5);
    c.put('cylY', 'cds', m.x, 6, m.z, 2.6, 2, 2.6);
    cdsFace(c, m.x, 7.02, m.z, 2.5);
    const beam = lightBeam(c, m.x, 7.2, m.z);
    return { h: 9, update(st, part) { beam.material.opacity = 0.04 + unit(s, part, 'lux') * 0.42; }, handle: dragSlider(beam, s, 'lux', 180) };
  });

  reg('ldrmod', (c) => {
    const m = P3.mid(c), s = slider(c, 'lux'), far = m.z - 26;
    P3.legs(c, 2.5);
    c.put('box', 'plastic', m.x, 1.25, m.z, c.pins.length * 2.54, 2.5, 2.5);
    c.put('box', 'pcbBlue', m.x, 3.1, m.z - 14, 15, 1.2, 32);
    c.put('box', 'potBase', m.x, 6.2, m.z - 12, 6.8, 5, 6.8);
    c.put('cylY', 'brass', m.x, 9, m.z - 12, 1.5, 0.6, 1.5);
    c.put('box', 'ic', m.x, 4.4, m.z - 21, 5, 1.4, 4);
    c.put('cylY', 'cds', m.x, 5.5, far, 2.6, 3.6, 2.6);
    cdsFace(c, m.x, 7.32, far, 2.5);
    const beam = lightBeam(c, m.x, 7.5, far);
    return { h: 10, box: [m.x - 8.5, far - 4, m.x + 8.5, m.z + 2], update(st, part) { beam.material.opacity = 0.04 + unit(s, part, 'lux') * 0.42; }, handle: dragSlider(beam, s, 'lux', 180) };
  });

  // Sound module: electret capsule and the comparator's trimpot. The ring grows with the level, and jumps on a clap.
  reg('sound', (c) => {
    const T = c.T, m = P3.mid(c), s = slider(c, 'db'), far = m.z - 27;
    P3.legs(c, 2.5);
    c.put('box', 'plastic', m.x, 1.25, m.z, c.pins.length * 2.54, 2.5, 2.5);
    c.put('box', 'pcbRed', m.x, 3.1, m.z - 15, 15, 1.2, 34);
    c.put('box', 'potBase', m.x, 6.2, m.z - 11, 6.8, 5, 6.8);
    c.put('cylY', 'brass', m.x, 9, m.z - 11, 1.5, 0.6, 1.5);
    c.put('box', 'ic', m.x, 4.4, m.z - 19, 5, 1.4, 4);
    c.put('cylY', 'aluminium', m.x, 7, far, 4.9, 6.6, 4.9);
    c.put('cylY', 'ic', m.x, 10.36, far, 4.2, 0.1, 4.2);
    const capsule = solid(c, new T.CylinderGeometry(5, 5, 7, 16), 'aluminium');
    capsule.material = c.bin.track(new T.MeshBasicMaterial({ visible: false }));   // the capsule's hit area
    capsule.position.set(m.x, 7, far);
    const ringGeo = new T.TorusGeometry(1, 0.06, 6, 36);
    ringGeo.rotateX(Math.PI / 2);
    const ring = ghost(c, ringGeo, 0x00f0ff, 0.8);
    ring.position.set(m.x, 10.6, far);
    return {
      h: 11, box: [m.x - 8.5, far - 6, m.x + 8.5, m.z + 2],
      update(st, part) {
        const r = 5.5 + unit(s, part, 'db') * 12 + (st && st.clap ? 6 : 0);
        ring.scale.set(r, 1, r);
        ring.material.color.setHex(st && st.clap ? 0xf59e0b : 0x00f0ff);
      },
      handle: { mesh: capsule, kind: 'press' },   // pressing the capsule is a clap, while a run is live
    };
  });

  // Capacitive soil probe: the fork, and the water or wet soil rising around it.
  reg('soil', (c) => {
    const T = c.T, m = P3.mid(c), s = slider(c, 'moist');
    P3.legs(c, 2.5);
    c.put('box', 'plastic', m.x, 1.25, m.z, c.pins.length * 2.54, 2.5, 2.5);
    c.put('box', 'pcbBlack', m.x, 3.1, m.z - 10, 22, 1.2, 22);
    c.put('box', 'ic', m.x, 4.3, m.z - 8, 5, 1.2, 4);
    c.put('box', 'pcbBlack', m.x - 6.5, 3.1, m.z - 50, 7, 1.2, 60);
    c.put('box', 'pcbBlack', m.x + 6.5, 3.1, m.z - 50, 7, 1.2, 60);
    const level = ghost(c, new T.BoxGeometry(26, 7, 1), 0x38bdf8, 0.28);
    const tip = m.z - 80;
    return {
      h: 6, box: [m.x - 12, tip, m.x + 12, m.z + 2],
      update(st, part) {
        const len = Math.max(0.5, unit(s, part, 'moist') * 60);   // 100% covers the whole fork
        level.scale.z = len; level.position.set(m.x, 3.1, tip + len / 2);
      },
      handle: dragSlider(level, s, 'moist', 160),
    };
  });

  /** DHT shell with its vent grid. */
  function dht(/** @type {string} */ shell) {
    /** @param {Ctx} c @returns {Lab.PartBuilt} */
    return (c) => {
      const T = c.T, m = P3.mid(c), s = slider(c, 'temp'), sh = slider(c, 'hum');
      P3.legs(c, 2);
      c.put('box', shell, m.x, 12, m.z - 1, 15.1, 20, 7.7);
      const cv = root.document.createElement('canvas');
      cv.width = 96; cv.height = 128;
      const g = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d'));
      g.fillStyle = shell === 'white' ? '#f2f2ee' : '#2f7fd0'; g.fillRect(0, 0, 96, 128);
      g.fillStyle = shell === 'white' ? '#9aa3ad' : '#0f3f77';
      for (let r = 0; r < 7; r++) for (let q = 0; q < 5; q++) g.fillRect(12 + q * 16, 12 + r * 15, 9, 9);
      const tex = c.bin.track(new T.CanvasTexture(cv));
      tex.encoding = T.sRGBEncoding;
      const face = new T.Mesh(c.bin.track(new T.PlaneGeometry(14, 18.6)), c.bin.track(new T.MeshStandardMaterial({ map: tex, roughness: 0.7, metalness: 0 })));
      face.position.set(m.x, 12, m.z + 2.87);
      c.group.add(face);
      const setT = thermo(c, m.x + 10, m.z - 1, 2);
      const drop = ghost(c, new T.SphereGeometry(1, 14, 10), 0x38bdf8, 0.5);
      return {
        h: 23, box: [m.x - 9, m.z - 6, m.x + 12, m.z + 4],
        update(st, part) {
          setT(unit(s, part, 'temp'));
          const r = 0.8 + unit(sh, part, 'hum') * 2.6;   // a bigger droplet is more humid air
          drop.scale.set(r, r, r); drop.position.set(m.x - 10.5, 12, m.z - 1);
        },
      };
    };
  }
  reg('dht11', dht('dhtBlue'));
  reg('dht22', dht('white'));

  reg('ds18b20', (c) => {
    const m = P3.mid(c), s = slider(c, 'temp');
    P3.legs(c, 4);
    c.put('cylY', 'ic', m.x, 6.6, m.z, 2.4, 5.2, 2.4);
    c.put('box', 'ic', m.x, 6.6, m.z + 1.6, 4.4, 5.2, 1.4);   // the flat face of the TO-92 package
    const setT = thermo(c, m.x + 6, m.z, 0.5);
    return { h: 10, update(st, part) { setT(unit(s, part, 'temp')); } };
  });

  /** Small I2C breakout with a metal-lidded sensor. */
  function breakout(/** @type {boolean} */ humidity) {
    /** @param {Ctx} c @returns {Lab.PartBuilt} */
    return (c) => {
      const T = c.T, m = P3.mid(c), s = slider(c, 'temp'), sh = slider(c, 'hum');
      P3.legs(c, 2.5);
      c.put('box', 'plastic', m.x, 1.25, m.z, c.pins.length * 2.54, 2.5, 2.5);
      c.put('box', 'pcbPurple', m.x, 3.1, m.z - 5, 13, 1.2, 12.5);
      c.put('box', 'steel', m.x, 4.2, m.z - 7, 2.5, 1, 2.5);
      const setT = thermo(c, m.x + 9, m.z - 5, 0.5);
      const drop = humidity ? ghost(c, new T.SphereGeometry(1, 14, 10), 0x38bdf8, 0.5) : null;
      return {
        h: 6, box: [m.x - 7, m.z - 12, m.x + 11, m.z + 2],
        update(st, part) {
          setT(unit(s, part, 'temp'));
          if (drop) { const r = 0.8 + unit(sh, part, 'hum') * 2.6; drop.scale.set(r, r, r); drop.position.set(m.x - 9.5, 5, m.z - 5); }
        },
      };
    };
  }
  reg('bme280', breakout(true));
  reg('bmp280', breakout(false));

  // MPU6050: the board itself tilts, with an X/Y/Z triad, to the attitude its accelerometer values describe.
  reg('mpu6050', (c) => {
    const T = c.T, m = P3.mid(c), cz = m.z - 9;
    P3.legs(c, 2.5);
    c.put('box', 'plastic', m.x, 1.25, m.z, c.pins.length * 2.54, 2.5, 2.5);
    const tilt = new T.Group();
    tilt.position.set(m.x, 9, cz);
    c.group.add(tilt);
    const pcb = new T.Mesh(c.bin.track(new T.BoxGeometry(21, 1.2, 16)), c.mats.get('pcbBlue'));
    const chip = new T.Mesh(c.bin.track(new T.BoxGeometry(4, 0.9, 4)), c.mats.get('ic'));
    chip.position.set(0, 1.05, 0);
    tilt.add(pcb, chip);
    /** @param {number} hex @param {number} x @param {number} y @param {number} z */
    const axis = (hex, x, y, z) => {
      const len = 9, mesh = new T.Mesh(c.bin.track(new T.BoxGeometry(x ? len : 0.5, y ? len : 0.5, z ? len : 0.5)), c.bin.track(new T.MeshBasicMaterial({ color: hex, toneMapped: false })));
      mesh.position.set(x * len / 2, 1.6 + y * len / 2, z * len / 2);
      tilt.add(mesh);
    };
    axis(0xef4444, 1, 0, 0);    // X
    axis(0x10b981, 0, 0, -1);   // Y
    axis(0x3b82f6, 0, 1, 0);    // Z, up when the board is level
    const lastA = [NaN, NaN, NaN];
    const stem = new T.Mesh(c.bin.track(new T.CylinderGeometry(0.5, 0.5, 6, 8)), c.mats.get('tin'));
    stem.position.set(m.x, 5.5, cz);
    c.group.add(stem);
    return {
      h: 20, box: [m.x - 12, cz - 9.5, m.x + 12, m.z + 2],
      update(st, part) {
        const ax = +part.props.ax || 0, ay = +part.props.ay || 0, az = part.props.az === undefined ? 1 : +part.props.az;
        if (ax === lastA[0] && ay === lastA[1] && az === lastA[2]) return;   // recompute only when the reading changes
        lastA[0] = ax; lastA[1] = ay; lastA[2] = az;
        const a = S() ? S().attitude(ax, ay, az) : { pitch: 0, roll: 0 };
        tilt.rotation.set((a.roll * Math.PI) / 180, 0, (a.pitch * Math.PI) / 180);
      },
      handle: {
        mesh: pcb, kind: 'stim',
        begin: (part) => (S() ? S().attitude(+part.props.ax || 0, +part.props.ay || 0, part.props.az === undefined ? 1 : +part.props.az) : { pitch: 0, roll: 0 }),
        // Dragging sideways pitches the board and dragging up or down rolls it; gravity then follows.
        move: (dx, dy, start) => {
          const pitch = Math.max(-80, Math.min(80, start.pitch + dx * 0.5)), roll = Math.max(-80, Math.min(80, start.roll + dy * 0.5));
          const g = S().gravity(pitch, roll);
          return { ax: Math.round(g.ax * 100) / 100, ay: Math.round(g.ay * 100) / 100, az: Math.round(g.az * 100) / 100 };
        },
      },
    };
  });

  // MQ-2: the mesh can, and the gas around it.
  reg('mq2', (c) => {
    const T = c.T, m = P3.mid(c), s = slider(c, 'ppm'), far = m.z - 22;
    P3.legs(c, 2.5);
    c.put('box', 'plastic', m.x, 1.25, m.z, c.pins.length * 2.54, 2.5, 2.5);
    c.put('box', 'pcbBlue', m.x, 3.1, m.z - 15, 20, 1.2, 32);
    c.put('box', 'potBase', m.x - 5, 6.2, m.z - 6, 6.8, 5, 6.8);
    c.put('cylY', 'brass', m.x - 5, 9, m.z - 6, 1.5, 0.6, 1.5);
    c.put('cylY', 'cds', m.x, 5, far, 9.8, 2.6, 9.8);
    c.put('cylY', 'aluminium', m.x, 12, far, 9.2, 11.6, 9.2);
    const haze = ghost(c, new T.SphereGeometry(1, 18, 12), 0xa3a3a3, 0.22);
    return {
      h: 19, box: [m.x - 11, far - 11, m.x + 11, m.z + 2],
      update(st, part) { const r = 11 + unit(s, part, 'ppm') * 16; haze.scale.set(r, r, r); haze.position.set(m.x, 14, far); },
      handle: dragSlider(haze, s, 'ppm', 180),
    };
  });

  // HX711 with its load cell: the bar, and a weight on it that grows with the load.
  reg('hx711', (c) => {
    const T = c.T, m = P3.mid(c), s = slider(c, 'grams');
    P3.legs(c, 2.5);
    c.put('box', 'plastic', m.x, 1.25, m.z, c.pins.length * 2.54, 2.5, 2.5);
    c.put('box', 'pcbGreen', m.x, 3.1, m.z - 11, 21, 1.2, 24);
    c.put('box', 'ic', m.x, 4.4, m.z - 11, 4, 1.4, 10);
    c.put('box', 'aluminium', m.x, 6.35, m.z - 34, 80, 12.7, 12.7);
    const weight = solid(c, new T.CylinderGeometry(1, 1, 1, 20), 'brass');
    return {
      h: 14, box: [m.x - 41, m.z - 41, m.x + 41, m.z + 2],
      update(st, part) { const u = unit(s, part, 'grams'), r = 3 + u * 6, h = 1 + u * 12; weight.scale.set(r, h, r); weight.position.set(m.x + 28, 12.7 + h / 2, m.z - 34); },
      handle: dragSlider(weight, s, 'grams', 200),
    };
  });

  // Tilt switch: the can leans to the angle the part holds.
  reg('tilt', (c) => {
    const T = c.T, m = P3.mid(c), s = slider(c, 'tilt');
    P3.legs(c, 3);
    const pivot = new T.Group();
    pivot.position.set(m.x, 3.5, m.z);
    c.group.add(pivot);
    const can = new T.Mesh(c.bin.track(new T.CylinderGeometry(2.6, 2.6, 9, 16)), c.mats.get('aluminium'));
    can.position.set(0, 4.5, 0);
    pivot.add(can);
    return { h: 13, update(st, part) { pivot.rotation.z = (-(+part.props.tilt || 0) * Math.PI) / 180; }, handle: dragSlider(can, s, 'tilt', 160) };
  });

  // Reed switch: the glass tube, and a magnet that is either beside it or held away.
  reg('reed', (c) => {
    const T = c.T, m = P3.mid(c), len = Math.max(6, Math.abs(c.pins[c.pins.length - 1].x - c.pins[0].x));
    P3.legs(c, 3);
    c.put('cylX', 'tin', m.x, 3, m.z, len, 0.28, 0.28);
    const tubeGeo = new T.CylinderGeometry(1.3, 1.3, len * 0.7, 14);
    tubeGeo.rotateZ(Math.PI / 2);
    const tube = ghost(c, tubeGeo, 0xcfe8ff, 0.45);
    tube.position.set(m.x, 3, m.z);
    const magnet = solid(c, new T.BoxGeometry(8, 3, 4), 'capRed');
    const near = (/** @type {any} */ part) => part.props.magnet === true || part.props.magnet === 'true';
    return {
      h: 6, box: [m.x - len / 2 - 2, m.z - 4, m.x + len / 2 + 2, m.z + 4],
      update(st, part) { magnet.position.set(m.x, near(part) ? 7 : 22, m.z); },
      // Dragging the magnet down brings it to the switch; dragging it up takes it away.
      handle: { mesh: magnet, kind: 'stim', begin: (part) => (near(part) ? 1 : 0), move: (dx, dy, u0) => ({ magnet: (u0 + dy / 70) > 0.5 }) },
    };
  });

  /** A small light sensor under a beam. */
  function lightSensor(/** @type {string} */ mat, /** @type {boolean} */ flat) {
    /** @param {Ctx} c @returns {Lab.PartBuilt} */
    return (c) => {
      const m = P3.mid(c), s = slider(c, 'lux'), top = flat ? 5.6 : 11;
      P3.legs(c, 4);
      if (flat) c.put('box', mat, m.x, 4.8, m.z, 4.4, 1.6, 4);
      else c.put('cylY', mat, m.x, 7.5, m.z, 2.5, 7, 2.5);
      const beam = lightBeam(c, m.x, top, m.z);
      return { h: top + 1, update(st, part) { beam.material.opacity = 0.04 + unit(s, part, 'lux') * 0.42; }, handle: dragSlider(beam, s, 'lux', 180) };
    };
  }
  reg('photodiode', lightSensor('ic', true));
  reg('phototransistor', lightSensor('white', false));

  reg('ntc', (c) => {
    const m = P3.mid(c), s = slider(c, 'temp');
    P3.legs(c, 4);
    c.put('cylY', 'ic', m.x, 5.4, m.z, 2, 2.8, 2);
    const setT = thermo(c, m.x + 5, m.z, 0.5);
    return { h: 8, update(st, part) { setT(unit(s, part, 'temp')); } };
  });

  Lab3D.sensors3d = { TYPES: ['hcsr04', 'pir', 'ldr', 'ldrmod', 'sound', 'soil', 'dht11', 'dht22', 'ds18b20', 'bme280', 'bmp280', 'mpu6050', 'mq2', 'hx711', 'tilt', 'reed', 'photodiode', 'phototransistor', 'ntc'] };
})(typeof window !== 'undefined' ? window : globalThis);
