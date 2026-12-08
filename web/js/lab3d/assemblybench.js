/* The assembly bench: a work mat, a holder that grips the board by its corners, a parts tray, and a
 * soldering iron with its solder wire. Everything here is scenery. It holds no state of the exercise;
 * js/hud/assemble.js moves the parts and the iron, and Lab3D.assembly decides what is allowed. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Lab3D = root.Lab3D || (root.Lab3D = {});
  const FLOOR = -16;        // the mat's surface, millimetres below the underside of the board: room for the header pins
  const TRAY_FLOOR = 1.5, TRAY_WALL = 2, TRAY_RIM = 5, TRAY_GAP = 9;
  const AMBER = 0xf59e0b;

  /** The mat's printed face: a 10 mm grid with heavier 50 mm lines and a border. @param {any} engine @param {number} w @param {number} d */
  function matTexture(engine, w, d) {
    const k = (engine.softGL ? 1024 : 2048) / Math.max(w, d);
    const c = root.document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(d * k);
    const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    g.fillStyle = '#111924'; g.fillRect(0, 0, c.width, c.height);
    for (let mm = 10; mm < w; mm += 10) {
      const heavy = Math.round(mm - w / 2) % 50 === 0;
      g.fillStyle = heavy ? 'rgba(125,211,252,0.20)' : 'rgba(125,211,252,0.075)';
      g.fillRect(Math.round(mm * k), 0, heavy ? 2 : 1, c.height);
    }
    for (let mm = 10; mm < d; mm += 10) {
      const heavy = Math.round(mm - d / 2) % 50 === 0;
      g.fillStyle = heavy ? 'rgba(125,211,252,0.20)' : 'rgba(125,211,252,0.075)';
      g.fillRect(0, Math.round(mm * k), c.width, heavy ? 2 : 1);
    }
    g.strokeStyle = 'rgba(125,211,252,0.34)'; g.lineWidth = Math.max(2, 0.5 * k);
    g.strokeRect(6 * k, 6 * k, c.width - 12 * k, c.height - 12 * k);
    g.fillStyle = 'rgba(190,225,250,0.5)'; g.font = '600 ' + Math.round(2.6 * k) + 'px "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';
    g.textBaseline = 'bottom'; g.fillText('10 mm grid', 9 * k, c.height - 8 * k);
    const T = engine.THREE, tex = new T.CanvasTexture(c);
    tex.encoding = T.sRGBEncoding;
    tex.anisotropy = engine.softGL ? 1 : engine.renderer.capabilities.getMaxAnisotropy();
    return tex;
  }
  /** A soft dark patch, used as the contact shadow under the holder and the tray. @param {any} engine */
  function shadowTexture(engine) {
    const c = root.document.createElement('canvas');
    c.width = c.height = 128;
    const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    const grad = g.createRadialGradient(64, 64, 8, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,0.62)'); grad.addColorStop(0.55, 'rgba(0,0,0,0.34)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    return new engine.THREE.CanvasTexture(c);
  }

  /**
   * @param {any} engine @param {any} materials @param {Lab.Board3DSchema} s
   * @param {{ w: number, d: number, slots: Record<string, { x: number, z: number, w: number, d: number }> }} layout from Lab3D.assembly.trayLayout
   */
  function createAssemblyBench(engine, materials, s, layout) {
    const T = engine.THREE, bin = Lab3D.createDisposer();
    const group = new T.Group();
    group.name = 'assembly-bench';
    const w = s.pcb.w, d = s.pcb.d, t = s.pcb.t;
    const trayW = layout.w + 4, trayD = layout.d + 4;
    const trayX = 0, trayZ = d / 2 + TRAY_GAP + trayD / 2, trayTop = FLOOR + TRAY_FLOOR;
    const dummy = new T.Object3D();
    const unit = bin.track(new T.BoxGeometry(1, 1, 1));
    /** @param {string} mat @param {number[][]} boxes each [x, y, z, sx, sy, sz] */
    function boxes(mat, boxes) {
      const m = new T.InstancedMesh(unit, materials.get(mat), boxes.length);
      boxes.forEach((b, i) => { dummy.position.set(b[0], b[1], b[2]); dummy.scale.set(b[3], b[4], b[5]); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); });
      m.instanceMatrix.needsUpdate = true;
      bin.track(m);
      group.add(m);
      return m;
    }
    /** @param {number} pw @param {number} pd @param {any} mat @param {number} x @param {number} y @param {number} z */
    function flat(pw, pd, mat, x, y, z) {
      const geo = bin.track(new T.PlaneGeometry(pw, pd));
      geo.rotateX(-Math.PI / 2);
      const m = new T.Mesh(geo, mat);
      m.position.set(x, y, z);
      group.add(m);
      return m;
    }

    // ---- the mat ----
    const matW = Math.max(w + 150, trayW + 120), matD = d + trayD + TRAY_GAP + 110, matZ = (trayZ + trayD / 2 - d / 2) / 2;
    boxes('benchMat', [[0, FLOOR - 1.5, matZ, matW, 3, matD]]);
    const face = bin.track(new T.MeshStandardMaterial({ map: bin.track(matTexture(engine, matW, matD)), metalness: 0, roughness: 0.92, envMapIntensity: 0.15, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    flat(matW, matD, face, 0, FLOOR + 0.02, matZ);
    const shade = bin.track(new T.MeshBasicMaterial({ map: bin.track(shadowTexture(engine)), transparent: true, depthWrite: false, toneMapped: false }));
    flat(w + 34, d + 34, shade, 0, FLOOR + 0.06, 0).renderOrder = 1;
    flat(trayW + 22, trayD + 22, shade, trayX, FLOOR + 0.06, trayZ).renderOrder = 1;

    // ---- the holder: four posts that grip the corners, clear of the USB connector and the pin rows ----
    const px = w / 2 + 2.2, pz = Math.max(4, d / 2 - 4.5), postH = t + 1.2 - FLOOR;
    /** @type {number[][]} */
    const metal = [[0, FLOOR + 1.5, 0, 2 * px + 3.4, 3, 8]];
    for (const sx of [-1, 1]) {
      metal.push([sx * px, FLOOR + 1.5, 0, 3.4, 3, 2 * pz + 3.4]);
      for (const sz of [-1, 1]) {
        metal.push([sx * px, FLOOR + postH / 2, sz * pz, 3.4, postH, 3.4]);
        metal.push([sx * (w / 2 - 0.2), t + 0.6, sz * pz, 1.4, 1, 3.4]);       // the jaw over the board
        metal.push([sx * (w / 2 - 0.55), -0.62, sz * pz, 2.1, 1.2, 3.4]);      // the ledge under it
      }
    }
    boxes('holder', metal);

    // ---- the tray ----
    boxes('tray', [
      [trayX, FLOOR + TRAY_FLOOR / 2, trayZ, trayW + 2 * TRAY_WALL, TRAY_FLOOR, trayD + 2 * TRAY_WALL],
      [trayX, FLOOR + TRAY_RIM / 2, trayZ - trayD / 2 - TRAY_WALL / 2, trayW + 2 * TRAY_WALL, TRAY_RIM, TRAY_WALL],
      [trayX, FLOOR + TRAY_RIM / 2, trayZ + trayD / 2 + TRAY_WALL / 2, trayW + 2 * TRAY_WALL, TRAY_RIM, TRAY_WALL],
      [trayX - trayW / 2 - TRAY_WALL / 2, FLOOR + TRAY_RIM / 2, trayZ, TRAY_WALL, TRAY_RIM, trayD],
      [trayX + trayW / 2 + TRAY_WALL / 2, FLOOR + TRAY_RIM / 2, trayZ, TRAY_WALL, TRAY_RIM, trayD],
    ]);

    // ---- the iron and the solder wire: the tip and the wire end meet at the group's origin ----
    const tool = new T.Group();
    tool.visible = false;
    const tipMat = bin.track(new T.MeshStandardMaterial({ color: 0x9aa1a9, metalness: 0.8, roughness: 0.38, emissive: AMBER, emissiveIntensity: 0, envMapIntensity: 0.35 }));
    const iron = new T.Group();
    /** @param {any} geo @param {any} mat @param {number} y */
    const stack = (geo, mat, y) => { const m = new T.Mesh(bin.track(geo), mat); m.position.y = y; iron.add(m); return m; };
    const tipGeo = new T.ConeGeometry(0.75, 9, 14);
    tipGeo.rotateX(Math.PI);                                       // point down
    stack(tipGeo, tipMat, 4.5);
    stack(new T.CylinderGeometry(1.15, 0.9, 16, 14), materials.get('steel'), 17);
    stack(new T.CylinderGeometry(2.1, 2.1, 2.4, 18), materials.get('holder'), 26.2);
    stack(new T.CylinderGeometry(2.7, 2.2, 34, 18), materials.get('rubber'), 44.4);
    iron.rotation.z = -0.52; iron.rotation.x = 0.18;
    const wire = new T.Mesh(bin.track(new T.CylinderGeometry(0.28, 0.28, 30, 8)), materials.get('tin'));
    wire.geometry.translate(0, 15, 0);
    wire.rotation.z = 1.02; wire.rotation.x = -0.25;
    tool.add(iron, wire);
    group.add(tool);
    engine.scene.add(group);

    const half = Math.max(px, trayW / 2) + 5;
    const bounds = new T.Box3(new T.Vector3(-half, FLOOR, -d / 2 - 5), new T.Vector3(half, t + 5, trayZ + trayD / 2 + 5));
    // What the camera frames: the board and the tray, a little inside their outer corners, so they fill the view.
    const view = new T.Box3(new T.Vector3(-half * 0.94, FLOOR + 4, -d / 2 - 2), new T.Vector3(half * 0.94, t, trayZ + trayD / 2 + 2));
    return {
      group: group, bounds: bounds, view: view, floor: FLOOR, trayTop: trayTop,
      tray: { x: trayX, z: trayZ, w: trayW, d: trayD },
      /** Where a part's slot is, in scene millimetres. @param {string} id */
      slot(id) { const q = layout.slots[id]; return q ? { x: trayX + q.x, z: trayZ + q.z, w: q.w, d: q.d } : null; },
      /** Put the iron's tip on a point. @param {number} x @param {number} y @param {number} z @param {number} heat 0..1 */
      ironAt(x, y, z, heat) { tool.visible = true; tool.position.set(x, y, z); tipMat.emissiveIntensity = 0.25 + 1.3 * heat; wire.scale.y = 1 - 0.12 * heat; },
      ironAway() { tool.visible = false; },
      ironShown: () => tool.visible,
      dispose() { engine.scene.remove(group); bin.disposeAll(); },
    };
  }

  Lab3D.createAssemblyBench = createAssemblyBench;
  Lab3D.ASSEMBLY_FLOOR = FLOOR;
})(typeof window !== 'undefined' ? window : globalThis);
