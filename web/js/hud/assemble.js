/* Assemble and Solder (?ui=6#quiz, second exercise). A bare board, a tray of parts, and a
 * soldering iron. Lab3D.assembly holds the rules; this file draws what the rules accepted and
 * nothing else. It owns its own WebGL context, made on enter() and released on leave().
 * This is an assembly exercise: it runs no firmware, and the page says so. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const doc = /** @type {Document} */ (root.document);
  const THREE_SRC = 'vendor/three.min.js?v=2', ORBIT_SRC = 'vendor/OrbitControls.js?v=1';
  const HEAT_S = 0.8;                 // seconds of heat that make a joint
  const AMBER = 0xf59e0b, CYAN = 0x00f0ff;
  const esc = (/** @type {unknown} */ s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => (/** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }))[c]);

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

  /** @type {HTMLElement | null} */ let host = null;      // #hudAssemble: canvas and tray
  /** @type {HTMLElement | null} */ let panel = null;     // the controls, inside the quiz panel
  /** @type {any} */ let engine = null;
  /** @type {any} */ let lighting = null;
  /** @type {any} */ let materials = null;
  /** @type {any} */ let rig = null;
  /** @type {any} */ let smoke = null;
  /** @type {any} */ let bare = null;
  /** @type {any} */ let model = null;
  /** @type {Lab.Board3DSchema | null} */ let schema = null;
  /** @type {Map<string, { piece: any, tops: any, pins: any[] }>} */ const pieces = new Map();
  /** @type {any[]} */ let padPicks = [];
  /** @type {any} */ let fillets = null;
  /** @type {{ id: string, pad: number, index: number }[]} */ let filletIndex = [];
  /** @type {any} */ let glow = null;
  /** @type {any} */ let iron = null;
  /** @type {any} */ let ghost = null;
  /** @type {any} */ let bin = null;
  /** @type {any} */ let raycaster = null;
  /** @type {any} */ let ndc = null;
  /** @type {any} */ let v3 = null;
  /** @type {any} */ let dummy = null;
  /** @type {any} */ let plane = null;
  /** @type {{ id: string, pad: number, t: number } | null} */ let heating = null;
  /** @type {{ id: string, index: number, t: number }[]} */ let growing = [];
  /** @type {{ t: number, blinks: number } | null} */ let qcRun = null;
  /** @type {Record<string, number>} */ const ledLevel = {};
  /** @type {(() => void)[]} */ const offs = [];
  let gen = 0, alive = false, fallback = '', boardId = /** @type {Lab.BoardId} */ ('esp32'), dragging = false, message = '', qcText = '';
  /** Where the iron is being held from. Letting go in the panel must not lift an iron held in the 3D view, and the other way round. */
  let heatFrom = '';
  /** The LEDs the final test drives, found once per board. */
  let qcPower = '', qcUser = '';
  /** A timer that keeps the exercise moving when there is no 3D frame loop. */
  let ticker = 0, downOnCanvas = false;

  const L = () => root.Lab3D;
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

  // ---------------- controls and tray (DOM) ----------------
  function paint() {
    if (!model || !panel || !host) return;
    const p = model.progress(), picked = model.picked(), state = model.qcState();
    (/** @type {HTMLElement} */ (panel.querySelector('#hudAsmProgress'))).textContent =
      'Placed ' + p.placed + ' of ' + p.parts + ' · Soldered ' + p.soldered + ' of ' + p.pads + (p.mistakes ? ' · ' + p.mistakes + (p.mistakes === 1 ? ' slip' : ' slips') : '');
    const it = picked ? model.item(picked) : null;
    (/** @type {HTMLElement} */ (panel.querySelector('#hudAsmPicked'))).textContent = it
      ? 'Holding: ' + it.title + ', turned ' + model.stateOf(it.id).rot + '°.' + (it.polar ? ' It only fits one way round.' : '')
      : 'Nothing in hand. Pick a part from the tray.';
    for (const id of ['hudAsmRotate', 'hudAsmPlace']) (/** @type {HTMLButtonElement} */ (panel.querySelector('#' + id))).disabled = !picked;
    (/** @type {HTMLButtonElement} */ (panel.querySelector('#hudAsmRest'))).disabled = p.soldered === p.pads || !model.items.some((/** @type {any} */ q) => { const s = model.stateOf(q.id); return s.placed && s.soldered.some((/** @type {boolean} */ d) => !d); });
    const qc = /** @type {HTMLButtonElement} */ (panel.querySelector('#hudAsmQc'));
    qc.disabled = state === 'locked' || !!qcRun;
    qc.textContent = qcRun ? 'Testing\u2026' : (state === 'passed' ? 'QC passed. Run it again' : 'Power On QC');
    (/** @type {HTMLElement} */ (panel.querySelector('#hudAsmQcText'))).textContent = qcText;

    // Tray: one button per part still to place.
    const tray = /** @type {HTMLElement} */ (host.querySelector('#hudTray'));
    tray.querySelectorAll('[data-item]').forEach((el) => {
      const b = /** @type {HTMLButtonElement} */ (el), id = String(b.dataset.item), s = model.stateOf(id);
      b.disabled = s.placed;
      b.setAttribute('aria-pressed', String(picked === id));
      const tag = /** @type {HTMLElement} */ (b.querySelector('.hud-tray-state'));
      tag.textContent = s.placed ? (s.soldered.every(Boolean) ? 'soldered' : 'placed') : (picked === id ? 'in hand' : '');
    });
    // Pads: one hold-to-solder button per pad of every placed part.
    const pads = /** @type {HTMLElement} */ (panel.querySelector('#hudAsmPads'));
    const want = model.items.filter((/** @type {any} */ q) => model.stateOf(q.id).placed).map((/** @type {any} */ q) => q.id + ':' + model.stateOf(q.id).soldered.join('')).join('|');
    if (pads.dataset.sig !== want) {
      pads.dataset.sig = want;
      const focusKey = doc.activeElement && (/** @type {HTMLElement} */ (doc.activeElement)).dataset ? (/** @type {HTMLElement} */ (doc.activeElement)).dataset.pad : '';
      let html = '';
      for (const q of model.items) {
        const s = model.stateOf(q.id);
        if (!s.placed) continue;
        q.pads.forEach((/** @type {any} */ pad, /** @type {number} */ i) => {
          const done = s.soldered[i], what = q.title + ', ' + (q.kind === 'header' ? 'pins ' + pad.pins[0].replace(/\.\d+$/, '') + ' to ' + pad.pins[pad.pins.length - 1].replace(/\.\d+$/, '') : 'pad ' + (i + 1) + ' of ' + q.pads.length);
          html += '<li><button type="button" class="hud-chip hud-pad" data-pad="' + esc(q.id) + ':' + i + '"' + (done ? ' disabled' : '') +
            ' aria-label="' + esc(done ? 'Soldered: ' + what : 'Hold to solder: ' + what) + '">' + esc(what) + (done ? ' ✓' : '') + '</button></li>';
        });
      }
      pads.innerHTML = html || '<li class="hud-asm-none">Place a part to see its pads here.</li>';
      if (focusKey) {
        const live = /** @type {HTMLButtonElement[]} */ (Array.from(pads.querySelectorAll('button:not([disabled])')));
        const again = live.find((b) => b.dataset.pad === focusKey) || live[0];
        if (again) again.focus();
      }
    }
    paintGhost();
  }

  function buildDom() {
    if (!host || !panel || !schema || !model) return;
    host.innerHTML =
      '<canvas id="hudAsmCanvas" tabindex="0" role="application" aria-label="3D view of the bare ' + esc(schema.title) + ' board. Arrow keys orbit, plus and minus zoom. Every action here is also a button: the part tray below, and Rotate, Place, and the pad list in the panel."></canvas>' +
      '<p id="hudAsmLoading" class="hud-loading">Loading the bare board…</p>' +
      '<div id="hudTray" class="hud-panel hud-tray" role="toolbar" aria-label="Component tray">' +
        model.items.map((/** @type {any} */ it) => '<button type="button" class="hud-tray-item" data-item="' + esc(it.id) + '" aria-pressed="false">' +
          '<span class="hud-tray-thumb" aria-hidden="true"></span><span class="hud-tray-name">' + esc(it.title) + '</span><span class="hud-tray-state"></span></button>').join('') +
      '</div>';
    panel.innerHTML =
      '<p id="hudAsmProgress" class="hud-quiz-meta"></p>' +
      '<p id="hudAsmPicked"></p>' +
      '<div class="hud-stim-actions">' +
        '<button type="button" class="hud-chip" id="hudAsmRotate" aria-keyshortcuts="R">Rotate</button>' +
        '<button type="button" class="hud-chip" id="hudAsmPlace">Place on footprint</button>' +
      '</div>' +
      '<p id="hudAsmSay" class="hud-quiz-feedback" role="status" aria-live="polite"></p>' +
      '<h4>Pads</h4><p class="hud-quiz-note">Hold the iron on a pad for about a second: press and hold in the 3D view, or hold Enter or Space on a pad below.</p>' +
      '<ul id="hudAsmPads" class="hud-asm-pads"></ul>' +
      '<div class="hud-stim-actions">' +
        '<button type="button" class="hud-chip" id="hudAsmRest">Solder the rest for me</button>' +
        '<button type="button" class="hud-chip" id="hudAsmQc" disabled>Power On QC</button>' +
        '<button type="button" class="hud-chip" id="hudAsmReset">Start over</button>' +
      '</div>' +
      '<p id="hudAsmQcText" class="hud-quiz-feedback" role="status" aria-live="polite"></p>' +
      '<p class="hud-quiz-note">This is an assembly exercise. Power On QC is a scripted check of your work; it does not run firmware.</p>';
    say('Pick a part from the tray, turn it the right way, and place it on its outlined footprint.');
  }

  // ---------------- 3D pieces ----------------
  /** Draw one part by itself and return a small picture of it for the tray. */
  function thumbnail(/** @type {any} */ group) {
    const T = engine.THREE, size = 96;
    const target = new T.WebGLRenderTarget(size, size);
    const scene = new T.Scene(), cam = new T.PerspectiveCamera(30, 1, 0.1, 500);
    scene.add(new T.HemisphereLight(0xffffff, 0x1b2230, 1.1));
    const key = new T.DirectionalLight(0xffffff, 0.9);
    key.position.set(-20, 40, 30);
    scene.add(key);
    const parent = group.parent, was = group.visible, r = engine.renderer, old = r.getRenderTarget();
    let url = '';
    try {
      scene.add(group); group.visible = true;
      // Frame only what is drawn: a piece also carries hidden selection marks at the origin.
      const box = new T.Box3(), one = new T.Box3(), inst = new T.Matrix4();
      group.updateMatrixWorld(true);
      group.traverse((/** @type {any} */ o) => {
        if (!o.isMesh || !o.visible || (o.material && o.material.visible === false) || !o.geometry) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        if (o.isInstancedMesh) {
          // Each copy has its own placement; a zero-sized copy (an unsoldered joint) is skipped.
          for (let i = 0; i < o.count; i++) {
            o.getMatrixAt(i, inst);
            if (Math.abs(inst.determinant()) < 1e-9) continue;
            box.union(one.copy(o.geometry.boundingBox).applyMatrix4(inst.premultiply(o.matrixWorld)));
          }
          return;
        }
        box.union(one.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
      });
      if (!box.isEmpty()) {
        const sphere = box.getBoundingSphere(new T.Sphere()), dist = (sphere.radius / Math.sin((15 * Math.PI) / 180)) * 1.08;
        cam.position.copy(sphere.center).add(v3.set(-0.5, 0.75, 0.85).normalize().multiplyScalar(dist));
        cam.lookAt(sphere.center);
        r.setRenderTarget(target); r.setClearColor(0x000000, 0); r.clear(); r.render(scene, cam);
        const px = new Uint8Array(size * size * 4);
        r.readRenderTargetPixels(target, 0, 0, size, size, px);
        const cv = doc.createElement('canvas');
        cv.width = cv.height = size;
        const g = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d')), img = g.createImageData(size, size);
        for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);   // GL rows run bottom-up
        g.putImageData(img, 0, 0);
        url = cv.toDataURL('image/png');
      }
    } finally {
      // Whatever happened, the part goes back where it was and the picture's buffers are freed.
      r.setRenderTarget(old);
      if (parent) parent.add(group); else scene.remove(group);
      group.visible = was;
      target.dispose();
    }
    return url;
  }

  function buildScene() {
    const T = engine.THREE, s = /** @type {Lab.Board3DSchema} */ (schema);
    bin = L().createDisposer();
    materials = L().createMaterials(engine, lighting.envIntensity);
    const ctx = { engine: engine, materials: materials };
    const top = s.pcb.t;
    const partPads = model.items.filter((/** @type {any} */ it) => it.kind !== 'header').reduce((/** @type {any[]} */ a, /** @type {any} */ it) => a.concat(it.pads), []);
    bare = L().buildBoard(s, ctx, { headers: false, only: [], bare: true, pads: partPads });
    engine.scene.add(bare.group);
    // With pin headers fitted, whatever the stock board ships with.
    const fitted = Object.assign({}, s, { pcb: Object.assign({}, s.pcb, { headerPins: true }) });

    const hidden = bin.track(new T.MeshBasicMaterial({ visible: false }));
    const unit = bin.track(new T.BoxGeometry(1, 1, 1));
    padPicks = []; filletIndex = [];
    let n = 0;
    for (const it of model.items) {
      /** @type {any} */ let piece;
      /** @type {any} */ let tops = null;
      /** @type {any[]} */ let pins = [];
      if (it.kind === 'header') {
        const row = it.id.replace(/^header-/, '');
        piece = L().buildBoard(fitted, ctx, { pcb: false, headers: true, rows: [row], only: [] });
        tops = piece.pinTops; pins = piece.pins;
        // Pins go in bare. Each joint appears only when its run has been soldered.
        dummy.scale.set(0, 0, 0); dummy.position.set(0, 0, 0); dummy.updateMatrix();
        for (let i = 0; i < pins.length; i++) tops.setMatrixAt(i, dummy.matrix);
        tops.instanceMatrix.needsUpdate = true;
      } else {
        piece = L().buildBoard(s, ctx, { pcb: false, headers: false, only: [it.id] });
      }
      piece.group.visible = false;
      engine.scene.add(piece.group);
      pieces.set(it.id, { piece: piece, tops: tops, pins: pins });
      it.pads.forEach((/** @type {any} */ pad, /** @type {number} */ i) => {
        const pick = new T.Mesh(unit, hidden);
        if (it.kind === 'header') { pick.scale.set(pad.pins.length * 2.54, 1.2, 2.6); }
        else { pick.scale.set(2.6, 1.2, 2.6); filletIndex.push({ id: it.id, pad: i, index: n++ }); }
        pick.position.set(pad.x, top + 0.5, pad.z);
        pick.userData.pad = { id: it.id, pad: i };
        engine.scene.add(pick);
        padPicks.push(pick);
      });
    }
    // Solder joints on part pads: one instanced mesh, every joint starting at zero size.
    const blob = bin.track(new T.SphereGeometry(0.62, 12, 8));
    fillets = new T.InstancedMesh(blob, materials.get('tin'), Math.max(1, filletIndex.length));
    dummy.scale.set(0, 0, 0); dummy.updateMatrix();
    for (let i = 0; i < filletIndex.length; i++) fillets.setMatrixAt(i, dummy.matrix);
    fillets.instanceMatrix.needsUpdate = true;
    fillets.frustumCulled = false;
    engine.scene.add(fillets);
    bin.track(fillets);

    glow = new T.Mesh(bin.track(new T.SphereGeometry(1, 16, 12)), bin.track(new T.MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })));
    glow.visible = false; glow.renderOrder = 4;
    const tipGeo = bin.track(new T.ConeGeometry(0.7, 9, 12));
    tipGeo.rotateX(Math.PI); tipGeo.translate(0, 4.5, 0);          // point down, with the point at the origin
    iron = new T.Mesh(tipGeo, bin.track(new T.MeshStandardMaterial({ color: 0x8b9199, metalness: 0.8, roughness: 0.4, emissive: AMBER, emissiveIntensity: 0 })));
    iron.rotation.z = -0.5; iron.visible = false;
    engine.scene.add(glow, iron);

    const ghostMat = bin.track(new T.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.22, depthWrite: false, toneMapped: false }));
    ghost = new T.Group();
    const slab = new T.Mesh(unit, ghostMat);
    const edge = new T.LineSegments(bin.track(new T.EdgesGeometry(unit)), bin.track(new T.LineBasicMaterial({ color: CYAN, toneMapped: false })));
    const dot = new T.Mesh(bin.track(new T.SphereGeometry(0.45, 10, 8)), bin.track(new T.MeshBasicMaterial({ color: CYAN, toneMapped: false })));
    ghost.add(slab, edge, dot);
    ghost.userData = { slab: slab, edge: edge, dot: dot };
    ghost.visible = false;
    engine.scene.add(ghost);
    smoke = L().fx.createSmoke(engine, 48);
    plane = new T.Plane(new T.Vector3(0, 1, 0), -top);

    rig.frame(bare.bounds);
    engine.resize();
    rig.preset('hero', true);
  }

  function paintGhost() {
    if (!ghost || !model || !schema) return;
    const id = model.picked(), it = id ? model.item(id) : null;
    ghost.visible = !!it;
    if (!it) return;
    const u = ghost.userData, rot = model.stateOf(it.id).rot;
    ghost.position.set(it.x, schema.pcb.t + 0.4, it.z);
    ghost.rotation.y = (-rot * Math.PI) / 180;      // the footprint as the part is being held
    u.slab.scale.set(it.w, 0.5, it.d); u.edge.scale.set(it.w, 0.5, it.d);
    u.dot.visible = it.polar;
    u.dot.position.set(-it.w / 2 + 0.7, 0.4, it.d / 2 - 0.7);   // lines up with the silkscreen dot when the part is the right way round
  }

  /** Show the model's state in the scene: placed parts, finished joints, LEDs. */
  function syncScene() {
    if (!engine || !model) return;
    for (const it of model.items) {
      const rec = pieces.get(it.id), s = model.stateOf(it.id);
      if (!rec) continue;
      rec.piece.group.visible = s.placed;
      if (it.kind === 'header' && rec.tops) {
        const y = /** @type {Lab.Board3DSchema} */ (schema).pcb.t + 0.42;
        rec.pins.forEach((/** @type {any} */ pin, /** @type {number} */ i) => {
          const run = it.pads.findIndex((/** @type {any} */ pad) => pad.pins.indexOf(pin.name) >= 0);
          const done = s.placed && run >= 0 && s.soldered[run];
          dummy.position.set(pin.x, y, pin.z); dummy.scale.setScalar(done ? 1 : 0); dummy.updateMatrix();
          rec.tops.setMatrixAt(i, dummy.matrix);
        });
        rec.tops.instanceMatrix.needsUpdate = true;
      }
    }
    for (const f of filletIndex) {
      const it = model.item(f.id), s = model.stateOf(f.id), pad = it.pads[f.pad];
      const growingNow = growing.some((g) => g.index === f.index);
      if (growingNow) continue;
      dummy.position.set(pad.x, /** @type {Lab.Board3DSchema} */ (schema).pcb.t + 0.22, pad.z);
      if (s.soldered[f.pad]) dummy.scale.set(1, 0.6, 1); else dummy.scale.set(0, 0, 0);
      dummy.updateMatrix();
      fillets.setMatrixAt(f.index, dummy.matrix);
    }
    if (fillets) fillets.instanceMatrix.needsUpdate = true;
  }

  // ---------------- actions ----------------
  /** @param {{ ok: boolean, reason: string }} result */
  function after(result) {
    say(result.reason);
    if (result.ok) { qcText = ''; syncScene(); }
    paint(); emit();
    return result.ok;
  }
  function pick(/** @type {string | null} */ id) {
    if (!model) return;
    const got = model.pick(id), it = got ? model.item(got) : null;
    if (it) say('Holding the ' + it.title + '. ' + (it.polar ? 'It only fits one way round: match the dot.' : 'Turn it to lie along its footprint.') + ' Place it on the outlined footprint.');
    paint();
  }
  function rotate() { if (model && model.rotate() !== null) { const it = model.item(model.picked()); say(it.title + ' turned to ' + model.stateOf(it.id).rot + '°.'); paint(); } }
  function place() { if (model) after(model.placePicked()); }

  /** @param {string} id @param {number} pad @param {'view' | 'panel'} from */
  function startHeat(id, pad, from) {
    if (!model || heating || qcRun) return false;
    const it = model.item(id), s = it ? model.stateOf(id) : null;
    if (!it || !s) return false;
    if (!s.placed) { say('There is nothing on that pad yet. Place the ' + it.title + ' first.'); return false; }   // an orbit drag can start here; it is not a slip
    if (s.soldered[pad]) { say('That joint is already made.'); return false; }
    heating = { id: id, pad: pad, t: 0 };
    heatFrom = from;
    say('Heating the pad… hold steady.');
    return true;
  }
  function stopHeat() {
    if (!heating) return;
    heating = null;
    if (smoke) smoke.stop();
    if (glow) glow.visible = false;
    if (iron) iron.visible = false;
    if (model && message.indexOf('Heating') === 0) say('Lifted too soon. Hold the iron on the pad for about a second.');
  }
  function finishHeat() {
    const h = heating;
    if (!h || !model) return;
    heating = null;
    if (smoke) smoke.stop();
    if (iron) iron.visible = false;
    if (rig) rig.controls.enabled = true;
    const result = model.solder(h.id, h.pad);
    if (result.ok) {
      const f = filletIndex.find((q) => q.id === h.id && q.pad === h.pad);
      if (f && !still()) growing.push({ id: h.id, index: f.index, t: 0 });
    }
    after(result);
  }
  function solderRest() {
    if (!model) return;
    stopHeat();
    const n = model.solderRest();
    after({ ok: n > 0, reason: n ? n + (n === 1 ? ' joint' : ' joints') + ' soldered for you.' : 'There is nothing left to solder on the parts that are placed.' });
  }
  function runQc() {
    if (!model || qcRun) return;
    const result = model.qc();
    qcText = result.checks.map((/** @type {any} */ c) => (c.ok ? '✓ ' : '✗ ') + c.label + ' (' + c.detail + ')').join('  ');
    for (const k in ledLevel) ledLevel[k] = 0;
    if (!result.ok) { qcText += '  Not ready: power stays off.'; applyLeds(); paint(); emit(); return; }
    qcText += '  Power on.';
    qcRun = { t: 0, blinks: 0 };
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
    stopHeat(); qcRun = null; growing = []; qcText = '';
    for (const k in ledLevel) ledLevel[k] = 0;
    model.reset();
    applyLeds(); syncScene();
    const pads = panel ? /** @type {HTMLElement | null} */ (panel.querySelector('#hudAsmPads')) : null;
    if (pads) pads.dataset.sig = '';
    say('Board cleared. Pick a part from the tray.');
    paint(); emit();
  }

  // ---------------- frame ----------------
  /** Time passing in the exercise: the iron heating a pad, and the power-on sequence. Runs with or without a 3D view. */
  function advance(/** @type {number} */ dt) {
    if (heating) {
      heating.t += dt;
      if (heating.t >= HEAT_S) { if (glow) glow.visible = false; finishHeat(); }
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
        qcText = qcText.replace('  Power on.', '') + (passed ? '  QC passed: power is on and the LED responds.' : '  The board changed during the test. Run it again.');
        paint(); emit();
      }
    }
  }

  function onFrame(/** @type {number} */ dt) {
    rig.update(dt);
    const top = /** @type {Lab.Board3DSchema} */ (schema).pcb.t;
    advance(dt);
    if (heating) {
      const it = model.item(heating.id), pad = it.pads[heating.pad], k = Math.min(1, heating.t / HEAT_S);
      glow.visible = true; glow.position.set(pad.x, top + 0.3, pad.z);
      glow.scale.setScalar(0.9 + k * 1.3); glow.material.opacity = 0.25 + 0.55 * k;
      iron.visible = true; iron.position.set(pad.x, top + 0.4, pad.z); iron.material.emissiveIntensity = 0.3 + 1.2 * k;
      smoke.emitAt(pad.x, top + 1, pad.z);
    }
    if (growing.length) {
      for (let i = growing.length - 1; i >= 0; i--) {
        const g = growing[i];
        g.t += dt;
        const f = filletIndex[g.index], pad = model.item(f.id).pads[f.pad], k = Math.min(1, g.t / 0.28), e = 1 - Math.pow(1 - k, 3);
        dummy.position.set(pad.x, top + 0.22, pad.z); dummy.scale.set(e, 0.6 * e, e); dummy.updateMatrix();
        fillets.setMatrixAt(f.index, dummy.matrix);
        if (k >= 1) growing.splice(i, 1);
      }
      fillets.instanceMatrix.needsUpdate = true;
    }
    smoke.update(dt);
  }

  // ---------------- pointer ----------------
  function padAt(/** @type {PointerEvent} */ e) {
    const r = engine.canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, engine.camera);
    const hits = raycaster.intersectObjects(padPicks, false);
    if (!hits.length) return null;
    // Pads sit close together, so the ray can cross more than one hit area. A pad that is waiting for solder wins.
    for (const hit of hits) {
      const pad = hit.object.userData.pad, s = model.stateOf(pad.id);
      if (s && s.placed && !s.soldered[pad.pad]) return pad;
    }
    return hits[0].object.userData.pad;
  }
  function boardPoint(/** @type {PointerEvent} */ e) {
    const r = engine.canvas.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return null;
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, engine.camera);
    return raycaster.ray.intersectPlane(plane, v3) ? { x: v3.x, z: v3.z } : null;
  }
  function wire() {
    const canvas = engine.canvas;
    let downX = 0, downY = 0;
    on(canvas, 'pointerdown', (/** @type {PointerEvent} */ e) => {
      downX = e.clientX; downY = e.clientY; downOnCanvas = true;
      if (e.button !== 0 || model.picked()) return;
      const pad = padAt(e);
      if (pad && startHeat(pad.id, pad.pad, 'view')) { rig.controls.enabled = false; e.preventDefault(); }
    });
    const lift = (/** @type {PointerEvent} */ e) => {
      if (heating) { stopHeat(); rig.controls.enabled = true; return; }
      rig.controls.enabled = true;
      const pressedHere = downOnCanvas;
      downOnCanvas = false;
      // Click-to-place is a press and release on the board. The end of a drag from the tray is handled by the tray.
      if (!pressedHere || e.type !== 'pointerup' || e.button !== 0 || !model.picked() || Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;
      const at = boardPoint(e);
      if (at) after(model.dropAt(at.x, at.z));      // click-to-place
    };
    on(canvas, 'pointerup', lift);
    on(canvas, 'pointercancel', lift);
    on(canvas, 'pointerleave', (/** @type {PointerEvent} */ e) => { if (heating) lift(e); });
    on(canvas, 'keydown', (/** @type {KeyboardEvent} */ e) => {
      const step = 0.12;
      if (e.key === 'ArrowLeft') rig.nudge(-step, 0, 1);
      else if (e.key === 'ArrowRight') rig.nudge(step, 0, 1);
      else if (e.key === 'ArrowUp') rig.nudge(0, -step, 1);
      else if (e.key === 'ArrowDown') rig.nudge(0, step, 1);
      else if (e.key === '+' || e.key === '=') rig.nudge(0, 0, 0.88);
      else if (e.key === '-' || e.key === '_') rig.nudge(0, 0, 1.14);
      else if (e.key === 'Home') rig.preset('hero');
      else return;
      e.preventDefault(); e.stopPropagation();
    });
  }
  function wireDom() {
    const h = /** @type {HTMLElement} */ (host), p = /** @type {HTMLElement} */ (panel);
    // Tray: click picks; press and drag carries the part to the board.
    on(h, 'pointerdown', (/** @type {PointerEvent} */ e) => {
      const b = /** @type {HTMLElement | null} */ ((/** @type {HTMLElement} */ (e.target)).closest ? (/** @type {HTMLElement} */ (e.target)).closest('[data-item]') : null);
      if (!b || e.button !== 0 || (/** @type {HTMLButtonElement} */ (b)).disabled) return;
      pick(String(b.dataset.item));
      dragging = true;
    });
    on(root, 'pointercancel', () => { dragging = false; });
    on(root, 'pointerup', (/** @type {PointerEvent} */ e) => {
      if (!dragging) return;
      dragging = false;
      // A drop counts only when it is let go over the board itself. Over the tray, the panel, or anywhere else, the part stays in hand.
      if (!engine || !model || !model.picked() || e.target !== engine.canvas) return;
      const at = boardPoint(e);
      if (at) after(model.dropAt(at.x, at.z));
    });
    on(h, 'click', (/** @type {MouseEvent} */ e) => {
      const b = /** @type {HTMLElement | null} */ ((/** @type {HTMLElement} */ (e.target)).closest ? (/** @type {HTMLElement} */ (e.target)).closest('[data-item]') : null);
      if (b && e.detail === 0) pick(model.picked() === b.dataset.item ? null : String(b.dataset.item));   // keyboard activation
    });
    on(p, 'click', (/** @type {MouseEvent} */ e) => {
      const t = /** @type {HTMLElement} */ (e.target);
      if (!t.closest) return;
      if (t.closest('#hudAsmRotate')) rotate();
      else if (t.closest('#hudAsmPlace')) place();
      else if (t.closest('#hudAsmRest')) solderRest();
      else if (t.closest('#hudAsmQc')) runQc();
      else if (t.closest('#hudAsmReset')) reset();
    });
    // Pads: hold with the pointer, or hold Enter or Space.
    const padOf = (/** @type {Event} */ e) => { const b = /** @type {HTMLElement | null} */ ((/** @type {HTMLElement} */ (e.target)).closest ? (/** @type {HTMLElement} */ (e.target)).closest('[data-pad]') : null); if (!b) return null; const [id, i] = String(b.dataset.pad).split(':'); return { id: id, pad: +i }; };
    const liftPanel = () => { if (heatFrom === 'panel') stopHeat(); };
    on(p, 'pointerdown', (/** @type {PointerEvent} */ e) => { const pad = padOf(e); if (pad && e.button === 0) startHeat(pad.id, pad.pad, 'panel'); });
    on(p, 'pointerup', liftPanel);
    on(p, 'pointerleave', liftPanel);
    on(p, 'pointercancel', liftPanel);
    on(p, 'keydown', (/** @type {KeyboardEvent} */ e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const pad = padOf(e);
      if (!pad) return;
      e.preventDefault();
      if (!e.repeat) startHeat(pad.id, pad.pad, 'panel');
    });
    on(p, 'keyup', (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Enter' || e.key === ' ') liftPanel(); });
    on(p, 'focusout', liftPanel);
    on(doc, 'keydown', (/** @type {KeyboardEvent} */ e) => {
      if (!alive || !model || !model.picked() || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = /** @type {HTMLElement} */ (e.target);
      if (e.defaultPrevented || (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName || ''))) return;
      // A dialog (sign-in, the command palette) or an editable field owns its own keys, Escape above all.
      if (t && t.closest && t.closest('[role="dialog"],[aria-modal="true"],.modal,[contenteditable]:not([contenteditable="false"])')) return;
      if (doc.querySelector('.modal:not([hidden]),[aria-modal="true"]:not([hidden])')) return;
      if (e.key === 'r' || e.key === 'R') { rotate(); e.preventDefault(); e.stopPropagation(); }
      else if (e.key === 'Escape') { pick(null); say('Put back in the tray.'); e.stopPropagation(); }
    }, true);
  }

  function toFallback(/** @type {string} */ why, /** @type {unknown} */ detail) {
    release3d();
    fallback = why;
    // No frame loop without a 3D view, so a timer keeps the iron and the final test moving.
    if (!ticker && alive) ticker = root.setInterval(() => { if (alive && !engine) advance(0.05); }, 50);
    if (root.LabDiag) root.LabDiag.log('webgl', 'The 3D assembly view is unavailable (' + why + '). The tray, Place, and pad buttons still work.', detail, 'warn');
    if (!host) return;
    host.classList.add('is-fallback');
    const load = host.querySelector('#hudAsmLoading');
    if (load) load.textContent = why === 'webgl2-unavailable'
      ? 'This browser cannot draw the board in 3D (WebGL2 is not available). You can still do the whole exercise with the tray and the buttons in the panel.'
      : 'The 3D view could not be loaded. You can still do the whole exercise with the tray and the buttons in the panel.';
  }
  /** Free every GPU resource and stop the frame loop. */
  function release3d() {
    heating = null; growing = []; qcRun = null;
    for (const rec of pieces.values()) { try { rec.piece.dispose(); } catch (e) { /* partly built */ } }
    pieces.clear();
    if (engine) for (const m of padPicks.concat([fillets, glow, iron, ghost]).filter(Boolean)) engine.scene.remove(m);
    padPicks = []; filletIndex = []; fillets = null; glow = null; iron = null; ghost = null;
    if (bare) { try { bare.dispose(); } catch (e) { /* partly built */ } bare = null; }
    if (smoke) { try { smoke.dispose(); } catch (e) { /* partly built */ } smoke = null; }
    if (bin) { bin.disposeAll(); bin = null; }
    if (materials) { try { materials.dispose(); } catch (e) { /* partly built */ } materials = null; }
    if (rig) { try { rig.dispose(); } catch (e) { /* partly built */ } rig = null; }
    if (lighting) { try { lighting.dispose(); } catch (e) { /* partly built */ } lighting = null; }
    if (engine) { try { engine.dispose(); } catch (e) { /* partly built */ } engine = null; }
  }

  const api = {
    /**
     * Start the exercise. @param {HTMLElement} view where the canvas and tray go
     * @param {HTMLElement} controls where the buttons go @param {Lab.BoardId} board
     */
    enter(view, controls, board) {
      api.leave();
      const s = L() && L().schema ? L().schema.get(board) : null;
      if (!s || !L().assembly) return false;
      host = view; panel = controls; schema = s; boardId = board; fallback = ''; alive = true;
      host.hidden = false; host.classList.remove('is-fallback');
      model = L().assembly.create(s);
      const power = s.components.find((/** @type {Lab.BoardComponent} */ c) => c.kind === 'led' && c.litWhenRunning);
      const user = s.components.find((/** @type {Lab.BoardComponent} */ c) => c.kind === 'led' && !c.litWhenRunning);
      qcPower = power ? power.id : ''; qcUser = user ? user.id : '';
      buildDom();
      wireDom();
      paint(); emit();
      const mine = ++gen;
      (async () => {
        try { await loadScript(THREE_SRC); await loadScript(ORBIT_SRC); }
        catch (e) { if (mine === gen && alive) toFallback('script-load-failed', String(e)); return; }
        if (mine !== gen || !alive || !host) return;
        try {
          engine = L().createEngine(/** @type {HTMLCanvasElement} */ (host.querySelector('#hudAsmCanvas')), {
            search: root.location.search,
            onLost: () => say('The 3D view paused because the browser reclaimed the graphics context. Your progress is kept.'),
            onRestored: () => { try { const keep = model; release3dKeepEngine(); model = keep; lighting = L().setupLighting(engine); rig = L().createCameraRig(engine); buildScene(); syncScene(); applyLeds(); engine.onFrame(onFrame); thumbs(); } catch (e) { toFallback('restore-failed', String(e)); } },
          });
        } catch (e) { toFallback(String(e && /** @type {any} */ (e).message) === 'webgl2-unavailable' ? 'webgl2-unavailable' : 'engine-failed', String(e)); return; }
        try {
          const T = engine.THREE;
          raycaster = new T.Raycaster(); ndc = new T.Vector2(); v3 = new T.Vector3(); dummy = new T.Object3D();
          lighting = L().setupLighting(engine);
          rig = L().createCameraRig(engine);
          buildScene();
          wire();
          engine.onFrame(onFrame);
          thumbs();
          const load = host.querySelector('#hudAsmLoading');
          if (load) (/** @type {HTMLElement} */ (load)).hidden = true;
          syncScene(); paint();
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
      release3d();
      if (host) { host.innerHTML = ''; host.hidden = true; host.classList.remove('is-fallback'); }
      if (panel) panel.innerHTML = '';
      host = null; panel = null; model = null; schema = null; dragging = false; message = ''; qcText = '';
      for (const k in ledLevel) delete ledLevel[k];
    },
    isActive: () => alive,
    /** Where a pad is on screen. @param {string} id @param {number} pad */
    screenOfPad(id, pad) {
      if (!engine || !model || !schema) return null;
      const it = model.item(id);
      if (!it || !it.pads[pad]) return null;
      engine.camera.updateMatrixWorld();
      v3.set(it.pads[pad].x, schema.pcb.t + 0.3, it.pads[pad].z).project(engine.camera);
      const r = engine.canvas.getBoundingClientRect();
      return { x: r.left + (v3.x * 0.5 + 0.5) * r.width, y: r.top + (-v3.y * 0.5 + 0.5) * r.height };
    },
    /** Where a part's footprint is on screen. @param {string} id */
    screenOfItem(id) {
      if (!engine || !model || !schema) return null;
      const it = model.item(id);
      if (!it) return null;
      engine.camera.updateMatrixWorld();
      v3.set(it.x, schema.pcb.t, it.z).project(engine.camera);
      const r = engine.canvas.getBoundingClientRect();
      return { x: r.left + (v3.x * 0.5 + 0.5) * r.width, y: r.top + (-v3.y * 0.5 + 0.5) * r.height };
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
      const leds = Object.assign({}, ledLevel);
      return {
        active: alive, ready: !!(engine && bare), fallback: fallback, board: boardId,
        progress: model ? model.progress() : null, picked: model ? model.picked() : null,
        rot: model && model.picked() ? model.stateOf(model.picked()).rot : null,
        qc: model ? model.qcState() : 'locked', qcRunning: !!qcRun, heating: heating ? { id: heating.id, pad: heating.pad } : null,
        glow: !!(glow && glow.visible), smoke: smoke ? smoke.live() : 0, growing: growing.length, leds: leds,
        visible: Array.from(pieces.entries()).filter((e) => e[1].piece.group.visible).map((e) => e[0]),
        listeners: offs.length, pieces: pieces.size, ticking: !!ticker, stats: engine ? engine.stats() : null, message: message,
      };
    },
  };
  /** After a context loss the engine object survives; everything drawn with it is rebuilt. */
  function release3dKeepEngine() {
    const keep = engine;
    engine = null;
    for (const rec of pieces.values()) { try { rec.piece.dispose(); } catch (e) { /* lost with the context */ } }
    pieces.clear();
    for (const m of padPicks.concat([fillets, glow, iron, ghost]).filter(Boolean)) keep.scene.remove(m);
    padPicks = []; filletIndex = []; fillets = null; glow = null; iron = null; ghost = null;
    if (bare) { try { bare.dispose(); } catch (e) { /* lost with the context */ } bare = null; }
    if (smoke) { try { smoke.dispose(); } catch (e) { /* lost with the context */ } smoke = null; }
    if (bin) { bin.disposeAll(); bin = null; }
    if (materials) { try { materials.dispose(); } catch (e) { /* lost with the context */ } materials = null; }
    if (rig) { try { rig.dispose(); } catch (e) { /* lost with the context */ } rig = null; }
    if (lighting) { try { lighting.dispose(); } catch (e) { /* lost with the context */ } lighting = null; }
    heating = null; growing = [];
    engine = keep;
  }
  /** Render a picture of each part for its tray button. */
  function thumbs() {
    if (!engine || !host || !model) return;
    for (const it of model.items) {
      const rec = pieces.get(it.id);
      const btn = Array.from(host.querySelectorAll('[data-item]')).find((b) => (/** @type {HTMLElement} */ (b)).dataset.item === it.id);
      const slot = btn ? btn.querySelector('.hud-tray-thumb') : null;
      if (!rec || !slot) continue;
      let url = '';
      try { url = thumbnail(rec.piece.group); } catch (e) { url = ''; }
      slot.textContent = '';
      if (url) { const img = doc.createElement('img'); img.src = url; img.alt = ''; img.width = 48; img.height = 48; slot.appendChild(img); }
    }
    syncScene();
  }
  root.HudAssemble = api;
})(typeof window !== 'undefined' ? window : globalThis);
