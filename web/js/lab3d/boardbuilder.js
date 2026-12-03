/* Lab3D board builder: turns a Board3DSchema into meshes. Repeated parts (header pins,
 * solder joints, pads, passives) are InstancedMesh so a board stays a few dozen draw calls. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Lab3D = root.Lab3D || (root.Lab3D = {});
  const XRAY_OPACITY = 0.22;

  /** @param {any} T @param {number} w @param {number} d @param {number} r @param {{ x: number, z: number, r: number }[]} holes */
  function outline(T, w, d, r, holes) {
    const hw = w / 2, hd = d / 2, c = Math.min(r, hw, hd);
    const s = new T.Shape();
    s.moveTo(-hw + c, -hd);
    s.lineTo(hw - c, -hd); s.quadraticCurveTo(hw, -hd, hw, -hd + c);
    s.lineTo(hw, hd - c); s.quadraticCurveTo(hw, hd, hw - c, hd);
    s.lineTo(-hw + c, hd); s.quadraticCurveTo(-hw, hd, -hw, hd - c);
    s.lineTo(-hw, -hd + c); s.quadraticCurveTo(-hw, -hd, -hw + c, -hd);
    for (const h of holes) {
      const p = new T.Path();
      p.absarc(h.x, -h.z, h.r, 0, Math.PI * 2, true);   // shape y is world -z
      s.holes.push(p);
    }
    return s;
  }

  /**
   * What to draw. The default is the whole board. The assembly exercise asks for pieces:
   * the bare board (pcb, no headers, no parts, dull pads and footprints), or one part, or the headers alone.
   * @typedef {{ pcb?: boolean, headers?: boolean, rows?: string[], only?: string[], bare?: boolean, pads?: { x: number, z: number }[] }} BuildOpts
   */

  /**
   * @param {Lab.Board3DSchema} s
   * @param {{ engine: any, materials: any }} ctx
   * @param {BuildOpts} [opts]
   */
  function buildBoard(s, ctx, opts) {
    const bin = Lab3D.createDisposer();
    try { return build(s, ctx, bin, opts || {}); }
    catch (e) { bin.disposeAll(); throw e; }
  }

  /**
   * @param {Lab.Board3DSchema} s
   * @param {{ engine: any, materials: any }} ctx
   * @param {ReturnType<typeof import('./engine.js').createDisposer>} bin
   * @param {BuildOpts} opts
   */
  function build(s, ctx, bin, opts) {
    const engine = ctx.engine, T = engine.THREE, mats = ctx.materials, tx = Lab3D.textures;
    const group = new T.Group();
    group.name = 'board:' + s.id;
    const top = s.pcb.t;
    /** @type {any[]} */
    const pickables = [];
    /** @type {Map<string, any>} */
    const anchors = new Map();
    /** @type {Map<string, any>} */
    const leds = new Map();
    /** @type {any[]} */
    const instanced = [];
    const dummy = new T.Object3D();

    /** @param {any} geo @param {any} mat @param {{ x: number, y: number, z: number, sx?: number, sy?: number, sz?: number }[]} list */
    function instances(geo, mat, list) {
      const m = new T.InstancedMesh(bin.track(geo), mat, list.length);
      list.forEach((q, i) => {
        dummy.position.set(q.x, q.y, q.z);
        dummy.scale.set(q.sx == null ? 1 : q.sx, q.sy == null ? 1 : q.sy, q.sz == null ? 1 : q.sz);
        dummy.updateMatrix();
        m.setMatrixAt(i, dummy.matrix);
      });
      m.instanceMatrix.needsUpdate = true;
      instanced.push(m);
      group.add(m);
      return m;
    }
    /** @param {number} w @param {number} h @param {number} d @param {any} mat @param {number} x @param {number} y @param {number} z */
    function box(w, h, d, mat, x, y, z) {
      const m = new T.Mesh(bin.track(new T.BoxGeometry(w, h, d)), mat);
      m.position.set(x, y, z);
      group.add(m);
      return m;
    }
    /** A flat textured face lying on top of a part. @param {number} w @param {number} d @param {any} mat @param {number} x @param {number} y @param {number} z */
    function face(w, d, mat, x, y, z) {
      const geo = bin.track(new T.PlaneGeometry(w, d));
      geo.rotateX(-Math.PI / 2);
      const m = new T.Mesh(geo, mat);
      m.position.set(x, y, z);
      group.add(m);
      return m;
    }

    // ---- PCB body, copper layer, solder mask ----
    const shape = outline(T, s.pcb.w, s.pcb.d, s.pcb.corner, s.holes);
    const withPcb = opts.pcb !== false;
    if (withPcb) {
      const bodyGeo = bin.track(new T.ExtrudeGeometry(shape, { depth: top, bevelEnabled: false, curveSegments: 6 }));
      bodyGeo.rotateX(-Math.PI / 2);
      group.add(new T.Mesh(bodyGeo, mats.fr4(s.pcb.color)));
    }

    /** @param {number} y */
    function sheetGeo(y) {
      const geo = bin.track(new T.ShapeGeometry(shape, 6));
      const pos = geo.attributes.position, uv = geo.attributes.uv;
      for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + s.pcb.w / 2) / s.pcb.w, (pos.getY(i) + s.pcb.d / 2) / s.pcb.d);
      uv.needsUpdate = true;
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, y, 0);
      return geo;
    }
    /** @type {any} */ let copper = null;
    /** @type {any} */ let maskMat = null;
    if (withPcb) {
      const copperMat = mats.sheet('copper:' + s.id, tx.copperTexture(engine, s), { transparent: true, metalness: 0.9, roughness: 0.4 });
      copper = new T.Mesh(sheetGeo(top + 0.01), copperMat);
      copper.visible = false;
      group.add(copper);
      maskMat = mats.sheet('mask:' + s.id, tx.maskTexture(engine, s, opts.bare ? { bare: true, pads: opts.pads || [] } : undefined), { transparent: true, roughness: 0.78 });
      maskMat.transparent = false;
      group.add(new T.Mesh(sheetGeo(top + 0.02), maskMat));
      // The underside: the same sheet shape just under the body, drawn on its back face so it looks down.
      const underMat = mats.sheet('under:' + s.id, tx.bottomTexture(engine, s, { bare: !!opts.bare }), { roughness: 0.78 });
      underMat.side = T.BackSide;
      group.add(new T.Mesh(sheetGeo(-0.02), underMat));
    }

    // ---- headers: pins and plastic below the board, a solder joint or a bare pad on top ----
    /** @type {ReturnType<typeof import('./schema.js').pinPositions>} */
    const pins = Lab3D.schema.pinPositions(s).filter((/** @type {{ row: string }} */ p) => !opts.rows || opts.rows.indexOf(p.row) >= 0);
    const populated = !!s.pcb.headerPins, withHeaders = opts.headers !== false;
    if (populated && withHeaders) {
      instances(new T.BoxGeometry(0.64, 11.4, 0.64), mats.get('gold'), pins.map((p) => ({ x: p.x, y: top + 0.7 - 5.7, z: p.z })));
      instances(new T.BoxGeometry(1, 2.5, 2.5), mats.get('plastic'), s.headers.filter((h) => !opts.rows || opts.rows.indexOf(h.id) >= 0).map((h) => ({
        x: h.x0 + (h.pins.length - 1) * h.pitch / 2, y: -1.25, z: h.z, sx: h.pins.length * h.pitch,
      })));
    }
    /** @type {any} */ let pinTops = null;
    if (withHeaders) {
      const topGeo = populated ? new T.ConeGeometry(0.85, 0.8, 14) : new T.CylinderGeometry(0.85, 0.85, 0.06, 18);
      pinTops = instances(topGeo, mats.get(populated ? 'tin' : 'gold'), pins.map((p) => ({ x: p.x, y: top + (populated ? 0.42 : 0.05), z: p.z })));
      pinTops.userData.pins = pins;
    }

    // ---- parts ----
    /** @type {any} */
    let hidden = null;
    /** An invisible material: the mesh takes pointer hits but draws nothing. */
    function pickMat() {
      if (!hidden) hidden = bin.track(new T.MeshBasicMaterial({ visible: false }));
      return hidden;
    }
    /** @type {Record<string, { x: number, y: number, z: number, sx: number, sy: number, sz: number }[]>} */
    const batches = { cap: [], res: [], pad: [], lead: [], tactBase: [], tactCap: [] };
    for (const c of s.components) {
      if (opts.only && opts.only.indexOf(c.id) < 0) continue;
      const base = top + (c.y || 0);
      /** @type {any} */
      let hit = null;
      if (c.kind === 'module') {
        hit = box(c.w, c.h, c.d, mats.get('modulePcb'), c.x, base + c.h / 2, c.z);
        face(c.w, c.d, mats.sheet('mark:' + c.id, tx.markTexture(engine, '', { w: c.w, d: c.d, antenna: 6.2 })), c.x, base + c.h + 0.01, c.z);
        // Castellated solder pads down both long edges and across the end away from the antenna.
        const run = c.w - 6.2 - 1.6, n = Math.max(2, Math.floor(run / 1.27));
        for (let i = 0; i < n; i++) for (const side of [-1, 1]) batches.pad.push({ x: c.x - c.w / 2 + 1 + i * (run / (n - 1)), y: base + c.h / 2, z: c.z + side * (c.d / 2 - 0.3), sx: 0.7, sy: c.h + 0.04, sz: 0.7 });
        for (let i = 0; i < 10; i++) batches.pad.push({ x: c.x - c.w / 2 + 0.3, y: base + c.h / 2, z: c.z - 5.7 + i * 1.27, sx: 0.7, sy: c.h + 0.04, sz: 0.7 });
      } else if (c.kind === 'shield') {
        hit = box(c.w, c.h, c.d, mats.get('shield'), c.x, base + c.h / 2, c.z);
        face(c.w * 0.94, c.d * 0.94, mats.sheet('mark:' + c.id, tx.markTexture(engine, c.mark || '', { w: c.w, d: c.d, metal: true }), { metalness: 0.7, roughness: 0.5 }), c.x, base + c.h + 0.01, c.z);
      } else if (c.kind === 'qfn' || c.kind === 'soic' || c.kind === 'sot223') {
        hit = box(c.w, c.h, c.d, mats.get('ic'), c.x, base + c.h / 2, c.z);
        face(c.w * 0.96, c.d * 0.96, mats.sheet('mark:' + c.id, tx.markTexture(engine, c.mark || '', { w: c.w, d: c.d })), c.x, base + c.h + 0.01, c.z);
        if (c.kind === 'sot223') {
          batches.lead.push({ x: c.x, y: base + 0.15, z: c.z - c.d / 2 - 0.8, sx: 3, sy: 0.3, sz: 1.6 });   // heat tab
          for (const dx of [-2.3, 0, 2.3]) batches.lead.push({ x: c.x + dx, y: base + 0.15, z: c.z + c.d / 2 + 0.8, sx: 0.7, sy: 0.3, sz: 1.6 });
        } else if (c.kind === 'soic') {
          // Gull-wing leads down both long sides.
          const n = 4, alongX = c.w >= c.d, len = (alongX ? c.w : c.d) - 0.8;
          for (let i = 0; i < n; i++) for (const side of [-1, 1]) {
            const along = -len / 2 + i * (len / (n - 1)), out = side * ((alongX ? c.d : c.w) / 2 + 0.35);
            batches.lead.push({ x: c.x + (alongX ? along : out), y: base + 0.12, z: c.z + (alongX ? out : along), sx: alongX ? 0.38 : 0.7, sy: 0.24, sz: alongX ? 0.7 : 0.38 });
          }
        }
      } else if (c.kind === 'usb') {
        hit = box(c.w, c.h, c.d, mats.get('steel'), c.x, base + c.h / 2, c.z);
        box(0.3, c.h * 0.55, c.d * 0.8, mats.get('plastic'), c.x - c.w / 2 - 0.02, base + c.h / 2, c.z);     // connector mouth
        for (const side of [-1, 1]) batches.lead.push({ x: c.x + 0.4, y: base + 0.2, z: c.z + side * (c.d / 2 + 0.5), sx: 1.8, sy: 0.4, sz: 1 });   // shell tabs soldered to the board
      } else if (c.kind === 'tact') {
        batches.tactBase.push({ x: c.x, y: base + c.h * 0.3, z: c.z, sx: c.w, sy: c.h * 0.6, sz: c.d });
        batches.tactCap.push({ x: c.x, y: base + c.h * 0.8, z: c.z, sx: Math.min(c.w, c.d) * 0.3, sy: c.h * 0.4, sz: Math.min(c.w, c.d) * 0.3 });
        hit = box(c.w, c.h, c.d, pickMat(), c.x, base + c.h / 2, c.z);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) batches.lead.push({ x: c.x + sx * (c.w / 2 + 0.3), y: base + 0.15, z: c.z + sz * (c.d / 2 - 0.6), sx: 0.7, sy: 0.3, sz: 0.6 });
      } else if (c.kind === 'led') {
        const mat = mats.led(s.id + ':' + c.id, c.color || '#ffffff');
        // A chip LED: the lens between two tinned end caps.
        hit = box(c.w * 0.62, c.h, c.d, mat, c.x, base + c.h / 2, c.z);
        for (const side of [-1, 1]) batches.lead.push({ x: c.x + side * c.w * 0.4, y: base + c.h * 0.45, z: c.z, sx: c.w * 0.2, sy: c.h * 0.9, sz: c.d });
        leds.set(c.id, mat);
      } else if (c.kind === 'crystal') {
        hit = box(c.w, c.h, c.d, mats.get('steel'), c.x, base + c.h / 2, c.z);
      } else if (c.kind === 'passive' || c.kind === 'pad') {
        const n = Math.max(1, c.count || 1), gap = c.gap || 0, list = batches[c.kind === 'pad' ? 'pad' : (c.color === 'cap' ? 'cap' : 'res')];
        for (let i = 0; i < n; i++) {
          list.push({ x: c.x + (c.axis === 'z' ? 0 : i * gap), y: base + c.h / 2, z: c.z + (c.axis === 'z' ? i * gap : 0), sx: c.w, sy: c.h, sz: c.d });
        }
        if (c.callout) {
          const span = (n - 1) * gap;
          hit = box(c.w + (c.axis === 'z' ? 0 : span), Math.max(c.h, 0.3), c.d + (c.axis === 'z' ? span : 0), pickMat(),
            c.x + (c.axis === 'z' ? 0 : span / 2), base + c.h / 2, c.z + (c.axis === 'z' ? span / 2 : 0));
        }
      } else if (c.kind === 'antenna') {
        hit = box(c.w, 0.3, c.d, pickMat(), c.x, base + 0.15, c.z);
      }
      if (hit && c.callout) {
        hit.userData.componentId = c.id;
        pickables.push(hit);
        const span = c.count && c.count > 1 ? (c.count - 1) * (c.gap || 0) : 0;
        anchors.set(c.id, new T.Vector3(c.x + (c.axis === 'z' ? 0 : span / 2), base + c.h + 1.4, c.z + (c.axis === 'z' ? span / 2 : 0)));
      }
    }
    const unit = new T.BoxGeometry(1, 1, 1);
    if (batches.cap.length) instances(unit, mats.get('ceramic'), batches.cap);
    if (batches.res.length) instances(unit.clone(), mats.get('resistor'), batches.res);
    if (batches.pad.length) instances(unit.clone(), mats.get('gold'), batches.pad);
    if (batches.lead.length) instances(unit.clone(), mats.get('tin'), batches.lead);
    if (batches.tactBase.length) {
      instances(unit.clone(), mats.get('steel'), batches.tactBase);
      instances(new T.CylinderGeometry(1, 1, 1, 16), mats.get('plastic'), batches.tactCap);
    }
    bin.track(unit);

    // ---- selection marks ----
    const markMat = bin.track(new T.MeshBasicMaterial({ color: 0x00f0ff, transparent: true, opacity: 0.95, depthTest: false }));
    const ringGeo = bin.track(new T.TorusGeometry(1.25, 0.14, 8, 28));
    ringGeo.rotateX(Math.PI / 2);
    const ring = new T.Mesh(ringGeo, markMat);
    ring.visible = false; ring.renderOrder = 5;
    group.add(ring);
    const frameBox = new T.BoxGeometry(1, 1, 1);
    const frame = new T.LineSegments(bin.track(new T.EdgesGeometry(frameBox)), bin.track(new T.LineBasicMaterial({ color: 0x00f0ff, depthTest: false })));
    frameBox.dispose();
    frame.visible = false; frame.renderOrder = 5;
    group.add(frame);

    const bounds = new T.Box3().setFromObject(group);
    let xray = false;

    return {
      schema: s, group: group, pins: pins, pinTops: pinTops, pickables: pickables, anchors: anchors, bounds: bounds,
      /** @param {string} name */
      pinWorld(name) { const p = pins.find((q) => q.name === name); return p ? new T.Vector3(p.x, top + 0.6, p.z) : null; },
      /** @param {boolean} on */
      setXray(on) {
        xray = !!on;
        if (!maskMat || !copper) return;
        maskMat.transparent = xray; maskMat.opacity = xray ? XRAY_OPACITY : 1; maskMat.depthWrite = !xray; maskMat.needsUpdate = true;
        copper.visible = xray;
      },
      isXray: () => xray,
      /** @param {string} id @param {number} level 0..1 */
      setLed(id, level) {
        const m = leds.get(id);
        if (m) m.emissiveIntensity = Math.max(0, Math.min(1, level)) * 2.4;
      },
      ledIds: () => Array.from(leds.keys()),
      /** @param {string | null} name */
      highlightPin(name) {
        const p = name ? pins.find((q) => q.name === name) : null;
        ring.visible = !!p;
        if (p) ring.position.set(p.x, top + 0.5, p.z);
      },
      /** @param {string | null} id */
      highlightComponent(id) {
        const c = id ? s.components.find((q) => q.id === id) : null;
        frame.visible = !!c;
        if (!c) return;
        const span = c.count && c.count > 1 ? (c.count - 1) * (c.gap || 0) : 0, h = Math.max(c.h, 0.3);
        frame.scale.set(c.w + (c.axis === 'z' ? 0 : span) + 0.5, h + 0.5, c.d + (c.axis === 'z' ? span : 0) + 0.5);
        frame.position.set(c.x + (c.axis === 'z' ? 0 : span / 2), top + (c.y || 0) + h / 2, c.z + (c.axis === 'z' ? span / 2 : 0));
      },
      dispose() {
        if (group.parent) group.parent.remove(group);
        for (const m of instanced) { if (typeof m.dispose === 'function') m.dispose(); }
        bin.disposeAll();
      },
    };
  }

  Lab3D.buildBoard = buildBoard;
  Lab3D.XRAY_OPACITY = XRAY_OPACITY;
})(typeof window !== 'undefined' ? window : globalThis);
