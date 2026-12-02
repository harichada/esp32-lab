/* The workbench's 3D view (?ui=6#workbench, view "3D"). It draws app.proj with Lab3D.buildBench,
 * keeps it in step with the solver through the bridge, and forwards pointer actions to the same
 * hooks the 2D editor uses: select, press a button, turn a pot, attach a probe. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const doc = /** @type {Document} */ (root.document);
  const THREE_SRC = 'vendor/three.min.js?v=2', ORBIT_SRC = 'vendor/OrbitControls.js?v=1';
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

  /** @type {HTMLElement | null} */ let host = null;
  /** @type {any} */ let engine = null;
  /** @type {any} */ let lighting = null;
  /** @type {any} */ let materials = null;
  /** @type {any} */ let rig = null;
  /** @type {any} */ let bench = null;
  /** @type {Promise<boolean> | null} */ let booting = null;
  let bootGen = 0, visible = false, fallback = '', running = false, runType = '', probeArmed = false, firstFit = true;
  let sig = '', sigClock = 0, telRev = -1, badgeSig = '', badgeClock = 0;
  /** @type {any} */ let raycaster = null;
  /** @type {any} */ let ndc = null;
  /** @type {any} */ let v3 = null;
  /** @type {HTMLInputElement | null} */ let flowBox = null;
  /** @type {{ kind: 'press' | 'knob' | 'stim', part: any, x: number, y: number, pos0: number, start?: any, handle?: Lab.PartHandle } | null} */
  let drag = null;
  /** @type {{ el: HTMLElement, target: any, x: number, y: number }[]} */
  let badges = [];
  /** @type {{ kind: string, part?: string, pin?: string, wire?: string, gpio: number, label: string } | null} */
  let menuTarget = null;
  /** @type {(() => void)[]} */ const offs = [];
  /** @type {(() => void)[]} */ const canvasOffs = [];
  const env = { tel: /** @type {Lab.Telemetry | null} */ (null), sim: /** @type {any} */ (null), i2c: /** @type {any} */ (null), running: false, flowOn: true, still: false, runType: '' };

  const $ = (/** @type {string} */ sel) => /** @type {HTMLElement} */ ((/** @type {HTMLElement} */ (host)).querySelector(sel));
  const bridge = () => /** @type {Lab.Bridge | null} */ (root.LabStateBridge || null);
  const L = () => root.Lab3D;
  const app = () => root.app;

  function markup() {
    return '<canvas id="hudBenchCanvas" tabindex="0" role="application" aria-label="3D view of the circuit. Arrow keys orbit, plus and minus zoom, Home fits the circuit. Selecting, pressing, turning, and probing are also available in the 2D view and the Inspector."></canvas>' +
      '<div id="hudBenchBadges" class="hud-callouts"></div>' +
      '<div class="hud-panel hud-bench-tools" role="toolbar" aria-label="3D view" id="hudBenchTools">' +
        '<button type="button" class="hud-chip" data-bview="hero">3/4</button>' +
        '<button type="button" class="hud-chip" data-bview="top">Top</button>' +
        '<button type="button" class="hud-chip" data-bview="front">Front</button>' +
        '<button type="button" class="hud-chip" id="hudBenchFit">Fit all</button>' +
        '<span class="hud-sep" aria-hidden="true"></span>' +
        '<button type="button" class="hud-chip" id="hudBenchProbe" aria-pressed="false" title="Then click a wire or a pin in the 3D view">⌁ Probe</button>' +
      '</div>' +
      '<p id="hudBenchNote" class="hud-panel hud-bench-note" role="status" hidden></p>' +
      '<div id="hudProbeMenu" class="hud-panel hud-probe-menu" role="dialog" aria-labelledby="hudProbeTitle" hidden></div>' +
      '<p id="hudBenchLoading" class="hud-loading">Loading the 3D view…</p>';
  }
  function note(/** @type {string} */ text) { const el = $('#hudBenchNote'); el.textContent = text; el.hidden = !text; }

  /** A cheap fingerprint of everything the 3D model is drawn from. */
  function projectSig() {
    const p = app() && app().proj;
    if (!p || !p.parts) return '';
    let s = '';
    for (const q of p.parts) s += q.id + ':' + q.type + ':' + q.x + ',' + q.y + ',' + (q.rot || 0) + (q.flipX ? 'x' : '') + (q.flipY ? 'y' : '') + ':' + (q.props ? (q.props.color || '') + (q.props.r || '') + (q.props.cols || '') : '') + '|';
    for (const w of p.wires) s += w.id + ':' + w.color + ':' + w.a.x + ',' + w.a.y + '>' + w.b.x + ',' + w.b.y + ':' + (w.pts ? w.pts.length : 0) + '|';
    return s;
  }

  function rebuild() {
    if (!engine) return;
    const a = app();
    if (bench) { bench.dispose(); bench = null; }
    if (materials) { materials.dispose(); materials = null; }
    materials = L().createMaterials(engine, lighting.envIntensity);
    bench = L().buildBench(a ? a.proj : null, { engine: engine, materials: materials, sim: a ? a.sim : null });
    engine.scene.add(bench.group);
    rig.frame(bench.bounds);
    engine.resize();
    if (firstFit) { rig.preset('hero', true); firstFit = false; }
    const st = bench.stats;
    note(st.blocks ? st.blocks + (st.blocks === 1 ? ' part is' : ' parts are') + ' shown as a plain labelled block: no detailed 3D model yet. The circuit and its wiring are complete.' : '');
    const b = bridge();
    telRev = b ? b.telemetry.rev : -1;
    badgeSig = '';
    syncSelection();
  }

  function syncSelection() {
    const a = app();
    const sel = a && a.editor ? a.editor.sel : null;
    if (bench) bench.highlight(sel && sel.part ? String(sel.part) : null);
  }

  // ---------------- probes ----------------
  function probeBadgesSig() {
    const I = root.Instruments;
    if (!I) return '';
    let s = '';
    for (const c of I.ch) if (c.on && c.probe) s += c.k + ':' + c.probe.kind + ':' + (c.probe.wire || '') + (c.probe.part || '') + (c.probe.pin || '') + '|';
    if (I.la) for (let i = 0; i < I.lanes.length; i++) s += 'D' + i + ':' + I.lanes[i].gpio + '|';
    return s;
  }
  function buildBadges() {
    const layer = $('#hudBenchBadges');
    layer.textContent = '';
    badges = [];
    const I = root.Instruments, a = app(), P = root.Parts;
    if (!I || !bench || !a || !a.proj) return;
    /** @param {string} text @param {string} color @param {any} target */
    const add = (text, color, target) => {
      const at = bench.worldOf(target, new (engine.THREE.Vector3)());
      if (!at) return;
      const el = doc.createElement('span');
      el.className = 'hud-probe-badge';
      el.textContent = text;
      el.style.setProperty('--c', color);
      layer.appendChild(el);
      badges.push({ el: el, target: at, x: -1, y: -1 });
    };
    for (const c of I.ch) if (c.on && c.probe && (c.probe.kind === 'wire' || c.probe.kind === 'pin')) add('CH' + c.k, String(c.col), c.probe);
    if (I.la) {
      const espPart = a.proj.parts.find((/** @type {any} */ p) => p.type === 'esp32');
      if (espPart && P && P.T.esp32) {
        const pins = P.T.esp32.pins(espPart);
        I.lanes.forEach((/** @type {any} */ l, /** @type {number} */ i) => {
          const pin = pins.find((/** @type {any} */ q) => P.espGpio(q.name) === l.gpio);
          if (pin) add('D' + i, '#10B981', { kind: 'pin', part: espPart.id, pin: pin.name });
        });
      }
    }
  }
  function placeBadges() {
    if (!badges.length) return;
    const w = engine.canvas.clientWidth, h = engine.canvas.clientHeight;
    for (let i = 0; i < badges.length; i++) {
      const b = badges[i];
      v3.copy(b.target).project(engine.camera);
      const x = Math.round((v3.x * 0.5 + 0.5) * w), y = Math.round((-v3.y * 0.5 + 0.5) * h);
      if (x !== b.x || y !== b.y) { b.x = x; b.y = y; b.el.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-130%)'; }
    }
  }

  /** The ESP32 GPIO a target is on, or -1. Read from the solver's nets; nothing is inferred. */
  function gpioOf(/** @type {{ kind: string, part?: string, pin?: string, wire?: string }} */ t) {
    const a = app(), P = root.Parts;
    if (!a || !a.proj || !P) return -1;
    if (t.kind === 'pin') {
      const part = a.proj.parts.find((/** @type {any} */ p) => p.id === t.part);
      return part && part.type === 'esp32' ? P.espGpio(String(t.pin)) : -1;
    }
    const w = a.proj.wires.find((/** @type {any} */ q) => String(q.id) === t.wire), sim = a.sim;
    if (!w || !sim || sim.topoDirty || !sim.pinNet) return -1;
    let net = -1;
    try { net = sim.netAt(w.a.x, w.a.y); } catch (e) { return -1; }
    for (const p of a.proj.parts) {
      if (p.type !== 'esp32') continue;
      for (const pin of P.T.esp32.pins(p)) {
        const g = P.espGpio(pin.name);
        if (g >= 0 && sim.pinNet.get(p.id + ':' + pin.name) === net) return g;
      }
    }
    return -1;
  }
  function closeMenu(/** @type {boolean} */ refocus) {
    const m = $('#hudProbeMenu');
    if (m.hidden) return;
    m.hidden = true; m.textContent = ''; menuTarget = null;
    if (refocus && engine) engine.canvas.focus();
  }
  /** @param {{ kind: string, part?: string, pin?: string, wire?: string }} t @param {number} cx @param {number} cy */
  function openMenu(t, cx, cy) {
    const I = root.Instruments;
    const label = t.kind === 'wire' ? 'wire ' + t.wire : t.part + '.' + t.pin;
    const gpio = gpioOf(t);
    menuTarget = Object.assign({}, t, { gpio: gpio, label: label });
    const m = $('#hudProbeMenu');
    let html = '<h3 id="hudProbeTitle">Probe ' + esc(label) + '</h3><div class="hud-probe-row" role="group" aria-label="Oscilloscope channel">';
    for (let k = 1; k <= 4; k++) {
      const used = I && I.ch[k - 1].on;
      html += '<button type="button" class="hud-chip" data-ch="' + k + '">CH' + k + (used ? ' · replace' : '') + '</button>';
    }
    html += '</div>';
    if (gpio >= 0) {
      html += '<p class="hud-probe-sub">Logic analyzer, GPIO' + gpio + '</p><div class="hud-probe-row" role="group" aria-label="Logic analyzer lane">';
      for (let i = 0; i < 8; i++) html += '<button type="button" class="hud-chip" data-lane="' + i + '">D' + i + '</button>';
      html += '</div>';
    } else html += '<p class="hud-probe-sub">The logic analyzer reads ESP32 GPIO pins. This point is not on one.</p>';
    html += '<button type="button" class="hud-chip" id="hudProbeCancel">Cancel</button>';
    m.innerHTML = html;
    m.hidden = false;
    const r = (/** @type {HTMLElement} */ (host)).getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(r.width - m.offsetWidth - 8, cx - r.left + 10)) + 'px';
    m.style.top = Math.max(8, Math.min(r.height - m.offsetHeight - 8, cy - r.top + 10)) + 'px';
    const first = /** @type {HTMLElement | null} */ (m.querySelector('button'));
    if (first) first.focus();
  }
  function attach(/** @type {HTMLElement} */ btn) {
    const I = root.Instruments, t = menuTarget, W = root.HudWorkbench;
    if (!I || !t) return;
    if (W && W.openTab) W.openTab('scope');   // mounts the instrument panel the first time
    let channel = '';
    if (btn.dataset.ch) {
      const k = +btn.dataset.ch;
      I.probe(t.kind === 'wire' ? { kind: 'wire', wire: t.wire } : { kind: 'pin', part: t.part, pin: t.pin, label: t.label }, k);
      channel = 'CH' + k;
    } else if (btn.dataset.lane && t.gpio >= 0) {
      const lane = I.lanes[+btn.dataset.lane];
      lane.gpio = t.gpio; lane.buf.clear(); lane.lastV = -1;   // the same three steps the lane selector does
      if (!I.la) { I.la = true; const la = doc.getElementById('instLa'); if (la) la.hidden = false; }
      if (I.renderUi) I.renderUi();
      channel = 'D' + btn.dataset.lane;
    }
    const b = bridge();
    if (b && channel) b.emit('probe', { channel: channel, target: t.label });
    setProbeArmed(false);
    closeMenu(true);
    badgeSig = '';
  }
  function setProbeArmed(/** @type {boolean} */ on) {
    probeArmed = on;
    if (host) { $('#hudBenchProbe').setAttribute('aria-pressed', String(on)); host.classList.toggle('is-probing', on); }
  }

  // ---------------- pointer ----------------
  /**
   * What is under the pointer. A cable usually hangs over the parts it connects, so a press that
   * is meant for a part (a button, a knob, a sensor) can ask to look past the cables.
   * @param {PointerEvent | MouseEvent} ev @param {boolean} [pastWires]
   */
  function pick(ev, pastWires) {
    if (!engine || !bench) return null;
    const r = engine.canvas.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, engine.camera);
    const hits = raycaster.intersectObjects(bench.pickables, false);
    for (const hit of hits) {
      if (hit.object.userData.wires) { if (pastWires) continue; const id = bench.wires.wireAtFace(hit.faceIndex); if (id) return { kind: 'wire', id: String(id), point: hit.point, handle: /** @type {Lab.PartHandle | null} */ (null) }; continue; }
      const id = bench.partIdOf(hit.object);
      if (!id) continue;
      // A part's hit box is taller than the piece of it you drag, so the ray meets the box first. Look on along the ray for that part's handle.
      let h = bench.handleOf(hit.object);
      if (!h) for (const later of hits) { if (later.object.userData.handleOf === id) { h = bench.handleOf(later.object); break; } }
      return { kind: 'part', id: String(id), point: hit.point, handle: h ? /** @type {Lab.PartHandle} */ (h.handle) : null };
    }
    return null;
  }
  function partOf(/** @type {string} */ id) { const a = app(); return a && a.proj ? a.proj.parts.find((/** @type {any} */ p) => p.id === id) : null; }

  /** End whatever the pointer is holding: release a pressed part and give the camera back. Safe in any state. */
  function releaseDrag() {
    const d = drag;
    drag = null;
    try { if (d && d.kind === 'press') { const a = app(); if (a && a.editor) a.editor.hooks.press(d.part, false); } }
    finally { if (rig) rig.controls.enabled = true; }
  }

  function wireCanvas() {
    const canvas = engine.canvas, P = root.Parts;
    let downX = 0, downY = 0, moved = false;
    const down = (/** @type {PointerEvent} */ e) => {
      downX = e.clientX; downY = e.clientY; moved = false;
      closeMenu(false);
      if (drag) releaseDrag();   // a second finger must not strand the first press
      if (probeArmed || e.button !== 0) return;
      const hit = pick(e, true), a = app();
      if (!hit || hit.kind !== 'part' || !a || !a.editor) return;
      const p = partOf(hit.id), d = p ? (P.T[p.type] || {}) : {}, H = a.editor.hooks;
      if (!p) return;
      // The same rules as the 2D editor: a pot turns by dragging; a button presses only while a run is live.
      // A sensor's surroundings (an obstacle, a light beam, a liquid level) drag whether or not a run is live.
      if (hit.handle && hit.handle.kind === 'stim' && hit.handle.begin && hit.handle.move) {
        a.editor.select({ part: p.id });
        drag = { kind: 'stim', part: p, x: e.clientX, y: e.clientY, pos0: 0, start: hit.handle.begin(p), handle: hit.handle };
      }
      else if (d.wheel) { a.editor.select({ part: p.id }); drag = { kind: 'knob', part: p, x: e.clientX, y: e.clientY, pos0: +p.props.pos || 0 }; }
      else if (H.running() && d.interactive && !d.keyAt) { H.press(p, true); drag = { kind: 'press', part: p, x: e.clientX, y: e.clientY, pos0: 0 }; }
      if (drag) { rig.controls.enabled = false; try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* capture is a nicety */ } e.preventDefault(); }
    };
    const move = (/** @type {PointerEvent} */ e) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) moved = true;
      if (drag && drag.kind === 'stim' && drag.handle && drag.handle.move) {
        const next = drag.handle.move(e.clientX - drag.x, e.clientY - drag.y, drag.start, drag.part), b = bridge();
        if (b) for (const k in next) b.command('setProp', { partId: String(drag.part.id), key: k, value: next[k] });
        return;
      }
      if (!drag || drag.kind !== 'knob') return;
      const a = app();
      drag.part.props.pos = Math.min(1, Math.max(0, drag.pos0 + ((e.clientX - drag.x) - (e.clientY - drag.y)) / 150));
      a.editor.hooks.changed(false); a.editor.refreshDynamic(); a.editor.hooks.selected(a.editor.sel);
    };
    const up = (/** @type {PointerEvent} */ e) => {
      const a = app();
      if (drag) {
        releaseDrag();
        try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* was not captured */ }
        return;
      }
      if (moved || e.button !== 0 || !a || !a.editor) return;
      const hit = pick(e);
      if (probeArmed) {
        if (!hit) return;
        if (hit.kind === 'wire') openMenu({ kind: 'wire', wire: hit.id }, e.clientX, e.clientY);
        else { const pin = bench.nearestPin(hit.id, hit.point); if (pin) openMenu({ kind: 'pin', part: hit.id, pin: pin }, e.clientX, e.clientY); }
        return;
      }
      a.editor.select(hit ? (hit.kind === 'wire' ? { wire: hit.id } : { part: hit.id }) : null);
      syncSelection();
    };
    const key = (/** @type {KeyboardEvent} */ e) => {
      const step = 0.12;
      if (e.key === 'ArrowLeft') rig.nudge(-step, 0, 1);
      else if (e.key === 'ArrowRight') rig.nudge(step, 0, 1);
      else if (e.key === 'ArrowUp') rig.nudge(0, -step, 1);
      else if (e.key === 'ArrowDown') rig.nudge(0, step, 1);
      else if (e.key === '+' || e.key === '=') rig.nudge(0, 0, 0.88);
      else if (e.key === '-' || e.key === '_') rig.nudge(0, 0, 1.14);
      else if (e.key === 'Home') rig.fitAll();
      else return;
      e.preventDefault(); e.stopPropagation();   // the app's own key handler must not also act on these
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('keydown', key);
    canvasOffs.push(() => {
      canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up); canvas.removeEventListener('keydown', key);
    });
  }

  function onFrame(/** @type {number} */ dt) {
    rig.update(dt);
    const a = app(), b = bridge();
    sigClock += dt;
    if (sigClock >= 0.25) {
      sigClock = 0;
      const next = projectSig(), rev = b ? b.telemetry.rev : -1;
      if (next !== sig || rev !== telRev) { sig = next; try { rebuild(); } catch (e) { toFallback('engine-failed', String(e)); return; } }
      syncSelection();
    }
    if (bench) {
      env.tel = b ? b.telemetry : null; env.sim = a ? a.sim : null; env.i2c = a ? a.i2c : null;
      env.running = running; env.runType = runType; env.flowOn = flowBox ? flowBox.checked : true;
      bench.update(dt, env);
    }
    badgeClock += dt;
    if (badgeClock >= 0.25) { badgeClock = 0; const s = probeBadgesSig(); if (s !== badgeSig) { badgeSig = s; buildBadges(); } }
    engine.camera.updateMatrixWorld();
    placeBadges();
  }

  function teardown3d() {
    try { releaseDrag(); } catch (e) { /* the part is gone */ }
    for (const off of canvasOffs.splice(0)) { try { off(); } catch (e) { /* listener already gone */ } }
    if (bench) { try { bench.dispose(); } catch (e) { /* partly built */ } bench = null; }
    if (materials) { try { materials.dispose(); } catch (e) { /* partly built */ } materials = null; }
    if (rig) { try { rig.dispose(); } catch (e) { /* partly built */ } rig = null; }
    if (lighting) { try { lighting.dispose(); } catch (e) { /* partly built */ } lighting = null; }
    if (engine) { try { engine.dispose(); } catch (e) { /* partly built */ } engine = null; }
    badges = []; drag = null;
  }
  function toFallback(/** @type {string} */ why, /** @type {unknown} */ detail) {
    teardown3d();
    fallback = why;
    if (root.LabDiag) root.LabDiag.log('webgl', 'The 3D workbench view is unavailable (' + why + '). The 2D view shows the same circuit.', detail, 'warn');
    if (!host) return;
    host.classList.add('is-fallback');
    $('#hudBenchLoading').hidden = true;
    $('#hudBenchTools').hidden = true;
    note(why === 'webgl2-unavailable'
      ? 'This browser cannot show the 3D view (WebGL2 is not available). The 2D and schematic views show the same circuit.'
      : 'The 3D view could not be loaded. The 2D and schematic views show the same circuit.');
  }

  function boot() {
    if (booting) return booting;
    const gen = ++bootGen;
    const current = () => gen === bootGen && !!host;
    booting = (async () => {
      try { await loadScript(THREE_SRC); await loadScript(ORBIT_SRC); }
      catch (e) { if (current()) toFallback('script-load-failed', String(e)); return false; }
      if (!current()) return false;
      try {
        engine = L().createEngine(/** @type {HTMLCanvasElement} */ ($('#hudBenchCanvas')), {
          search: root.location.search,
          onLost: () => note('The 3D view paused because the browser reclaimed the graphics context. It will come back by itself.'),
          onRestored: () => { try { lighting.dispose(); lighting = L().setupLighting(engine); rebuild(); } catch (e) { toFallback('restore-failed', String(e)); } },
        });
      } catch (e) {
        toFallback(String(e && /** @type {any} */ (e).message) === 'webgl2-unavailable' ? 'webgl2-unavailable' : 'engine-failed', String(e));
        return false;
      }
      try {
        const T = engine.THREE;
        raycaster = new T.Raycaster(); ndc = new T.Vector2(); v3 = new T.Vector3();
        lighting = L().setupLighting(engine);
        rig = L().createCameraRig(engine);
        sig = projectSig();
        rebuild();
        wireCanvas();
        engine.onFrame(onFrame);
        $('#hudBenchLoading').hidden = true;
        if (visible) engine.start();
        return true;
      } catch (e) { toFallback('engine-failed', String(e)); return false; }
    })();
    return booting;
  }

  function onClick(/** @type {MouseEvent} */ e) {
    const t = /** @type {HTMLElement} */ (e.target);
    if (!t || !t.closest) return;
    const menuBtn = /** @type {HTMLElement | null} */ (t.closest('#hudProbeMenu button'));
    if (menuBtn) { if (menuBtn.id === 'hudProbeCancel') closeMenu(true); else attach(menuBtn); return; }
    if (!rig || !bench) return;
    const view = t.closest('[data-bview]');
    if (view) rig.preset(String(view.getAttribute('data-bview')));
    else if (t.closest('#hudBenchFit')) rig.fitAll();
    else if (t.closest('#hudBenchProbe')) setProbeArmed(!probeArmed);
  }
  function onKey(/** @type {KeyboardEvent} */ e) {
    if (e.key !== 'Escape' || !host) return;
    if (!$('#hudProbeMenu').hidden) { closeMenu(true); e.stopPropagation(); }
    else if (probeArmed) { setProbeArmed(false); e.stopPropagation(); }
  }

  const api = {
    /** @param {HTMLElement} stageWrap the legacy #stageWrap */
    mount(stageWrap) {
      if (host) return;
      host = doc.createElement('div');
      host.id = 'hudBench';
      host.hidden = true;
      host.innerHTML = markup();
      stageWrap.appendChild(host);
      host.addEventListener('click', onClick);
      host.addEventListener('keydown', onKey);
      flowBox = /** @type {HTMLInputElement | null} */ (doc.getElementById('cbFlow'));
      env.still = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
      const b = bridge();
      if (b) {
        offs.push(b.on('lifecycle', (ev) => {
          running = ev.payload.state === 'running';
          runType = running && root.Boards && app() && app().proj ? String(root.Boards.boardKind(app().proj)) : '';
        }, { replay: true }));
        offs.push(b.on('selection', () => { syncSelection(); }));
      }
    },
    /** @returns {Promise<boolean>} true when the 3D view is drawing */
    show() {
      if (!host || doc.body.classList.contains('m')) return Promise.resolve(false);   // phones keep the legacy views
      visible = true; host.hidden = false;
      if (fallback) return Promise.resolve(false);
      return boot().then((ok) => { if (ok && visible && engine) engine.start(); return !!ok && !fallback; });
    },
    hide() {
      visible = false;
      try { releaseDrag(); } catch (e) { /* nothing was held */ }
      if (host) { closeMenu(false); setProbeArmed(false); host.hidden = true; }
      if (engine) engine.stop();
    },
    isVisible: () => visible,
    /** Where a pin or a wire's middle is on screen, in client pixels. @param {{ kind: string, part?: string, pin?: string, wire?: string }} target */
    screenOf(target) {
      if (!engine || !bench) return null;
      const at = bench.worldOf(target, new (engine.THREE.Vector3)());
      if (!at) return null;
      engine.camera.updateMatrixWorld();
      at.project(engine.camera);
      const r = engine.canvas.getBoundingClientRect();
      return { x: r.left + (at.x * 0.5 + 0.5) * r.width, y: r.top + (-at.y * 0.5 + 0.5) * r.height };
    },
    /** Centre of a part on screen, in client pixels. @param {string} id */
    screenOfPart(id) {
      const rec = bench ? bench.record(id) : null;
      if (!engine || !rec) return null;
      rec.pick.updateWorldMatrix(true, false);
      const at = new (engine.THREE.Vector3)().setFromMatrixPosition(rec.pick.matrixWorld);
      engine.camera.updateMatrixWorld();
      at.project(engine.camera);
      const r = engine.canvas.getBoundingClientRect();
      return { x: r.left + (at.x * 0.5 + 0.5) * r.width, y: r.top + (-at.y * 0.5 + 0.5) * r.height };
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
      return {
        ready: !!(engine && bench), visible: visible, fallback: fallback, probeArmed: probeArmed, running: running,
        stats: engine ? engine.stats() : null, bench: bench ? bench.stats : null,
        pulses: bench ? bench.wires.litCount() : 0, pulseTotal: bench ? bench.wires.pulseTotal : 0,
        powerClassified: bench ? bench.powerClassified : false, badges: badges.length,
        softGL: engine ? engine.softGL : null, flowOn: flowBox ? flowBox.checked : null,
      };
    },
    dispose() {
      bootGen++;
      for (const off of offs.splice(0)) off();
      teardown3d();
      if (host) { host.removeEventListener('click', onClick); host.removeEventListener('keydown', onKey); host.remove(); host = null; }
      booting = null; visible = false; fallback = ''; firstFit = true; sig = ''; menuTarget = null;
    },
  };
  root.HudBench3D = api;
})(typeof window !== 'undefined' ? window : globalThis);
