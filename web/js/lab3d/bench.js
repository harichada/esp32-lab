/* Lab3D bench: the whole workbench circuit in 3D, built from the same project the 2D editor
 * and the solver use. Positions come from Parts.pinWorld, so a leg, a header pin, and a jumper
 * end sit on the same hole in every view. Nothing here decides an electrical value. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Lab3D = root.Lab3D || (root.Lab3D = {});
  const U = 0.254, BB_TOP = 8.5, HEADER_H = 2.5;
  const POWER_PIN = /^(3V3|VIN|5V|VCC|VBUS|VSYS|V\+|\+)$/i;
  const POWER_TYPE = { vcc33: 1, vcc5: 1 };

  /** @param {string | undefined} name @returns {number} */
  function wireHex(name) {
    const table = root.WIRE_COLORS || {};
    const raw = String(table[String(name)] || name || '#3ddc84');
    const m = /^#([0-9a-f]{6})$/i.exec(raw);
    return m ? parseInt(m[1], 16) : 0x3ddc84;
  }

  /** Instanced boxes and cylinders, grouped by shape and material, so many small pieces cost one draw call each. */
  function createBatcher(/** @type {any} */ T, /** @type {any} */ mats, /** @type {any} */ bin, /** @type {any} */ group) {
    const cylX = new T.CylinderGeometry(1, 1, 1, 14);
    cylX.rotateZ(Math.PI / 2);
    const cylZ = new T.CylinderGeometry(1, 1, 1, 18);
    cylZ.rotateX(Math.PI / 2);
    /** @type {Record<string, any>} */
    const geos = { box: bin.track(new T.BoxGeometry(1, 1, 1)), cylY: bin.track(new T.CylinderGeometry(1, 1, 1, 18)), cylX: bin.track(cylX), cylZ: bin.track(cylZ) };
    /** @type {Map<string, { geo: string, mat: string, m: any[], c: (number | null)[] }>} */
    const lists = new Map();
    return {
      /** @param {string} geo @param {string} mat @param {any} matrix @param {number} [color] */
      add(geo, mat, matrix, color) {
        const key = geo + '|' + mat;
        let l = lists.get(key);
        if (!l) { l = { geo: geo, mat: mat, m: [], c: [] }; lists.set(key, l); }
        l.m.push(matrix); l.c.push(color === undefined ? null : color);
      },
      flush() {
        const col = new T.Color();
        let meshes = 0;
        for (const l of lists.values()) {
          const mesh = new T.InstancedMesh(geos[l.geo], mats.get(l.mat), l.m.length);
          l.m.forEach((mx, i) => { mesh.setMatrixAt(i, mx); if (l.c[i] !== null) mesh.setColorAt(i, col.setHex(/** @type {number} */ (l.c[i]))); });
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
          bin.track(mesh);
          group.add(mesh);
          meshes++;
        }
        lists.clear();
        return meshes;
      },
    };
  }

  /** The breadboard's top face: holes, the centre channel, and the supply-rail lines, from the part's own hole list. */
  function breadboardTexture(/** @type {any} */ engine, /** @type {{ x: number, y: number, name: string }[]} */ holes, /** @type {number} */ w, /** @type {number} */ h) {
    const T = engine.THREE, long = engine.softGL ? 1024 : 2048, k = long / Math.max(w, h);
    const cv = root.document.createElement('canvas');
    cv.width = Math.round(w * k); cv.height = Math.round(h * k);
    const g = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d'));
    g.fillStyle = '#e9e6dc'; g.fillRect(0, 0, cv.width, cv.height);
    /** @type {Map<number, string>} */
    const rails = new Map();
    for (const hole of holes) {
      const m = /^[tb]([pn])\d+$/.exec(hole.name);   // tp/bp are the + rails, tn/bn the - rails (parts.js BB_RAILS)
      if (m) rails.set(hole.y, m[1]);
    }
    g.lineWidth = Math.max(1, 1.1 * k);
    for (const [y, sign] of rails) {
      g.strokeStyle = sign === 'p' ? '#d33' : '#25f';
      const yy = (y + (sign === 'p' ? -5.5 : 5.5)) * k;
      g.beginPath(); g.moveTo(6 * k, yy); g.lineTo((w - 6) * k, yy); g.stroke();
    }
    g.fillStyle = '#20242a';
    const s = Math.max(2, 4.4 * k);
    for (const hole of holes) g.fillRect(hole.x * k - s / 2, hole.y * k - s / 2, s, s);
    const tex = new T.CanvasTexture(cv);
    tex.encoding = T.sRGBEncoding;
    tex.anisotropy = engine.softGL ? 1 : engine.renderer.capabilities.getMaxAnisotropy();
    return tex;
  }

  /**
   * @param {any} proj the lab project (parts and wires)
   * @param {{ engine: any, materials: any, sim: any }} ctx
   */
  function buildBench(proj, ctx) {
    const bin = Lab3D.createDisposer();
    /** @type {{ dispose: () => void }[]} */
    const owned = [];
    try { return build(proj, ctx, bin, owned); }
    catch (e) { for (const o of owned) { try { o.dispose(); } catch (e2) { /* partly built */ } } bin.disposeAll(); throw e; }
  }

  /** @param {any} proj @param {{ engine: any, materials: any, sim: any }} ctx @param {any} bin @param {{ dispose: () => void }[]} owned */
  function build(proj, ctx, bin, owned) {
    const engine = ctx.engine, T = engine.THREE, mats = ctx.materials, P = root.Parts, sim = ctx.sim;
    const group = new T.Group();
    group.name = 'bench';
    const batch = createBatcher(T, mats, bin, group);
    const parts = (proj && proj.parts) || [], wireList = (proj && proj.wires) || [];

    /** @type {{ x0: number, x1: number, z0: number, z1: number }[]} */
    const boardRects = [];
    for (const p of parts) {
      if (p.type !== 'breadboard' || !P.T.breadboard) continue;
      const sz = P.T.breadboard.size(p), a = P.pinWorld(p, { x: 0, y: 0 }), b = P.pinWorld(p, { x: sz.w, y: sz.h });
      boardRects.push({ x0: Math.min(a.x, b.x) * U, x1: Math.max(a.x, b.x) * U, z0: Math.min(a.y, b.y) * U, z1: Math.max(a.y, b.y) * U });
    }
    /** Height of the surface a pin at this point sits on. @param {number} x @param {number} z */
    const seatAt = (x, z) => (boardRects.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) ? BB_TOP : 0);

    /** @param {any} p @param {number} y @returns {any} THREE.Matrix4 */
    function frameOf(p, y) {
      const o = P.pinWorld(p, { x: 0, y: 0 }), x = P.pinWorld(p, { x: 10, y: 0 }), z = P.pinWorld(p, { x: 0, y: 10 });
      const ux = (x.x - o.x) / 10, uxz = (x.y - o.y) / 10, uzx = (z.x - o.x) / 10, uz = (z.y - o.y) / 10;
      return new T.Matrix4().set(ux, 0, uzx, o.x * U, 0, 1, 0, y, uxz, 0, uz, o.y * U, 0, 0, 0, 1);
    }

    /** @type {{ part: any, kind: string, group: any, pick: any, built: any, board: any, pins: { name: string, x: number, y: number, z: number }[] }[]} */
    const records = [];
    /** @type {any[]} */
    const pickables = [];
    /** Top of a board pin, keyed by its 2D position, so a jumper that ends on a header stands on it. @type {Map<string, number>} */
    const pinTop = new Map();
    const hidden = bin.track(new T.MeshBasicMaterial({ visible: false }));
    const unit = bin.track(new T.BoxGeometry(1, 1, 1));
    const tmpPos = new T.Vector3(), tmpScale = new T.Vector3(), ident = new T.Quaternion();
    let modelled = 0, blocks = 0, mirroredParts = 0;

    for (const p of parts) {
      const def = P.T[p.type];
      if (!def || p.type === 'label') continue;   // a text label is a note on the drawing, not a part on the bench
      /** @type {{ name: string, x: number, y: number }[]} */
      let defPins = [];
      try { defPins = def.pins(p) || []; } catch (e) { defPins = []; }

      if (p.type === 'breadboard') {
        const sz = def.size(p), w = sz.w * U, d = sz.h * U;
        const g = new T.Group();
        g.matrixAutoUpdate = false; g.matrix.copy(frameOf(p, 0));
        const body = new T.Mesh(bin.track(new T.BoxGeometry(w, BB_TOP, d)), mats.get('bbBody'));
        body.position.set(w / 2, BB_TOP / 2, d / 2);
        const geo = bin.track(new T.PlaneGeometry(w, d));
        geo.rotateX(-Math.PI / 2);
        const top = new T.Mesh(geo, mats.sheet('bb:' + p.id, breadboardTexture(engine, defPins, sz.w, sz.h), { roughness: 0.85 }));
        top.position.set(w / 2, BB_TOP + 0.02, d / 2);
        g.add(body, top);
        group.add(g);
        body.userData.partId = p.id;
        pickables.push(body);
        records.push({ part: p, kind: 'breadboard', group: g, pick: body, built: null, board: null, pins: [] });
        continue;
      }

      const first = defPins.length ? P.pinWorld(p, defPins[0]) : P.pinWorld(p, { x: 0, y: 0 });
      const seat = seatAt(first.x * U, first.y * U);
      const worldPins = defPins.map((pin) => { const wp = P.pinWorld(p, pin); return { name: String(pin.name), x: wp.x * U, y: seat, z: wp.y * U }; });

      const schema = Lab3D.schema.list().find((/** @type {Lab.Board3DSchema} */ s) => s.partType === p.type);
      if (schema && schema.headers.length === 2) {
        const top = schema.headers[0], bot = schema.headers[1];
        const find = (/** @type {string} */ n) => defPins.find((q) => q.name === n);
        const p0 = find(top.pins[0]), pn = find(top.pins[top.pins.length - 1]), pb = find(bot.pins[0]);
        if (p0 && pn && pb) {
          const w0 = P.pinWorld(p, p0), wn = P.pinWorld(p, pn), wb = P.pinWorld(p, pb);
          const lx = Math.hypot(wn.x - w0.x, wn.y - w0.y) || 1, lz = Math.hypot(wb.x - w0.x, wb.y - w0.y) || 1;
          const ux = (wn.x - w0.x) / lx, uxz = (wn.y - w0.y) / lx, uzx = (wb.x - w0.x) / lz, uz = (wb.y - w0.y) / lz;
          const spacing = lz * U, y = seat + HEADER_H;
          const board = Lab3D.buildBoard(Lab3D.schema.seated(schema, spacing), { engine: engine, materials: mats });
          owned.push(board);
          const ox = w0.x * U - ux * top.x0 + uzx * (spacing / 2), oz = w0.y * U - uxz * top.x0 + uz * (spacing / 2);
          board.group.matrixAutoUpdate = false;
          board.group.matrix.set(ux, 0, uzx, ox, 0, 1, 0, y, uxz, 0, uz, oz, 0, 0, 0, 1);
          group.add(board.group);
          const pick = new T.Mesh(unit, hidden);
          pick.scale.set(schema.pcb.w, schema.pcb.t + 4, schema.pcb.d);
          pick.position.set(0, schema.pcb.t / 2 + 1, 0);
          pick.userData.partId = p.id;
          board.group.add(pick);
          pickables.push(pick);
          for (const wp of worldPins) wp.y = y + schema.pcb.t + 0.5;
          for (const pin of defPins) { const wp = P.pinWorld(p, pin); pinTop.set(wp.x + ',' + wp.y, y + schema.pcb.t + 0.5); }
          records.push({ part: p, kind: 'board', group: board.group, pick: pick, built: null, board: board, pins: worldPins });
          modelled++;
          continue;
        }
      }

      const frame = frameOf(p, seat);
      // A part flipped in 2D has a mirrored frame. Instanced pieces carry that frame in their own matrix, where the
      // renderer cannot see it to flip face winding, so each box or cylinder (all symmetric) is un-mirrored on its own x axis.
      const mirrored = frame.determinant() < 0;
      if (mirrored) mirroredParts++;
      const g = new T.Group();
      g.matrixAutoUpdate = false; g.matrix.copy(frame);
      group.add(g);
      const local = defPins.map((pin) => ({ name: String(pin.name), x: pin.x * U, z: pin.y * U }));
      /** @param {'box' | 'cylY' | 'cylX' | 'cylZ'} geo @param {string} mat */
      const put = (geo, mat, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, /** @type {number} */ sx, /** @type {number} */ sy, /** @type {number} */ sz, /** @type {number | undefined} */ color) => {
        const m = new T.Matrix4().compose(tmpPos.set(x, y, z), ident, tmpScale.set(mirrored ? -sx : sx, sy, sz));
        batch.add(geo, mat, m.premultiply(frame), color);
      };
      const built = Lab3D.parts3d.build({
        T: T, mats: mats, bin: bin, group: g, softGL: engine.softGL, engine: engine, put: put,
        leg: (/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ top) => put('box', 'tin', x, (top - 3) / 2, z, 0.5, top + 3, 0.5, undefined),
        pins: local, part: p, def: def,
      });
      if (Lab3D.parts3d.has(p.type)) modelled++; else blocks++;
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      if (built.box) { x0 = built.box[0]; z0 = built.box[1]; x1 = built.box[2]; z1 = built.box[3]; }
      else {
        for (const q of local) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z); }
        if (!local.length) { x0 = z0 = 0; x1 = z1 = 2.54; }
        x0 -= 3; x1 += 3; z0 -= 3; z1 += 3;
      }
      const pick = new T.Mesh(unit, hidden);
      pick.scale.set(x1 - x0, built.h, z1 - z0);
      pick.position.set((x0 + x1) / 2, built.h / 2, (z0 + z1) / 2);
      pick.userData.partId = p.id;
      g.add(pick);
      pickables.push(pick);
      if (built.handle && built.handle.mesh) { built.handle.mesh.userData.handleOf = p.id; pickables.push(built.handle.mesh); }
      records.push({ part: p, kind: 'part', group: g, pick: pick, built: built, board: null, pins: worldPins });
    }
    batch.flush();

    // ---- jumper wires, classified by the solver's own nets ----
    /** @type {Set<number>} */
    const powerNets = new Set();
    const topoReady = !!(sim && !sim.topoDirty && sim.pinNet);
    if (topoReady) {
      for (const p of parts) {
        const def = P.T[p.type];
        if (!def || p.type === 'breadboard') continue;
        let list = [];
        try { list = def.pins(p) || []; } catch (e) { list = []; }
        for (const pin of list) {
          if (!POWER_TYPE[/** @type {keyof typeof POWER_TYPE} */ (p.type)] && !POWER_PIN.test(String(pin.name))) continue;
          const n = sim.pinNet.get(p.id + ':' + pin.name);
          if (n !== undefined && n > 0) powerNets.add(n);
        }
      }
    }
    const specs = wireList.map((/** @type {any} */ w) => {
      const end = (/** @type {{ x: number, y: number }} */ e) => {
        const x = e.x * U, z = e.y * U, top = pinTop.get(e.x + ',' + e.y);
        return { x: x, y: top === undefined ? seatAt(x, z) : top, z: z };
      };
      let power = false;
      if (topoReady) { try { power = powerNets.has(sim.netAt(w.a.x, w.a.y)); } catch (e) { power = false; } }
      return { id: String(w.id), a: end(w.a), b: end(w.b), bends: (w.pts || []).map((/** @type {{ x: number, y: number }} */ q) => ({ x: q.x * U, z: q.y * U })), color: wireHex(w.color), power: power };
    });
    const wires = Lab3D.buildWires(specs, { engine: engine, materials: mats });
    owned.push(wires);
    group.add(wires.group);
    if (wires.cable) pickables.push(wires.cable);

    // ---- centre the circuit on the origin and frame the selection ----
    const bounds = new T.Box3().setFromObject(group);
    if (bounds.isEmpty()) bounds.set(new T.Vector3(-20, 0, -20), new T.Vector3(20, 10, 20));
    const centre = bounds.getCenter(new T.Vector3());
    group.position.set(-centre.x, 0, -centre.z);
    group.updateMatrixWorld(true);
    bounds.translate(new T.Vector3(-centre.x, 0, -centre.z));
    const frameBox = new T.BoxGeometry(1, 1, 1);
    const outline = new T.LineSegments(bin.track(new T.EdgesGeometry(frameBox)), bin.track(new T.LineBasicMaterial({ color: 0x00f0ff, depthTest: false })));
    frameBox.dispose();
    outline.visible = false; outline.renderOrder = 5; outline.matrixAutoUpdate = false;
    group.add(outline);

    let boundRev = -1;
    /** @type {{ board: any, id: string, slot: number, own: number, whenRunning: boolean, type: string }[]} */
    const boardLeds = [];
    for (const r of records) {
      if (!r.board) continue;
      for (const c of r.board.schema.components) if (c.kind === 'led') boardLeds.push({ board: r.board, id: c.id, slot: -1, own: -1, whenRunning: !!c.litWhenRunning, type: String(r.part.type) });
    }

    return {
      group: group, bounds: bounds, pickables: pickables, wires: wires, powerClassified: topoReady,
      stats: { parts: records.length, modelled: modelled, blocks: blocks, mirrored: mirroredParts, wires: wireList.length, powerWires: specs.filter((/** @type {{ power: boolean }} */ s) => s.power).length },
      /** @param {any} mesh a hit object */
      partIdOf(mesh) { return mesh && mesh.userData ? (mesh.userData.partId || mesh.userData.handleOf || null) : null; },
      /** The stimulus handle a hit object belongs to, or null. @param {any} mesh */
      handleOf(mesh) {
        const id = mesh && mesh.userData ? mesh.userData.handleOf : null;
        const r = id ? records.find((q) => q.part.id === id) : null;
        return r && r.built && r.built.handle ? { part: r.part, handle: r.built.handle } : null;
      },
      /** @param {string} id */
      record(id) { return records.find((r) => r.part.id === id) || null; },
      /** The pin of a part nearest to a world point. @param {string} id @param {any} point THREE.Vector3 in world space */
      nearestPin(id, point) {
        const r = records.find((q) => q.part.id === id);
        if (!r || !r.pins.length) return null;
        const lx = point.x - group.position.x, lz = point.z - group.position.z;
        let best = r.pins[0], bd = Infinity;
        for (const pin of r.pins) { const d = (pin.x - lx) * (pin.x - lx) + (pin.z - lz) * (pin.z - lz); if (d < bd) { bd = d; best = pin; } }
        return best.name;
      },
      /** World position of a pin or the middle of a wire. @param {{ kind: string, part?: string, pin?: string, wire?: string }} target @param {any} out */
      worldOf(target, out) {
        if (target.kind === 'wire' && target.wire) { const m = wires.midpoint(target.wire, out); return m ? out.add(group.position) : null; }
        const r = records.find((q) => q.part.id === target.part);
        const pin = r ? r.pins.find((q) => q.name === target.pin) : null;
        return pin ? out.set(pin.x + group.position.x, pin.y + 1, pin.z + group.position.z) : null;
      },
      /** @param {string | null} partId */
      highlight(partId) {
        const r = partId ? records.find((q) => q.part.id === partId) : null;
        outline.visible = !!r;
        if (!r) return;
        r.pick.updateWorldMatrix(true, false);
        outline.matrix.copy(group.matrixWorld).invert().multiply(r.pick.matrixWorld);
      },
      /**
       * Per-frame: copy simulator state onto the models and move the current markers.
       * @param {number} dt
       * @param {{ tel: Lab.Telemetry | null, sim: any, i2c: any, running: boolean, flowOn: boolean, still: boolean, runType: string }} env
       */
      update(dt, env) {
        const tel = env.tel;
        if (tel && tel.rev !== boundRev) {
          boundRev = tel.rev;
          wires.bind(tel.wireIndexMap);
          for (const l of boardLeds) {
            const c = l.board.schema.components.find((/** @type {Lab.BoardComponent} */ q) => q.id === l.id);
            const rec = records.find((r) => r.board === l.board);
            const slot = c && c.litBy && rec ? tel.pinIndexMap.get(rec.part.id + ':' + c.litBy) : undefined;
            l.slot = slot === undefined ? -1 : slot;
            const own = c && c.litByState && rec ? tel.boardLedIndexMap.get(rec.part.id) : undefined;
            l.own = own === undefined ? -1 : own;
          }
        }
        if (env.sim) {
          for (let i = 0; i < records.length; i++) {
            const r = records[i];
            if (r.built && r.built.update) r.built.update(env.sim.partState(r.part), r.part, env);
          }
        }
        for (let i = 0; i < boardLeds.length; i++) {
          const l = boardLeds[i];
          let level = 0;
          if (l.whenRunning) level = env.running && env.runType === l.type ? 1 : 0;
          else if (tel && l.own >= 0) level = tel.boardLeds[l.own];
          else if (tel && l.slot >= 0) { const duty = tel.pwmDuties[l.slot]; level = duty >= 0 ? duty : Math.max(0, Math.min(1, tel.voltages[l.slot] / 3.3)); }
          l.board.setLed(l.id, level);
        }
        if (tel) wires.update(dt, tel.wireCurrentsMa, env.running && env.flowOn, env.still);
      },
      dispose() {
        if (group.parent) group.parent.remove(group);
        for (const o of owned) { try { o.dispose(); } catch (e) { /* already freed */ } }
        bin.disposeAll();
      },
    };
  }

  Lab3D.buildBench = buildBench;
  Lab3D.benchConst = { U: U, BB_TOP: BB_TOP, HEADER_H: HEADER_H, POWER_PIN: POWER_PIN };
  if (typeof module !== 'undefined' && module && module.exports) module.exports = Lab3D.benchConst;
})(typeof window !== 'undefined' ? window : globalThis);
