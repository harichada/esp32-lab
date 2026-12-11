/* Lab3D jumper wires: every wire in the project becomes a cable arching between two DuPont
 * connectors. All cables share one mesh and all current markers share one instanced mesh.
 * The markers read the bridge's wireCurrentsMa lane each frame and allocate nothing. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Lab3D = root.Lab3D || (root.Lab3D = {});
  const CONN_H = 13;          // steel pin (2 mm) plus the plastic housing (11 mm), above the seat
  const TUBE_R = 0.62, RADIAL = 8;
  const SIGNAL = 0x00f0ff, POWER = 0xf59e0b;
  const MIN_MA = 0.02;        // below this a wire is treated as carrying no current

  const clamp = (/** @type {number} */ v, /** @type {number} */ lo, /** @type {number} */ hi) => Math.max(lo, Math.min(hi, v));

  const FILLET = 6;           // mm a bend is rounded over, each side of the corner
  const STEP = 4;             // mm between control points along the route
  const LIFT = 0.35;          // share of the arch the cable climbs straight up out of a housing

  /** @typedef {{ x: number, z: number }} Flat a point seen from above */
  /** @param {Flat} p @param {Flat} q */
  const gap = (p, q) => Math.hypot(q.x - p.x, q.z - p.z);
  /** @param {Flat[]} line */
  function lengthOf(line) { let n = 0; for (let i = 1; i < line.length; i++) n += gap(line[i - 1], line[i]); return n; }

  /** The route seen from above with every corner rounded. @param {Flat[]} path @returns {Flat[]} */
  function rounded(path) {
    const out = [path[0]];
    for (let i = 1; i < path.length - 1; i++) {
      const p0 = path[i - 1], p = path[i], p1 = path[i + 1], la = gap(p0, p), lb = gap(p, p1);
      const ux = (p.x - p0.x) / la, uz = (p.z - p0.z) / la, vx = (p1.x - p.x) / lb, vz = (p1.z - p.z) / lb;
      const d = Math.min(FILLET, 0.45 * la, 0.45 * lb);
      if (ux * vx + uz * vz > 0.995 || d < 0.3) { out.push(p); continue; }
      const sx = p.x - ux * d, sz = p.z - uz * d, ex = p.x + vx * d, ez = p.z + vz * d;
      for (let k = 0; k <= 6; k++) { const t = k / 6, u = 1 - t; out.push({ x: u * u * sx + 2 * u * t * p.x + t * t * ex, z: u * u * sz + 2 * u * t * p.z + t * t * ez }); }
    }
    out.push(path[path.length - 1]);
    return out;
  }
  /** `n + 1` points the same distance apart along a line, ends included. @param {Flat[]} line @param {number} n @returns {Flat[]} */
  function evenly(line, n) {
    const total = lengthOf(line), out = [line[0]];
    let seg = 1, done = 0;
    for (let i = 1; i < n; i++) {
      const want = total * i / n;
      while (seg < line.length - 1 && done + gap(line[seg - 1], line[seg]) < want) { done += gap(line[seg - 1], line[seg]); seg++; }
      const l = gap(line[seg - 1], line[seg]) || 1, t = clamp((want - done) / l, 0, 1);
      out.push({ x: line[seg - 1].x + (line[seg].x - line[seg - 1].x) * t, z: line[seg - 1].z + (line[seg].z - line[seg - 1].z) * t });
    }
    out.push(line[line.length - 1]);
    return out;
  }
  /** Pull every inner point towards its neighbours, so steps shorter than the rounding become a slope. @param {Flat[]} line @returns {Flat[]} */
  function relaxed(line) {
    return line.map((p, i) => (i === 0 || i === line.length - 1) ? p
      : { x: (line[i - 1].x + 2 * p.x + line[i + 1].x) / 4, z: (line[i - 1].z + 2 * p.z + line[i + 1].z) / 4 });
  }

  /**
   * Control points of one cable, as [x, y, z] triples, evenly spaced along the route. The cable leaves each
   * housing straight up and makes one arch from end to end. Bend points from the 2D wire steer the route seen
   * from above, with rounded corners; they are never extra peaks, so a wire with many bends does not wave.
   * @param {{ x: number, y: number, z: number }} a seat of end A
   * @param {{ x: number, y: number, z: number }} b seat of end B
   * @param {{ x: number, z: number }[]} [bends]
   * @returns {number[][]}
   */
  function controlPoints(a, b, bends) {
    const ay = a.y + CONN_H, by = b.y + CONN_H;
    /** @type {Flat[]} */ const path = [];
    for (const q of [{ x: a.x, z: a.z }].concat(bends || [], [{ x: b.x, z: b.z }])) {
      // Wire data comes from saved projects: a bend that is not two numbers is left out.
      if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.z)) continue;
      if (!path.length || gap(path[path.length - 1], q) > 0.05) path.push({ x: q.x, z: q.z });
    }
    const len = lengthOf(path);
    const arch = clamp(len * 0.22, 5, 24), lift = arch * LIFT;
    // Both ends in one place: a small loop, so the cable is still there to see and to click.
    if (path.length < 2 || len < 1) return [[a.x, ay, a.z], [a.x + 1, Math.max(ay, by) + arch, a.z], [b.x, by, b.z]];
    const n = clamp(Math.ceil(len / STEP), 4, 512);   // the spacing stays under the rounding, however long the wire
    let line = evenly(rounded(path), n);
    for (let pass = 0; pass < 2; pass++) line = relaxed(line);
    line = evenly(line, n);
    /** @type {number[][]} */
    const out = [[a.x, ay, a.z], [a.x, ay + lift, a.z]];
    for (let i = 1; i < n; i++) {
      const s = i / n, flat = 1 - Math.pow(2 * s - 1, 4);   // climbs early, stays level over the middle
      out.push([line[i].x, ay + (by - ay) * s + lift + (arch - lift) * flat, line[i].z]);
    }
    out.push([b.x, by + lift, b.z], [b.x, by, b.z]);
    return out;
  }
  /** One sRGB channel, 0 to 1, as the linear value the renderer lights with. @param {number} v */
  const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  /**
   * A palette colour as linear [r, g, b]. The renderer encodes to sRGB on output, so a palette value used
   * as it is would be encoded twice and come out pale.
   * @param {number} hex 0xRRGGBB as picked in the 2D editor @returns {number[]}
   */
  function cableColor(hex) { return [toLinear(((hex >> 16) & 255) / 255), toLinear(((hex >> 8) & 255) / 255), toLinear((hex & 255) / 255)]; }
  /** Current markers on a cable of this length. @param {number} lenMm */
  function pulseCount(lenMm) { return clamp(Math.round(lenMm / 9), 2, 8); }
  /** Marker speed in mm/s: faster with more current, on a log scale so microamps still move. @param {number} mA */
  function pulseSpeed(mA) { return clamp(12 + 14 * Math.log10(1 + Math.abs(mA) * 10), 12, 60); }

  /**
   * @typedef {{ id: string, a: { x: number, y: number, z: number }, b: { x: number, y: number, z: number },
   *   bends: { x: number, z: number }[], color: number, power: boolean }} WireSpec
   */

  /**
   * @param {WireSpec[]} list
   * @param {{ engine: any, materials: any }} ctx
   */
  function buildWires(list, ctx) {
    const T = ctx.engine.THREE, mats = ctx.materials;
    const bin = Lab3D.createDisposer();
    const group = new T.Group();
    group.name = 'wires';
    /** @type {{ id: string, table: Float32Array, n: number, len: number, first: number, count: number, tri0: number, tri1: number, phase: number, slot: number }[]} */
    const wires = [];
    /** @type {number[]} */ const pos = [];
    /** @type {number[]} */ const nor = [];
    /** @type {number[]} */ const col = [];
    /** @type {number[]} */ const idx = [];
    const c = new T.Color();
    let pulseTotal = 0;

    for (const w of list) {
      const cps = controlPoints(w.a, w.b, w.bends).map((p) => new T.Vector3(p[0], p[1], p[2]));
      const curve = new T.CatmullRomCurve3(cps, false, 'centripetal');
      const len = curve.getLength();
      const n = clamp(Math.ceil(len / 1.5), 16, 256);   // short enough steps that a bend reads as a curve, not as facets
      const pts = curve.getSpacedPoints(n), frames = curve.computeFrenetFrames(n, false);
      const table = new Float32Array((n + 1) * 3);
      const base = pos.length / 3, tri0 = idx.length / 3;
      const rgb = cableColor(w.color);
      for (let i = 0; i <= n; i++) {
        const p = pts[i], N = frames.normals[i], B = frames.binormals[i];
        table[i * 3] = p.x; table[i * 3 + 1] = p.y; table[i * 3 + 2] = p.z;
        for (let j = 0; j <= RADIAL; j++) {
          const t = (j / RADIAL) * Math.PI * 2, cs = Math.cos(t), sn = Math.sin(t);
          const nx = cs * N.x + sn * B.x, ny = cs * N.y + sn * B.y, nz = cs * N.z + sn * B.z;
          pos.push(p.x + nx * TUBE_R, p.y + ny * TUBE_R, p.z + nz * TUBE_R);
          nor.push(nx, ny, nz);
          col.push(rgb[0], rgb[1], rgb[2]);
        }
      }
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < RADIAL; j++) {
          const p0 = base + i * (RADIAL + 1) + j, p1 = p0 + RADIAL + 1;
          idx.push(p0, p1, p0 + 1, p1, p1 + 1, p0 + 1);
        }
      }
      const count = pulseCount(len);
      wires.push({ id: w.id, table: table, n: n, len: len, first: pulseTotal, count: count, tri0: tri0, tri1: idx.length / 3, phase: 0, slot: -1 });
      pulseTotal += count;
    }

    /** @type {any} */ let cable = null;
    /** @type {any} */ let pulses = null;
    if (list.length) {
      const geo = bin.track(new T.BufferGeometry());
      geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
      geo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      geo.setIndex(pos.length / 3 > 65535 ? new T.Uint32BufferAttribute(idx, 1) : new T.Uint16BufferAttribute(idx, 1));
      cable = new T.Mesh(geo, bin.track(new T.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.55 })));
      cable.userData.wires = true;
      group.add(cable);

      // DuPont ends: a steel pin in the hole and a black housing above it.
      const dummy = new T.Object3D();
      const ends = list.length * 2;
      const pin = new T.InstancedMesh(bin.track(new T.BoxGeometry(0.64, 5, 0.64)), mats.get('steel'), ends);
      const housing = new T.InstancedMesh(bin.track(new T.BoxGeometry(2.4, 11, 2.4)), mats.get('plastic'), ends);
      list.forEach((w, i) => {
        [w.a, w.b].forEach((e, k) => {
          dummy.position.set(e.x, e.y - 0.5, e.z); dummy.updateMatrix(); pin.setMatrixAt(i * 2 + k, dummy.matrix);
          dummy.position.set(e.x, e.y + 2 + 5.5, e.z); dummy.updateMatrix(); housing.setMatrixAt(i * 2 + k, dummy.matrix);
        });
      });
      pin.instanceMatrix.needsUpdate = true; housing.instanceMatrix.needsUpdate = true;
      group.add(pin, housing);
      bin.track(pin); bin.track(housing);

      // Current markers. Unlit and outside tone mapping; with the colours made linear like the cables',
      // the two signal colours reach the screen as written.
      pulses = new T.InstancedMesh(bin.track(new T.SphereGeometry(0.95, 10, 8)), bin.track(new T.MeshBasicMaterial({ toneMapped: false })), pulseTotal);
      pulses.frustumCulled = false;
      const m = pulses.instanceMatrix.array;
      m.fill(0);
      list.forEach((w, i) => {
        const rgb = cableColor(w.power ? POWER : SIGNAL);
        c.setRGB(rgb[0], rgb[1], rgb[2]);
        for (let k = 0; k < wires[i].count; k++) pulses.setColorAt(wires[i].first + k, c);
      });
      pulses.instanceColor.needsUpdate = true;
      pulses.instanceMatrix.needsUpdate = true;
      pulses.visible = false;
      group.add(pulses);
      bin.track(pulses);
    }
    let shown = false, lit = 0;

    return {
      group: group, cable: cable, count: list.length, pulseTotal: pulseTotal,
      /** Bind each wire to its telemetry slot. @param {Map<string, number>} wireIndexMap */
      bind(wireIndexMap) {
        for (const w of wires) { const s = wireIndexMap.get(w.id); w.slot = s === undefined ? -1 : s; }
      },
      /**
       * Move the current markers. No allocation: positions are interpolated from each cable's
       * sample table straight into the instance matrix buffer.
       * @param {number} dt seconds
       * @param {Float32Array} currentsMa the bridge's wireCurrentsMa lane
       * @param {boolean} active a run is live and the flow toggle is on
       * @param {boolean} still reduced motion: show where current flows without moving the markers
       */
      update(dt, currentsMa, active, still) {
        if (!pulses) return;
        if (!active) {
          if (shown) { pulses.visible = false; shown = false; lit = 0; }
          return;
        }
        const m = pulses.instanceMatrix.array;
        let any = 0;
        for (let i = 0; i < wires.length; i++) {
          const w = wires[i];
          const mA = w.slot >= 0 ? currentsMa[w.slot] : 0, mag = mA < 0 ? -mA : mA;
          const on = mag >= MIN_MA;
          if (on && !still) {
            w.phase += (mA > 0 ? 1 : -1) * dt * pulseSpeed(mag) / w.len;
            w.phase -= Math.floor(w.phase);
          }
          for (let k = 0; k < w.count; k++) {
            const o = (w.first + k) * 16;
            if (!on) { m[o] = 0; m[o + 5] = 0; m[o + 10] = 0; m[o + 15] = 1; continue; }
            let t = w.phase + k / w.count; t -= Math.floor(t);
            const f = t * w.n, i0 = Math.min(w.n - 1, Math.floor(f)), u = f - i0, a = i0 * 3;
            const tb = w.table;
            m[o] = 1; m[o + 5] = 1; m[o + 10] = 1; m[o + 15] = 1;
            m[o + 12] = tb[a] + (tb[a + 3] - tb[a]) * u;
            m[o + 13] = tb[a + 1] + (tb[a + 4] - tb[a + 1]) * u;
            m[o + 14] = tb[a + 2] + (tb[a + 5] - tb[a + 2]) * u;
            any++;
          }
        }
        lit = any;
        pulses.instanceMatrix.needsUpdate = true;
        if (!shown) { pulses.visible = true; shown = true; }
      },
      /** Markers drawn on the last update. */
      litCount: () => lit,
      /** Which wire a triangle of the cable mesh belongs to. @param {number} faceIndex */
      wireAtFace(faceIndex) {
        for (const w of wires) if (faceIndex >= w.tri0 && faceIndex < w.tri1) return w.id;
        return null;
      },
      /** Middle of a cable, for a probe badge. @param {string} id @param {any} out THREE.Vector3 */
      midpoint(id, out) {
        const w = wires.find((q) => q.id === id);
        if (!w) return null;
        const a = Math.floor(w.n / 2) * 3;
        return out.set(w.table[a], w.table[a + 1], w.table[a + 2]);
      },
      dispose() { if (group.parent) group.parent.remove(group); bin.disposeAll(); },
    };
  }

  Lab3D.buildWires = buildWires;
  Lab3D.wireMath = { controlPoints: controlPoints, cableColor: cableColor, pulseCount: pulseCount, pulseSpeed: pulseSpeed, CONN_H: CONN_H, SIGNAL: SIGNAL, POWER: POWER, MIN_MA: MIN_MA };
  if (typeof module !== 'undefined' && module && module.exports) module.exports = Lab3D.wireMath;
})(typeof window !== 'undefined' ? window : globalThis);
