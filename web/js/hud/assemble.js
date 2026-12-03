/* Assemble and Solder (?ui=6#quiz, second exercise). A bench: the bare board in a holder, the kit in a
 * tray, and a soldering iron. Lab3D.assembly holds the rules; this file draws what the rules accepted
 * and nothing else. Parts are real 3D pieces that travel between the tray, the hand, and the board.
 * It owns its own WebGL context, made on enter() and released on leave().
 * This is an assembly exercise: it runs no firmware, and the page says so. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const doc = /** @type {Document} */ (root.document);
  const THREE_SRC = 'vendor/three.min.js?v=2', ORBIT_SRC = 'vendor/OrbitControls.js?v=1';
  const HEAT_S = 0.8;                 // seconds of heat that make a joint
  const HEAT_NEXT_S = 0.36;           // each further header pin, while the iron stays down
  const HOVER = 8, CRUISE = 10;       // millimetres above the board: a part in hand, and a part travelling
  const COOL_S = 0.9;                 // a fresh joint goes from glowing to bright tin in this long
  const AMBER = 0xf59e0b, CYAN = 0x00f0ff;

  /** @param {string} src @returns {Promise<void>} */
  function loadScript(src) {
    return new Promise((res, rej) => {
      let abs = src;
      try { abs = new URL(src, doc.baseURI).href; } catch (e) { /* keep the relative form */ }
      const existing = Array.from(doc.scripts).find((s) => s.src === abs);
      if (existing) {
        if (existing.dataset.loaded === '1') return res();
        existing.addEventListener('load', () => res(), { once: true });
        existing.addEventListener('error', () => rej(new Error('failed to load ' + src)), { once: true });
        return;
      }
      const s = doc.createElement('script');
      s.src = src; s.async = true;
      s.onload = () => { s.dataset.loaded = '1'; res(); };
      s.onerror = () => rej(new Error('failed to load ' + src));
      doc.head.appendChild(s);
    });
  }

  /**
   * @typedef {{ x: number, y: number, z: number, rx: number, ry: number }} Pose
   * @typedef {{ it: any, piece: any, tops: any, pins: any[], pivot: any, lift: number, cur: Pose, to: Pose, delay: number, shake: number, where: 'tray' | 'hand' | 'board' }} Rec
   */

  /** @type {HTMLElement | null} */ let host = null;      // #hudAssemble: the canvas
  /** @type {HTMLElement | null} */ let panel = null;     // the controls, inside the quiz panel
  /** @type {any} */ let engine = null;
  /** @type {any} */ let lighting = null;
  /** @type {any} */ let materials = null;
  /** @type {any} */ let rig = null;
  /** @type {any} */ let smoke = null;
  /** @type {any} */ let bare = null;
  /** @type {any} */ let bench = null;
  /** @type {any} */ let model = null;
  /** @type {Lab.Board3DSchema | null} */ let schema = null;
  /** @type {Map<string, Rec>} */ const pieces = new Map();
  /** @type {any[]} */ let padPicks = [];
  /** @type {any[]} */ let trayPicks = [];
  /** @type {any} */ let trayFloor = null;
  /** @type {any} */ let fillets = null;
  /** @type {{ id: string, pad: number, index: number }[]} */ let filletIndex = [];
  /** @type {any} */ let glow = null;
  /** @type {any} */ let ghost = null;
  /** @type {any} */ let nextRing = null;
  /** @type {any} */ let padRing = null;
  /** @type {any} */ let bin = null;
  /** @type {any} */ let raycaster = null;
  /** @type {any} */ let ndc = null;
  /** @type {any} */ let v3 = null;
  /** @type {any} */ let dummy = null;
  /** @type {any} */ let tint = null;
  /** @type {any} */ let plane = null;
  /** @type {{ id: string, pad: number, t: number, dur: number } | null} */ let heating = null;
  /** Joints that are still swelling and cooling. @type {{ mesh: any, index: number, x: number, y: number, z: number, sy: number, t: number }[]} */
  let fresh = [];
  /** @type {{ t: number } | null} */ let qcRun = null;
  /** @type {Record<string, number>} */ const ledLevel = {};
  /** @type {(() => void)[]} */ const offs = [];
  let gen = 0, alive = false, fallback = '', boardId = /** @type {Lab.BoardId} */ ('esp32'), message = '', qcText = '';
  let intro = false, challenge = false, seconds = 0, timing = false, shownSecond = -1;
  /** Where the iron is being held from. Letting go in the panel must not lift an iron held in the 3D view, and the other way round. */
  let heatFrom = '';
  /** Where the part in hand is carried to, over the board. */
  const hand = { x: 0, z: 0, set: false };
  /** The LEDs the final test drives, found once per board. */
  let qcPower = '', qcUser = '';
  /** A timer that keeps the exercise moving when there is no 3D frame loop. */
  let ticker = 0;

  const L = () => root.Lab3D;
  const P = () => root.HudAssemblePanel;
  const bridge = () => /** @type {Lab.Bridge | null} */ (root.LabStateBridge || null);
  const still = () => !!(L() && L().fx && L().fx.still());
  /** Listen, and remember how to stop. @param {EventTarget} el @param {string} type @param {any} fn @param {any} [o] */
  function on(el, type, fn, o) { el.addEventListener(type, fn, o); offs.push(() => el.removeEventListener(type, fn, o)); }

  function emit() {
    const b = bridge();
    if (!b || !model) return;
    const p = model.progress();
    b.emit('assembly', { board: boardId, placed: p.placed, soldered: p.soldered, parts: p.parts, pads: p.pads, qc: model.qcState() });
  }
  function say(/** @type {string} */ text) {
    message = text;
    const el = panel ? panel.querySelector('#hudAsmSay') : null;
    if (el) el.textContent = text;
  }
  function paint() {
    if (!model || !panel || !P()) return;
    P().paint(panel, model, { intro: intro, challenge: challenge, qcRunning: !!qcRun, qcText: qcText, seconds: seconds });
    shownSecond = Math.floor(seconds);
    paintMarks();
  }

  // ---------------- 3D scene ----------------
  /**
   * How far round a part is drawn. A header's joints are drawn inside its own piece, so showing a half turn
   * would put each joint at the far end of the row from the pad the model soldered. A half turn changes
   * nothing about a header, so only its quarter turn is shown. @param {any} it
   */
  function yaw(it) { const rot = model.stateOf(it.id).rot; return (-(it.kind === 'header' ? rot % 180 : rot) * Math.PI) / 180; }
  /** @param {any} it @param {number} lift */
  function trayPose(it, lift) {
    const slot = bench.slot(it.id);
    // A header lies on its side with its pins toward the back of the tray; everything else sits on its base.
    if (it.kind === 'header') return { x: slot.x, y: bench.trayTop + 1.3, z: slot.z + 5, rx: Math.PI / 2, ry: 0 };
    return { x: slot.x, y: bench.trayTop - lift, z: slot.z, rx: 0, ry: yaw(it) };
  }
  /** @param {any} it */
  function boardPose(it) { return { x: it.x, y: /** @type {Lab.Board3DSchema} */ (schema).pcb.t, z: it.z, rx: 0, ry: yaw(it) }; }
  /** @param {any} it */
  function handPose(it) {
    const top = /** @type {Lab.Board3DSchema} */ (schema).pcb.t;
    return { x: hand.set ? hand.x : it.x, y: top + HOVER, z: hand.set ? hand.z : it.z, rx: 0, ry: yaw(it) };
  }
  /** @param {Rec} rec */
  function applyPose(rec) {
    const c = rec.cur, wobble = rec.shake > 0 ? Math.sin(rec.shake * 46) * 0.7 * rec.shake : 0;
    rec.pivot.position.set(c.x + wobble, c.y, c.z);
    rec.pivot.rotation.set(c.rx, c.ry, 0);
  }

  function buildScene() {
    const T = engine.THREE, s = /** @type {Lab.Board3DSchema} */ (schema), A = L().assembly;
    bin = L().createDisposer();
    materials = L().createMaterials(engine, lighting.envIntensity);
    const ctx = { engine: engine, materials: materials };
    const top = s.pcb.t;
    bench = L().createAssemblyBench(engine, materials, s, A.trayLayout(model.items));
    const partPads = model.items.filter((/** @type {any} */ it) => it.kind !== 'header').reduce((/** @type {any[]} */ a, /** @type {any} */ it) => a.concat(it.pads), []);
    // The bare board carries the pre-soldered passives and nothing else.
    bare = L().buildBoard(s, ctx, { headers: false, only: A.prefitted(s), bare: true, pads: partPads });
    engine.scene.add(bare.group);
    // With pin headers fitted, whatever the stock board ships with.
    const fitted = Object.assign({}, s, { pcb: Object.assign({}, s.pcb, { headerPins: true }) });

    const hidden = bin.track(new T.MeshBasicMaterial({ visible: false }));
    const unit = bin.track(new T.BoxGeometry(1, 1, 1));
    padPicks = []; trayPicks = []; filletIndex = [];
    let n = 0;
    for (const it of model.items) {
      /** @type {any} */ let piece;
      /** @type {any} */ let tops = null;
      /** @type {any[]} */ let pins = [];
      if (it.kind === 'header') {
        piece = L().buildBoard(fitted, ctx, { pcb: false, headers: true, rows: [it.id.replace(/^header-/, '')], only: [] });
        tops = piece.pinTops; pins = piece.pins;
        // Pins go in bare. Each joint appears only when that pin has been soldered.
        dummy.scale.set(0, 0, 0); dummy.position.set(0, 0, 0); dummy.updateMatrix();
        for (let i = 0; i < pins.length; i++) { tops.setMatrixAt(i, dummy.matrix); tops.setColorAt(i, tint.setRGB(1, 1, 1)); }
        tops.instanceMatrix.needsUpdate = true;
      } else {
        piece = L().buildBoard(s, ctx, { pcb: false, headers: false, only: [it.id] });
      }
      // The piece is built at its place on the board. A pivot at its footprint carries it around the bench.
      const comp = s.components.find((c) => c.id === it.id), lift = comp ? comp.y || 0 : 0;
      const pivot = new T.Group();
      piece.group.position.set(-it.x, -top, -it.z);
      pivot.add(piece.group);
      engine.scene.add(pivot);
      const pose = trayPose(it, lift);
      pieces.set(it.id, { it: it, piece: piece, tops: tops, pins: pins, pivot: pivot, lift: lift, cur: Object.assign({}, pose), to: pose, delay: 0, shake: 0, where: 'tray' });
      const slot = bench.slot(it.id), grab = new T.Mesh(unit, hidden);
      grab.scale.set(slot.w + 2, 6, slot.d + 2); grab.position.set(slot.x, bench.trayTop + 3, slot.z);
      grab.userData.item = it.id;
      engine.scene.add(grab); trayPicks.push(grab);
      it.pads.forEach((/** @type {any} */ pad, /** @type {number} */ i) => {
        const pick = new T.Mesh(unit, hidden);
        pick.scale.set(it.kind === 'header' ? 2.5 : 2.6, 1.6, 2.6);
        if (it.kind !== 'header') filletIndex.push({ id: it.id, pad: i, index: n++ });
        pick.position.set(pad.x, top + 0.6, pad.z);
        pick.userData.pad = { id: it.id, pad: i };
        engine.scene.add(pick);
        padPicks.push(pick);
      });
    }
    trayFloor = new T.Mesh(unit, hidden);
    trayFloor.scale.set(bench.tray.w + 4, 6, bench.tray.d + 4); trayFloor.position.set(bench.tray.x, bench.trayTop + 3, bench.tray.z);
    engine.scene.add(trayFloor);

    // Solder joints on part pads: one instanced mesh, every joint starting at zero size.
    const blob = bin.track(new T.SphereGeometry(0.62, 12, 8));
    fillets = new T.InstancedMesh(blob, materials.get('tin'), Math.max(1, filletIndex.length));
    dummy.scale.set(0, 0, 0); dummy.updateMatrix();
    for (let i = 0; i < Math.max(1, filletIndex.length); i++) { fillets.setMatrixAt(i, dummy.matrix); fillets.setColorAt(i, tint.setRGB(1, 1, 1)); }
    fillets.instanceMatrix.needsUpdate = true;
    fillets.frustumCulled = false;
    engine.scene.add(fillets);
    bin.track(fillets);

    glow = new T.Mesh(bin.track(new T.SphereGeometry(1, 16, 12)), bin.track(new T.MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })));
    glow.visible = false; glow.renderOrder = 4;
    engine.scene.add(glow);

    const edges = bin.track(new T.EdgesGeometry(unit));
    const ghostMat = bin.track(new T.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.2, depthWrite: false, toneMapped: false }));
    ghost = new T.Group();
    const slab = new T.Mesh(unit, ghostMat);
    const edge = new T.LineSegments(edges, bin.track(new T.LineBasicMaterial({ color: CYAN, toneMapped: false })));
    const dot = new T.Mesh(bin.track(new T.SphereGeometry(0.45, 10, 8)), bin.track(new T.MeshBasicMaterial({ color: CYAN, toneMapped: false })));
    ghost.add(slab, edge, dot);
    ghost.userData = { slab: slab, edge: edge, dot: dot };
    ghost.visible = false;
    // The next part in the kit, ringed in the tray; and the next pad to solder, ringed on the board.
    nextRing = new T.LineSegments(edges, bin.track(new T.LineBasicMaterial({ color: AMBER, toneMapped: false })));
    nextRing.visible = false; nextRing.renderOrder = 3;
    const ringGeo = bin.track(new T.RingGeometry(1.05, 1.4, 28));
    ringGeo.rotateX(-Math.PI / 2);
    padRing = new T.Mesh(ringGeo, bin.track(new T.MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 0.95, depthTest: false, toneMapped: false })));
    padRing.visible = false; padRing.renderOrder = 5;
    engine.scene.add(ghost, nextRing, padRing);
    smoke = L().fx.createSmoke(engine, 48);
    plane = new T.Plane(new T.Vector3(0, 1, 0), -top);

    rig.frame(bench.view);
    rig.controls.maxPolarAngle = 1.45;       // the bench is seen from above the mat, never from under it
    engine.resize();
    rig.preset('bench', true);
  }

  /** The guides: the footprint of the part in hand, the next part in the tray, the next pad. */
  function paintMarks() {
    if (!ghost || !model || !schema) return;
    const top = schema.pcb.t, id = model.picked(), it = id ? model.item(id) : null, now = model.step();
    ghost.visible = !!it;
    if (it) {
      const u = ghost.userData, rot = model.stateOf(it.id).rot;
      ghost.position.set(it.x, top + 0.4, it.z);
      ghost.rotation.y = (-rot * Math.PI) / 180;      // the footprint as the part is being held
      u.slab.scale.set(it.w, 0.5, it.d); u.edge.scale.set(it.w, 0.5, it.d);
      u.dot.visible = it.polar && !challenge;
      u.dot.position.set(-it.w / 2 + 0.7, 0.4, it.d / 2 - 0.7);   // lines up with the silkscreen dot when the part is the right way round
    }
    const guide = !challenge && !intro && !qcRun;
    nextRing.visible = guide && now.phase === 'pick' && !!now.item;
    if (nextRing.visible) { const slot = bench.slot(now.item.id); nextRing.position.set(slot.x, bench.trayTop + 0.5, slot.z); nextRing.scale.set(slot.w + 2.2, 0.8, slot.d + 2.2); }
    padRing.visible = guide && now.phase === 'solder' && !!now.item && !heating;
    if (padRing.visible) { const pad = now.item.pads[now.pad]; padRing.position.set(pad.x, top + 0.9, pad.z); }
  }

  /** Show the model's state in the scene: where each part belongs, finished joints. */
  function syncScene() {
    if (!engine || !model || !schema) return;
    const top = schema.pcb.t;
    for (const rec of pieces.values()) {
      const it = rec.it, s = model.stateOf(it.id);
      rec.where = s.placed ? 'board' : (model.picked() === it.id ? 'hand' : 'tray');
      rec.to = rec.where === 'board' ? boardPose(it) : (rec.where === 'hand' ? handPose(it) : trayPose(it, rec.lift));
      if (it.kind === 'header' && rec.tops) {
        rec.pins.forEach((/** @type {any} */ pin, /** @type {number} */ i) => {
          const k = it.pads.findIndex((/** @type {any} */ pad) => pad.pins[0] === pin.name);
          if (fresh.some((f) => f.mesh === rec.tops && f.index === i)) return;
          dummy.position.set(pin.x, top + 0.42, pin.z); dummy.scale.setScalar(s.placed && k >= 0 && s.soldered[k] ? 1 : 0); dummy.updateMatrix();
          rec.tops.setMatrixAt(i, dummy.matrix);
        });
        rec.tops.instanceMatrix.needsUpdate = true;
      }
    }
    for (const f of filletIndex) {
      if (fresh.some((g) => g.mesh === fillets && g.index === f.index)) continue;
      const it = model.item(f.id), s = model.stateOf(f.id), pad = it.pads[f.pad];
      dummy.position.set(pad.x, top + 0.22, pad.z);
      if (s.soldered[f.pad]) dummy.scale.set(1, 0.6, 1); else dummy.scale.set(0, 0, 0);
      dummy.updateMatrix();
      fillets.setMatrixAt(f.index, dummy.matrix);
    }
    if (fillets) fillets.instanceMatrix.needsUpdate = true;
  }

  /** Move every part toward where it belongs. A part in transit lifts clear of the tray rim and the board first. */
  function movePieces(/** @type {number} */ dt) {
    const top = /** @type {Lab.Board3DSchema} */ (schema).pcb.t, snap = still();
    let moving = 0;
    for (const rec of pieces.values()) {
      if (rec.shake > 0) rec.shake = Math.max(0, rec.shake - dt);
      if (rec.delay > 0) { rec.delay -= dt; moving++; applyPose(rec); continue; }
      const c = rec.cur, g = rec.to, dx = g.x - c.x, dz = g.z - c.z, far = Math.hypot(dx, dz);
      const turn = Math.atan2(Math.sin(g.ry - c.ry), Math.cos(g.ry - c.ry));      // the short way round
      const settled = far < 0.02 && Math.abs(g.y - c.y) < 0.02 && Math.abs(g.rx - c.rx) < 0.01 && Math.abs(turn) < 0.01;
      if (snap || settled) { c.x = g.x; c.y = g.y; c.z = g.z; c.rx = g.rx; c.ry = g.ry; applyPose(rec); continue; }
      moving++;
      const k = 1 - Math.exp(-dt * (rec.where === 'hand' ? 18 : 8));
      const goalY = rec.where !== 'hand' && far > 1.2 ? Math.max(g.y, top + CRUISE) : g.y;
      const slide = far > 1.2 && c.y < goalY - 2.5 ? k * 0.12 : k;      // rise before travelling
      c.x += dx * slide; c.z += dz * slide;
      c.y += (goalY - c.y) * Math.min(1, k * 1.7);
      c.rx += (g.rx - c.rx) * k;
      c.ry += turn * k;
      applyPose(rec);
    }
    if (intro && !moving) { intro = false; say('The kit is in the tray. Pick the ringed part to begin.'); paint(); }
  }
  /** Finish any travel at once. Used when the learner acts while parts are still flying. */
  function endIntro() {
    if (!intro) return;
    intro = false;
    for (const rec of pieces.values()) rec.delay = 0;
  }
  function startIntro() {
    if (still() || !pieces.size) { intro = false; return; }
    intro = true;
    let i = 0;
    for (const rec of pieces.values()) {
      // Start from the finished board, then fly out one by one.
      const top = /** @type {Lab.Board3DSchema} */ (schema).pcb.t;
      rec.cur = { x: rec.it.x, y: top, z: rec.it.z, rx: 0, ry: 0 };
      rec.delay = 0.55 + i++ * 0.11;
      applyPose(rec);
    }
  }

  // ---------------- actions ----------------
  /** @param {{ ok: boolean, reason: string }} result */
  function after(result) {
    say(result.reason);
    if (result.ok) qcText = '';
    syncScene(); paint(); emit();
    return result.ok;
  }
  function begin() { endIntro(); if (model && model.qcState() !== 'passed') timing = true; }
  function pick(/** @type {string | null} */ id) {
    if (!model) return;
    begin();
    hand.set = false;
    const got = model.pick(id), it = got ? model.item(got) : null;
    if (it) say('Holding the ' + it.title + '. ' + (it.polar ? 'It only fits one way round: match the dot.' : 'Turn it to lie along its footprint.') + ' Place it on the outlined footprint.');
    syncScene(); paint();
  }
  function rotate() {
    if (!model || model.rotate() === null) return;
    const it = model.item(model.picked());
    say(it.title + ' turned to ' + model.stateOf(it.id).rot + '°.');
    syncScene(); paint();
  }
  /** A drop the rules refused: the part shudders and stays in hand. @param {{ ok: boolean, reason: string }} result @param {string | null} id */
  function settle(result, id) {
    const rec = id ? pieces.get(id) : null;
    if (!result.ok && rec && !still()) rec.shake = 0.4;
    return after(result);
  }
  function place() { if (model) { begin(); const id = model.picked(); settle(model.placePicked(), id); } }
  /** @param {number} x @param {number} z */
  function dropAt(x, z) { const id = model.picked(); return settle(model.dropAt(x, z), id); }

  /** @param {string} id @param {number} pad @param {'view' | 'panel'} from */
  function startHeat(id, pad, from) {
    if (!model || heating || qcRun) return false;
    const it = model.item(id), s = it ? model.stateOf(id) : null;
    if (!it || !s || pad < 0) return false;
    if (!s.placed) { say('There is nothing on that pad yet. Place the ' + it.title + ' first.'); return false; }   // an orbit drag can start here; it is not a slip
    if (s.soldered[pad]) { say('That joint is already made.'); return false; }
    begin();
    heating = { id: id, pad: pad, t: 0, dur: HEAT_S };
    heatFrom = from;
    say('Heating the pad… hold steady.');
    paintMarks();
    return true;
  }
  function stopHeat() {
    if (!heating) return;
    heating = null;
    if (smoke) smoke.stop();
    if (glow) glow.visible = false;
    if (bench) bench.ironAway();
    if (model && message.indexOf('Heating') === 0) say('Lifted too soon. Hold the iron on the pad for about a second.');
    paintMarks();
  }
  /** A joint the model accepted swells from nothing and cools from orange to bright tin. @param {string} id @param {number} pad */
  function freshJoint(id, pad) {
    if (still() || !engine || !schema) return;
    const top = schema.pcb.t, it = model.item(id), rec = pieces.get(id), at = it.pads[pad];
    if (it.kind === 'header' && rec && rec.tops) {
      const i = rec.pins.findIndex((/** @type {any} */ pin) => pin.name === at.pins[0]);
      if (i >= 0) fresh.push({ mesh: rec.tops, index: i, x: rec.pins[i].x, y: top + 0.42, z: rec.pins[i].z, sy: 1, t: 0 });
      return;
    }
    const f = filletIndex.find((q) => q.id === id && q.pad === pad);
    if (f) fresh.push({ mesh: fillets, index: f.index, x: at.x, y: top + 0.22, z: at.z, sy: 0.6, t: 0 });
  }
  function finishHeat() {
    const h = heating;
    if (!h || !model) return;
    const result = model.solder(h.id, h.pad);
    if (result.ok) freshJoint(h.id, h.pad);
    // On a pin header the iron stays down and moves to the next pin for as long as it is held.
    const it = model.item(h.id), next = result.ok && it.kind === 'header' ? model.nextPad(h.id, h.pad) : -1;
    if (next >= 0) {
      heating = { id: h.id, pad: next, t: 0, dur: HEAT_NEXT_S };
      syncScene(); paint(); emit();
      // Said once, at the first pin, so a screen reader is not told about every joint in the row.
      if (h.dur === HEAT_S) say('Joint made. Keep holding: the iron moves along the row. ' + model.stateOf(h.id).soldered.filter((/** @type {boolean} */ q) => !q).length + ' to go.');
      return;
    }
    heating = null;
    if (smoke) smoke.stop();
    if (glow) glow.visible = false;
    if (bench) bench.ironAway();
    // The orbit controls stay off until the pointer lifts: turning them on mid-press would swing the camera.
    after(result);
  }
  function auto() {
    if (!model || challenge || qcRun) return;
    begin(); stopHeat();
    const before = /** @type {Record<string, boolean[]>} */ ({});
    for (const it of model.items) before[it.id] = model.stateOf(it.id).soldered;
    const result = model.auto();
    if (result.ok) model.item(result.id).pads.forEach((/** @type {any} */ _p, /** @type {number} */ i) => { if (!before[result.id][i]) freshJoint(result.id, i); });
    after(result);
  }
  function hint() {
    if (!model || challenge) return;
    begin();
    const now = model.step();
    say(model.hint());
    if (rig && schema && now.item && now.phase !== 'pick' && !still()) rig.focus(v3.set(now.item.x, schema.pcb.t, now.item.z), Math.max(now.item.w, now.item.d) * 1.6);
    paint();
  }
  function toggleChallenge() {
    challenge = !challenge;
    reset();
    say(challenge ? 'Challenge on: no ringed part, no hints, no auto-place. The clock starts with your first move.' : 'Challenge off. The next part is ringed in the tray again.');
    paint();
  }
  function summary() {
    const p = model.progress(), bits = [P().clock(seconds)];
    bits.push(p.mistakes + (p.mistakes === 1 ? ' slip' : ' slips'));
    if (p.hints) bits.push(p.hints + (p.hints === 1 ? ' hint' : ' hints'));
    if (p.assisted) bits.push(p.assisted + (p.assisted === 1 ? ' step done for you' : ' steps done for you'));
    return bits.join(' · ');
  }
  function runQc() {
    if (!model || qcRun) return;
    endIntro();
    const result = model.qc();
    qcText = result.checks.map((/** @type {any} */ c) => (c.ok ? '✓ ' : '✗ ') + c.label + ' (' + c.detail + ')').join('  ');
    for (const k in ledLevel) ledLevel[k] = 0;
    if (!result.ok) { qcText += '  Not ready: power stays off.'; applyLeds(); paint(); emit(); return; }
    qcText += '  Power on.';
    qcRun = { t: 0 };
    if (rig && !still()) rig.preset('bench');
    paint(); emit();
  }
  function applyLeds() {
    if (!schema || !pieces.size) return;
    for (const c of schema.components) {
      if (c.kind !== 'led') continue;
      const rec = pieces.get(c.id);
      if (rec) rec.piece.setLed(c.id, ledLevel[c.id] || 0);
    }
  }
  function reset() {
    if (!model) return;
    endIntro(); stopHeat(); qcRun = null; fresh = []; qcText = ''; seconds = 0; timing = false; hand.set = false;
    for (const k in ledLevel) ledLevel[k] = 0;
    model.reset();
    applyLeds(); syncScene();
    say('Board cleared. Every part is back in the tray.');
    paint(); emit();
  }

  // ---------------- frame ----------------
  /** Time passing in the exercise: the clock, the iron heating a pad, and the power-on sequence. Runs with or without a 3D view. */
  function advance(/** @type {number} */ dt) {
    if (timing) {
      seconds += dt;
      if (Math.floor(seconds) !== shownSecond && panel) { shownSecond = Math.floor(seconds); const el = panel.querySelector('#hudAsmTimer'); if (el) el.textContent = P().clock(seconds); }
    }
    if (heating) {
      heating.t += dt;
      if (heating.t >= heating.dur) finishHeat();
    }
    if (qcRun) {
      qcRun.t += dt;
      if (qcPower) ledLevel[qcPower] = qcRun.t > 0.3 ? 1 : 0;
      // The other LED blinks three times: on for 0.3 s, off for 0.3 s. With reduced motion it comes on and stays on.
      const phase = qcRun.t - 0.8;
      if (qcUser) ledLevel[qcUser] = phase < 0 ? 0 : (still() ? 1 : (phase < 1.8 && Math.floor(phase / 0.3) % 2 === 0 ? 1 : 0));
      applyLeds();
      if (qcRun.t > 2.8) {
        qcRun = null;
        if (qcUser) ledLevel[qcUser] = 1;
        applyLeds();
        // Only now is it a pass: the checks held and the sequence ran to the end.
        const passed = model.passQc();
        if (passed) timing = false;
        qcText = qcText.replace('  Power on.', '') + (passed ? '  QC passed: power is on and the LED responds.  ' + summary() : '  The board changed during the test. Run it again.');
        paint(); emit();
      }
    }
  }

  function onFrame(/** @type {number} */ dt) {
    rig.update(dt);
    const top = /** @type {Lab.Board3DSchema} */ (schema).pcb.t;
    advance(dt);
    movePieces(dt);
    if (heating) {
      const it = model.item(heating.id), pad = it.pads[heating.pad], k = Math.min(1, heating.t / heating.dur);
      glow.visible = true; glow.position.set(pad.x, top + 0.3, pad.z);
      glow.scale.setScalar(0.9 + k * 1.3); glow.material.opacity = 0.25 + 0.55 * k;
      bench.ironAt(pad.x, top + (it.kind === 'header' ? 0.9 : 0.4), pad.z, k);
      smoke.emitAt(pad.x, top + 1, pad.z);
    }
    if (fresh.length) {
      for (let i = fresh.length - 1; i >= 0; i--) {
        const f = fresh[i];
        f.t += dt;
        const grow = Math.min(1, f.t / 0.28), e = 1 - Math.pow(1 - grow, 3), cool = Math.min(1, f.t / COOL_S);
        dummy.position.set(f.x, f.y, f.z); dummy.scale.set(e, f.sy * e, e); dummy.updateMatrix();
        f.mesh.setMatrixAt(f.index, dummy.matrix);
        f.mesh.setColorAt(f.index, tint.setRGB(1 + 0.9 * (1 - cool), 0.55 + 0.45 * cool, 0.22 + 0.78 * cool));
        f.mesh.instanceMatrix.needsUpdate = true;
        if (f.mesh.instanceColor) f.mesh.instanceColor.needsUpdate = true;
        if (cool >= 1) fresh.splice(i, 1);
      }
    }
    smoke.update(dt);
  }

  // ---------------- input ----------------
  /** What js/hud/assembleinput.js needs: the live scene objects, and the actions a pointer or a key can ask for. */
  const input = {
    on: on, pieces: pieces, hand: hand, handPose: handPose,
    engine: () => engine, model: () => model, rig: () => rig, bench: () => bench, schema: () => schema, alive: () => alive,
    picks: () => ({ pads: padPicks, tray: trayPicks, floor: trayFloor }),
    ray: () => ({ raycaster: raycaster, ndc: ndc, v3: v3, plane: plane }),
    heat: () => (heating ? heatFrom : ''), qcRunning: () => !!qcRun,
    act: { pick: pick, rotate: rotate, place: place, dropAt: dropAt, startHeat: startHeat, stopHeat: stopHeat, hint: hint, auto: auto, toggleChallenge: toggleChallenge, runQc: runQc, reset: reset, say: say },
  };

  function toFallback(/** @type {string} */ why, /** @type {unknown} */ detail) {
    const testing = !!qcRun;
    release3d(null);
    fallback = why; intro = false;
    if (testing) qcText = qcText.replace('  Power on.', '') + '  The test was interrupted. Run it again.';
    if (root.LabDiag) root.LabDiag.log('webgl', 'The 3D assembly bench is unavailable (' + why + '). The kit list, Place, and the solder buttons still work.', detail, 'warn');
    if (!host) return;
    host.classList.add('is-fallback');
    const load = host.querySelector('#hudAsmLoading');
    if (load) load.textContent = why === 'webgl2-unavailable'
      ? 'This browser cannot draw the bench in 3D (WebGL2 is not available). You can still do the whole exercise with the kit list and the buttons in the panel.'
      : 'The 3D view could not be loaded. You can still do the whole exercise with the kit list and the buttons in the panel.';
    paint();
  }
  /**
   * Free every GPU resource the scene made. With keep set (a restored context), the engine itself
   * survives and only what was drawn with it goes. @param {any} keep
   */
  function release3d(keep) {
    const eng = engine;
    engine = null;
    heating = null; fresh = []; if (!keep) qcRun = null;
    for (const rec of pieces.values()) { try { if (eng) eng.scene.remove(rec.pivot); rec.piece.dispose(); } catch (e) { /* partly built, or lost with the context */ } }
    pieces.clear();
    if (eng) for (const m of padPicks.concat(trayPicks, [trayFloor, fillets, glow, ghost, nextRing, padRing]).filter(Boolean)) eng.scene.remove(m);
    padPicks = []; trayPicks = []; trayFloor = null; filletIndex = []; fillets = null; glow = null; ghost = null; nextRing = null; padRing = null;
    for (const part of [bare, bench, smoke]) { if (part) { try { part.dispose(); } catch (e) { /* partly built */ } } }
    bare = null; bench = null; smoke = null;
    if (bin) { bin.disposeAll(); bin = null; }
    for (const part of [materials, rig, lighting]) { if (part) { try { part.dispose(); } catch (e) { /* partly built */ } } }
    materials = null; rig = null; lighting = null;
    if (eng && !keep) { try { eng.dispose(); } catch (e) { /* partly built */ } }
    engine = keep ? eng : null;
  }
  /** Build everything drawn with the engine, and show the model's state in it. @param {boolean} unpack play the unpacking */
  function setUp(unpack) {
    const T = engine.THREE;
    raycaster = new T.Raycaster(); ndc = new T.Vector2(); v3 = new T.Vector3(); dummy = new T.Object3D(); tint = new T.Color();
    lighting = L().setupLighting(engine);
    rig = L().createCameraRig(engine);
    buildScene();
    syncScene();
    for (const rec of pieces.values()) { rec.cur = Object.assign({}, rec.to); applyPose(rec); }
    if (unpack) startIntro();
    applyLeds();
    engine.onFrame(onFrame);
  }

  const api = {
    /**
     * Start the exercise. @param {HTMLElement} view where the canvas goes
     * @param {HTMLElement} controls where the panel goes @param {Lab.BoardId} board
     */
    enter(view, controls, board) {
      api.leave();
      const s = L() && L().schema ? L().schema.get(board) : null;
      if (!s || !L().assembly || !P() || !root.HudAssembleInput) return false;
      host = view; panel = controls; schema = s; boardId = board; fallback = ''; alive = true;
      intro = false; seconds = 0; timing = false; hand.set = false;
      host.hidden = false; host.classList.remove('is-fallback');
      model = L().assembly.create(s);
      const power = s.components.find((/** @type {Lab.BoardComponent} */ c) => c.kind === 'led' && c.litWhenRunning);
      const user = s.components.find((/** @type {Lab.BoardComponent} */ c) => c.kind === 'led' && !c.litWhenRunning);
      qcPower = power ? power.id : ''; qcUser = user ? user.id : '';
      P().build(host, panel, s, model);
      say('Pick the ringed part from the tray, turn it the right way, and place it on its outlined footprint.');
      root.HudAssembleInput.wireDom(input, panel);
      paint(); emit();
      // Until the 3D frame loop runs (and for good, if it never does) a timer keeps the clock, the iron, and the final test moving.
      ticker = root.setInterval(() => { if (alive && !engine) advance(0.05); }, 50);
      const mine = ++gen;
      (async () => {
        try { await loadScript(THREE_SRC); await loadScript(ORBIT_SRC); }
        catch (e) { if (mine === gen && alive) toFallback('script-load-failed', String(e)); return; }
        if (mine !== gen || !alive || !host) return;
        try {
          engine = L().createEngine(/** @type {HTMLCanvasElement} */ (host.querySelector('#hudAsmCanvas')), {
            search: root.location.search,
            onLost: () => say('The 3D view paused because the browser reclaimed the graphics context. Your progress is kept.'),
            onRestored: () => { try { release3d(engine); setUp(false); paint(); } catch (e) { toFallback('restore-failed', String(e)); } },
          });
        } catch (e) { toFallback(String(e && /** @type {any} */ (e).message) === 'webgl2-unavailable' ? 'webgl2-unavailable' : 'engine-failed', String(e)); return; }
        try {
          setUp(true);
          root.HudAssembleInput.wire(input);
          const load = host.querySelector('#hudAsmLoading');
          if (load) (/** @type {HTMLElement} */ (load)).hidden = true;
          paint();
          engine.start();
        } catch (e) { toFallback('engine-failed', String(e)); }
      })();
      return true;
    },
    /** End the exercise and release everything it made: meshes, buffers, the WebGL context, and every listener. */
    leave() {
      gen++;
      alive = false;
      if (ticker) { root.clearInterval(ticker); ticker = 0; }
      for (const off of offs.splice(0)) { try { off(); } catch (e) { /* already removed */ } }
      release3d(null);
      if (host) { host.innerHTML = ''; host.hidden = true; host.classList.remove('is-fallback'); }
      if (panel) panel.innerHTML = '';
      host = null; panel = null; model = null; schema = null; message = ''; qcText = ''; intro = false; challenge = false; seconds = 0; timing = false;
      for (const k in ledLevel) delete ledLevel[k];
    },
    isActive: () => alive,
    /**
     * For a header: the pins whose drawn joint is not where the model's pad is, in millimetres. Empty when the view is honest.
     * @param {string} id
     */
    jointOffsets(id) {
      const rec = pieces.get(id), out = /** @type {string[]} */ ([]);
      if (!engine || !rec || !rec.tops || !model) return out;
      const T = engine.THREE, m = new T.Matrix4(), p = new T.Vector3(), s = model.stateOf(id);
      rec.pivot.updateMatrixWorld(true);
      rec.pins.forEach((/** @type {any} */ pin, /** @type {number} */ i) => {
        const k = rec.it.pads.findIndex((/** @type {any} */ pad) => pad.pins[0] === pin.name);
        rec.tops.getMatrixAt(i, m);
        const drawn = Math.abs(m.determinant()) > 1e-9;
        if (drawn !== !!s.soldered[k]) { out.push(pin.name + ': drawn ' + drawn + ', soldered ' + s.soldered[k]); return; }
        if (!drawn) return;
        p.setFromMatrixPosition(m.premultiply(rec.tops.matrixWorld));
        const off = Math.hypot(p.x - rec.it.pads[k].x, p.z - rec.it.pads[k].z);
        if (off > 0.2) out.push(pin.name + ': ' + off.toFixed(1) + ' mm off');
      });
      return out;
    },
    /** Skip the unpacking. */
    skipIntro() { endIntro(); },
    /** @param {number} x @param {number} y @param {number} z */
    screenOf(x, y, z) {
      if (!engine) return null;
      engine.camera.updateMatrixWorld();
      v3.set(x, y, z).project(engine.camera);
      const r = engine.canvas.getBoundingClientRect();
      return { x: r.left + (v3.x * 0.5 + 0.5) * r.width, y: r.top + (-v3.y * 0.5 + 0.5) * r.height };
    },
    /** Where a pad is on screen. @param {string} id @param {number} pad */
    screenOfPad(id, pad) {
      const it = model ? model.item(id) : null;
      return it && schema && it.pads[pad] ? api.screenOf(it.pads[pad].x, schema.pcb.t + 0.3, it.pads[pad].z) : null;
    },
    /** Where a part's footprint is on screen. @param {string} id */
    screenOfItem(id) {
      const it = model ? model.item(id) : null;
      return it && schema ? api.screenOf(it.x, schema.pcb.t, it.z) : null;
    },
    /** Where a part's place in the tray is on screen. @param {string} id */
    screenOfSlot(id) {
      const slot = bench ? bench.slot(id) : null;
      return slot ? api.screenOf(slot.x, bench.trayTop + 1, slot.z) : null;
    },
    sample() {
      if (!engine || engine.isLost()) return { ok: false, filled: 0, total: 0 };
      engine.renderOnce();
      const gl = engine.renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      const px = new Uint8Array(w * h * 4), n = 48;
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let filled = 0;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (px[(Math.floor((j + 0.5) * h / n) * w + Math.floor((i + 0.5) * w / n)) * 4 + 3] > 8) filled++;
      return { ok: true, filled: filled, total: n * n };
    },
    state() {
      const leds = Object.assign({}, ledLevel), now = model ? model.step() : null;
      /** @type {Record<string, string>} */ const where = {};
      let moving = 0;
      for (const [id, rec] of pieces) {
        where[id] = rec.where;
        if (rec.delay > 0 || Math.hypot(rec.to.x - rec.cur.x, rec.to.y - rec.cur.y, rec.to.z - rec.cur.z) > 0.05) moving++;
      }
      return {
        active: alive, ready: !!(engine && bare && bench), fallback: fallback, board: boardId,
        progress: model ? model.progress() : null, picked: model ? model.picked() : null,
        rot: model && model.picked() ? model.stateOf(model.picked()).rot : null,
        step: now ? { index: now.index, total: now.total, phase: now.phase, id: now.item ? now.item.id : null, pad: now.pad } : null,
        placedIds: model ? model.items.filter((/** @type {any} */ it) => model.stateOf(it.id).placed).map((/** @type {any} */ it) => it.id) : [],
        intro: intro, challenge: challenge, seconds: seconds, timing: timing, where: where, moving: moving,
        ring: !!(nextRing && nextRing.visible), padRing: !!(padRing && padRing.visible),
        qc: model ? model.qcState() : 'locked', qcRunning: !!qcRun, heating: heating ? { id: heating.id, pad: heating.pad } : null,
        glow: !!(glow && glow.visible), iron: !!(bench && bench.ironShown()), smoke: smoke ? smoke.live() : 0, growing: fresh.length, leds: leds,
        listeners: offs.length, pieces: pieces.size, ticking: !!ticker && !engine, stats: engine ? engine.stats() : null, message: message,
      };
    },
  };
  root.HudAssemble = api;
})(typeof window !== 'undefined' ? window : globalThis);
