/* Board explorer (#boards): the procedural 3D board, camera controls, X-ray, callout
 * badges, and info cards. Every part and pin is also a DOM button, which is the whole
 * view when WebGL2 is missing. Live values come from the bridge's telemetry buffers. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const doc = /** @type {Document} */ (root.document);
  const THREE_SRC = 'vendor/three.min.js?v=2';          // the same URL app.js uses, so the file is fetched once
  const ORBIT_SRC = 'vendor/OrbitControls.js?v=1';
  const VIEWS = [['hero', '3/4 Hero'], ['top', 'Top'], ['bottom', 'Bottom'], ['front', 'Front']];

  const esc = (/** @type {unknown} */ s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => (/** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }))[c]);

  /** Same contract as the loaders in app.js and view3d.js: data-loaded marks a finished script. @param {string} src @returns {Promise<void>} */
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

  /** @type {HTMLElement | null} */
  let host = null;
  /** @type {any} */ let engine = null;
  /** @type {any} */ let lighting = null;
  /** @type {any} */ let materials = null;
  /** @type {any} */ let rig = null;
  /** @type {any} */ let board = null;
  /** @type {Lab.Board3DSchema | null} */ let schema = null;
  /** @type {Promise<void> | null} */ let booting = null;
  /** @type {any} */ let ring = null;
  /** @type {((target: { kind: 'pin' | 'component', id: string }) => void) | null} */ let intercept = null;
  /** @type {((target: { kind: 'pin' | 'component', id: string } | null) => void) | null} */ let onPick = null;
  let bootGen = 0;
  let boardId = /** @type {Lab.BoardId} */ ('esp32');
  let visible = false, fallback = '', xray = false, running = false, runBoard = '';
  /** @type {{ kind: 'pin' | 'component', id: string } | null} */
  let selected = null;
  /** @type {{ el: HTMLElement, anchor: any, x: number, y: number, w: number, h: number, shown: boolean }[]} */
  let callouts = [];
  /** @type {{ el: HTMLElement, pin: string, text: string }[]} */
  let liveRows = [];
  let liveRev = -1, livePart = '', liveClock = 0;
  /** @type {any} */ let liveProj = null;
  /** @type {Lab.Board3DSchema | null} */ let liveSchema = null;
  /** @type {{ el: HTMLElement, anchor: any, x: number, y: number, w: number, h: number, shown: boolean }[]} */
  let calloutOrder = [];
  /** Reused rectangles for the badge layout, so orbiting allocates nothing here. @type {{ l: number, r: number, t: number, b: number }[]} */
  const placedPool = [];
  /** @type {Map<string, number>} */
  const liveSlots = new Map();
  /** @type {(() => void)[]} */
  const offs = [];
  /** @type {(() => void)[]} */
  const canvasOffs = [];
  /** @type {any} */ let raycaster = null;
  /** @type {any} */ let ndc = null;
  /** @type {any} */ let proj = null;

  const $ = (/** @type {string} */ sel) => /** @type {HTMLElement} */ ((/** @type {HTMLElement} */ (host)).querySelector(sel));
  const bridge = () => /** @type {Lab.Bridge | null} */ (root.LabStateBridge || null);
  const Lab3D = () => root.Lab3D;

  function markup() {
    return '<h2 id="hudBoardsTitle" class="sr-only">Board explorer</h2>' +
      '<div class="hud-stage" id="hudStage">' +
        '<canvas id="hudCanvas" tabindex="0" role="application" aria-label="3D board"></canvas>' +
        '<div id="hudDimLabels" aria-hidden="true"></div>' +
        '<div id="hudCallouts" class="hud-callouts"></div>' +
        '<p id="hudLoading" class="hud-loading">Loading the 3D board…</p>' +
      '</div>' +
      '<div class="hud-dock">' +
        '<p id="hudXrayNote" class="hud-panel hud-xray-note" hidden>X-ray shows an illustration of the copper under the solder mask. It is not the maker\u2019s artwork.</p>' +
        '<div class="hud-panel hud-views" role="toolbar" aria-label="Camera" id="hudViews">' +
          VIEWS.map((v) => '<button type="button" class="hud-chip" data-view="' + v[0] + '" aria-pressed="false">' + v[1] + '</button>').join('') +
          '<button type="button" class="hud-chip" id="hudAuto" aria-pressed="false">Auto-rotate</button>' +
          '<button type="button" class="hud-chip" id="hudFit">Fit all</button>' +
          '<button type="button" class="hud-chip" id="hudReset">Reset</button>' +
          '<span class="hud-sep" aria-hidden="true"></span>' +
          '<button type="button" class="hud-chip" id="hudXray" aria-pressed="false">X-ray</button>' +
          '<button type="button" class="hud-chip" id="hudDims" aria-pressed="true">Dimensions</button>' +
        '</div>' +
      '</div>' +
      '<div class="hud-panel hud-index" id="hudIndex"></div>' +
      '<div class="hud-panel hud-card" id="hudCard" hidden></div>' +
      '<p id="hudNotice" class="hud-panel hud-notice" role="status" hidden></p>';
  }

  function notice(/** @type {string} */ text) {
    const el = $('#hudNotice');
    el.textContent = text; el.hidden = !text;
  }

  // ---------------- index (pins, and parts when there is no canvas) ----------------
  function renderIndex() {
    if (!schema) return;
    const s = schema;
    const rows = s.headers.map((h) => {
      const title = h.id === 'top' ? 'Top row' : h.id === 'bottom' ? 'Bottom row' : h.id;
      return '<h4>' + esc(title) + ' <span>from the USB end</span></h4><ul class="hud-pins">' + h.pins.map((name) => {
        const info = s.pins.find((p) => p.name === name);
        const label = name.replace(/\.\d+$/, '');
        const say = label + (info && info.gpio != null ? ', GPIO' + info.gpio : info ? ', ' + info.kind : '');
        return '<li><button type="button" class="hud-pin hud-k-' + esc(info ? info.kind : 'gpio') + '" data-pin="' + esc(name) + '" aria-label="' + esc(say) + '" aria-pressed="false">' + esc(label) + '</button></li>';
      }).join('') + '</ul>';
    }).join('');
    // The parts list is the callouts' twin. CSS shows it where the floating badges are not: on phones and with no canvas.
    const parts = '<div class="hud-partlist"><h3>Parts</h3><ul class="hud-parts">' + s.components.filter((c) => c.callout).map((c) =>
      '<li><button type="button" class="hud-chip" data-comp="' + esc(c.id) + '" aria-pressed="false">' + esc(/** @type {any} */ (c.callout).title) + '</button></li>').join('') + '</ul></div>';
    const D = Lab3D() && Lab3D().dimensions;
    const size = D ? '<p class="hud-size">' + esc(D.summary(s)) + '</p>' : '';
    $('#hudIndex').innerHTML = '<h3 id="hudIndexTitle">' + esc(s.title) + '</h3>' + size + parts + '<h3>Pins</h3>' + rows +
      '<details class="hud-sources"><summary>Where the dimensions come from</summary><ul>' + s.sources.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></details>';
  }

  // ---------------- info card ----------------
  function capabilityHtml(/** @type {string | undefined} */ id) {
    const caps = root.LabCapabilities;
    const cap = id && caps ? caps.get(id) : null;
    if (!cap) return '';
    return '<p class="hud-cap hud-cap-' + esc(cap.status) + '"><strong>' + esc(caps.label(cap.status)) + '</strong> ' + esc(cap.note) + '</p>';
  }
  function liveRow(/** @type {string} */ name) {
    return '<li><button type="button" class="hud-link" data-pin="' + esc(name) + '">' + esc(name.replace(/\.\d+$/, '')) + '</button>' +
      '<span class="hud-live" data-live="' + esc(name) + '">—</span></li>';
  }
  function renderCard() {
    const card = $('#hudCard');
    liveRows = [];
    if (!selected || !schema) { card.hidden = true; card.innerHTML = ''; return; }
    const s = schema;
    let html = '';
    if (selected.kind === 'pin') {
      const info = s.pins.find((p) => p.name === (/** @type {any} */ (selected)).id);
      if (!info) { card.hidden = true; return; }
      html = '<h3 id="hudCardTitle" tabindex="-1">' + esc(info.name.replace(/\.\d+$/, '')) + (info.gpio != null ? ' <span>GPIO' + info.gpio + '</span>' : '') + '</h3>' +
        (info.roles.length ? '<ul class="hud-roles">' + info.roles.map((r) => '<li>' + esc(r) + '</li>').join('') + '</ul>' : '') +
        '<p>' + esc(info.note) + '</p>' +
        '<h4>Solved voltage</h4><ul class="hud-livelist">' + liveRow(info.name) + '</ul>';
    } else {
      const c = s.components.find((q) => q.id === (/** @type {any} */ (selected)).id);
      if (!c || !c.callout) { card.hidden = true; return; }
      html = '<h3 id="hudCardTitle" tabindex="-1">' + esc(c.callout.title) + '</h3><p>' + esc(c.callout.body) + '</p>' + capabilityHtml(c.callout.capability) +
        (c.callout.pins && c.callout.pins.length ? '<h4>Solved voltage</h4><ul class="hud-livelist">' + c.callout.pins.map(liveRow).join('') + '</ul>' : '');
    }
    card.innerHTML = '<button type="button" class="hud-x" id="hudCardClose" aria-label="Close details">×</button>' + html +
      '<p class="hud-livenote" id="hudLiveNote"></p>';
    card.hidden = false;
    card.querySelectorAll('[data-live]').forEach((el) => liveRows.push({ el: /** @type {HTMLElement} */ (el), pin: String(el.getAttribute('data-live')), text: '' }));
    liveRev = -1;
    updateLive(true);
  }

  /** The project part this board stands for, or '' when the circuit has none. Looked up once per netlist revision. */
  function projectPartId() {
    const app = root.app, s = schema;
    if (!app || !app.proj || !app.proj.parts || !s) return '';
    const list = app.proj.parts;
    for (let i = 0; i < list.length; i++) if (list[i] && list[i].type === s.partType) return String(list[i].id);
    return '';
  }
  /** @param {string} pinName @returns {number} slot or -1 */
  function slotOf(pinName) {
    const b = bridge();
    if (!b) return -1;
    const t = b.telemetry, p = root.app ? root.app.proj : null;
    if (t.rev !== liveRev || p !== liveProj || schema !== liveSchema) {
      liveSlots.clear(); liveRev = t.rev; liveProj = p; liveSchema = schema; livePart = projectPartId();
    }
    const part = livePart;
    if (!part) return -1;
    let slot = liveSlots.get(pinName);
    if (slot === undefined) {
      const found = t.pinIndexMap.get(part + ':' + pinName);
      slot = found === undefined ? -1 : found;
      liveSlots.set(pinName, slot);
    }
    return slot;
  }
  function updateLive(/** @type {boolean} */ force) {
    const b = bridge();
    if (!liveRows.length || !b) return;
    const t = b.telemetry;
    let any = false;
    for (const row of liveRows) {
      const slot = slotOf(row.pin);
      let text = '—';
      if (slot >= 0) {
        any = true;
        const duty = t.pwmDuties[slot];
        text = t.voltages[slot].toFixed(2) + ' V' + (duty >= 0 ? ' · PWM ' + Math.round(duty * 100) + '%' : '');
      }
      if (force || text !== row.text) { row.text = text; row.el.textContent = text; }
    }
    const note = host ? /** @type {HTMLElement | null} */ (host.querySelector('#hudLiveNote')) : null;
    if (note && schema) {
      const text = any ? 'Read from the circuit solver for the ' + schema.title + ' in the workbench.'
        : 'No live value: the workbench circuit has no ' + schema.title + '.';
      if (note.textContent !== text) note.textContent = text;
    }
  }

  // ---------------- selection ----------------
  /** @param {{ kind: 'pin' | 'component', id: string } | null} next @param {{ focus?: boolean, camera?: boolean, fromChallenge?: boolean, silent?: boolean }} [o] */
  function select(next, o) {
    // While a challenge is running, a click is an answer. It goes to the challenge, and nothing is revealed here.
    if (intercept && next && !(o && o.fromChallenge)) { intercept(next); return; }
    selected = next;
    if (board) {
      board.highlightPin(next && next.kind === 'pin' ? next.id : null);
      board.highlightComponent(next && next.kind === 'component' ? next.id : null);
      if (next && o && o.camera && rig) {
        const point = next.kind === 'pin' ? board.pinWorld(next.id) : board.anchors.get(next.id);
        if (point) rig.focus(point, next.kind === 'pin' ? 5 : 9);
      }
    }
    if (host) {
      host.querySelectorAll('[data-pin][aria-pressed]').forEach((el) => el.setAttribute('aria-pressed', String(!!next && next.kind === 'pin' && el.getAttribute('data-pin') === next.id)));
      host.querySelectorAll('[data-comp][aria-pressed]').forEach((el) => el.setAttribute('aria-pressed', String(!!next && next.kind === 'component' && el.getAttribute('data-comp') === next.id)));
    }
    if (intercept) { const card = host ? host.querySelector('#hudCard') : null; if (card) (/** @type {HTMLElement} */ (card)).hidden = true; liveRows = []; return; }
    renderCard();
    // A page that mirrors the selection (Learn) hears about picks made on the board, not the ones it asked for itself.
    if (onPick && !(o && o.silent)) { try { onPick(next); } catch (e) { if (root.LabDiag) root.LabDiag.log('ui', 'A page could not follow the board selection.', String(e), 'error'); } }
    if (next && o && o.focus) { const t = $('#hudCardTitle'); if (t) t.focus(); }
  }

  // ---------------- 3D ----------------
  function buildCallouts() {
    const layer = $('#hudCallouts');
    layer.innerHTML = '';
    callouts = []; calloutOrder = [];
    if (!board || !schema) return;
    for (const c of schema.components) {
      const anchor = board.anchors.get(c.id);
      if (!c.callout || !anchor) continue;
      const el = doc.createElement('button');
      el.type = 'button'; el.className = 'hud-callout';
      el.setAttribute('data-comp', c.id); el.setAttribute('aria-pressed', 'false');
      el.textContent = c.callout.title;
      layer.appendChild(el);
      callouts.push({ el: el, anchor: anchor, x: -1, y: -1, w: 0, h: 0, shown: true });
    }
    calloutOrder = callouts.slice();
  }
  function placeCallouts() {
    if (!engine || !callouts.length) return;
    const w = engine.canvas.clientWidth, h = engine.canvas.clientHeight;
    engine.camera.updateMatrixWorld();   // the rig has just moved the camera; project with this frame's matrices
    let moved = false;
    // Every named part sits on the top face. From below the board hides them, so their badges go too.
    const above = engine.camera.position.y > 0;
    for (let i = 0; i < callouts.length; i++) {
      const c = callouts[i];
      proj.copy(c.anchor).project(engine.camera);
      const shown = above && proj.z > -1 && proj.z < 1 && Math.abs(proj.x) < 1.02 && Math.abs(proj.y) < 1.02;
      const x = Math.round((proj.x * 0.5 + 0.5) * w), y = Math.round((-proj.y * 0.5 + 0.5) * h);
      if (shown !== c.shown || x !== c.x || y !== c.y) moved = true;
      c.shown = shown; c.x = x; c.y = y;
    }
    if (!moved) return;
    // Badges that would overlap are lifted, lowest on screen first, and their leader line grows to match.
    calloutOrder.sort(byScreenY);
    let n = 0;
    for (let i = 0; i < calloutOrder.length; i++) {
      const c = calloutOrder[i];
      // A hidden badge cannot hold focus. The canvas takes it, so the keyboard still orbits back to the top face.
      if (!c.shown && doc.activeElement === c.el) engine.canvas.focus({ preventScroll: true });
      c.el.style.visibility = c.shown ? '' : 'hidden';
      if (!c.shown) continue;
      if (!c.w) { c.w = c.el.offsetWidth; c.h = c.el.offsetHeight; }
      const l = c.x - c.w / 2 - 3, r = c.x + c.w / 2 + 3;
      let lift = 9;
      for (let tries = 0; tries < 12; tries++) {
        const b = c.y - lift, t = b - c.h - 3;
        let clash = false;
        for (let k = 0; k < n; k++) { const q = placedPool[k]; if (l < q.r && r > q.l && t < q.b && b > q.t) { clash = true; break; } }
        if (!clash) break;
        lift += c.h + 5;
      }
      const slot = placedPool[n] || (placedPool[n] = { l: 0, r: 0, t: 0, b: 0 });
      slot.l = l; slot.r = r; slot.b = c.y - lift; slot.t = c.y - lift - c.h - 3;
      n++;
      c.el.style.transform = 'translate(' + c.x + 'px,' + (c.y - lift) + 'px) translate(-50%,-100%)';
      c.el.style.setProperty('--lead', lift + 'px');
    }
  }
  /** @param {{ y: number }} p @param {{ y: number }} q */
  function byScreenY(p, q) { return q.y - p.y; }
  /** The level each on-board LED was last drawn at, for tests and diagnostics. */
  /** @type {Record<string, number>} */ const ledNow = {};
  function updateLeds() {
    if (!board || !schema) return;
    const b = bridge();
    for (const c of schema.components) {
      if (c.kind !== 'led') continue;
      let level = 0;
      if (c.litBy && b) {
        const slot = slotOf(c.litBy);
        if (slot >= 0) {
          const duty = b.telemetry.pwmDuties[slot];
          level = duty >= 0 ? duty : Math.max(0, Math.min(1, b.telemetry.voltages[slot] / 3.3));
        }
      } else if (c.litByState && b) {
        slotOf('');                                   // refreshes which workbench part this board is
        const slot = livePart ? b.telemetry.boardLedIndexMap.get(livePart) : undefined;
        level = slot === undefined ? 0 : b.telemetry.boardLeds[slot];
      } else if (c.litWhenRunning) level = running && runBoard === schema.id ? 1 : 0;
      board.setLed(c.id, level);
      ledNow[c.id] = level;
    }
  }
  // ---------------- dimension lines ----------------
  /** @type {any} */ let dims = null;
  let dimsOn = true;
  /** @type {{ el: HTMLElement, at: any, x: number, y: number, shown: boolean }[]} */
  let dimLabels = [];
  /** @type {MutationObserver | null} */ let themeWatch = null;
  const inkColour = () => root.getComputedStyle(doc.documentElement).getPropertyValue('--hud-ink').trim();
  function buildDims() {
    const L = Lab3D(), layer = $('#hudDimLabels');
    if (dims) { dims.dispose(); dims = null; }
    layer.textContent = ''; dimLabels = [];
    if (!L.dimensions || !schema) return;
    dims = L.dimensions.create(engine, schema, inkColour());
    dims.setVisible(dimsOn);
    for (const d of dims.labels) {
      const el = doc.createElement('span');
      el.className = 'hud-dim'; el.textContent = d.text; el.setAttribute('data-dim', d.id);
      layer.appendChild(el);
      dimLabels.push({ el: el, at: d.at, x: -1, y: -1, shown: true });
    }
    layer.hidden = !dimsOn;
    // The lines take the sheet's ink colour, so they follow a change of theme.
    if (!themeWatch && root.MutationObserver) {
      themeWatch = new root.MutationObserver(() => { if (dims) dims.setColour(inkColour()); });
      /** @type {MutationObserver} */ (themeWatch).observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    }
  }
  /** Hang each figure on the middle of its dimension line. Runs after placeCallouts(), which has updated the camera matrices. */
  function placeDims() {
    if (!dims || !dimsOn || !engine) return;
    const w = engine.canvas.clientWidth, h = engine.canvas.clientHeight;
    for (let i = 0; i < dimLabels.length; i++) {
      const d = dimLabels[i];
      proj.copy(d.at).project(engine.camera);
      const shown = proj.z > -1 && proj.z < 1 && Math.abs(proj.x) < 1 && Math.abs(proj.y) < 1;
      const x = Math.round((proj.x * 0.5 + 0.5) * w), y = Math.round((-proj.y * 0.5 + 0.5) * h);
      if (shown === d.shown && x === d.x && y === d.y) continue;
      d.shown = shown; d.x = x; d.y = y;
      d.el.style.visibility = shown ? '' : 'hidden';
      d.el.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-50%)';
    }
  }
  /** @param {boolean} on */
  function setDims(on) {
    dimsOn = !!on;
    if (dims) dims.setVisible(dimsOn);
    if (host) $('#hudDimLabels').hidden = !dimsOn;
    for (const d of dimLabels) { d.x = -1; d.y = -1; }   // so the next frame places them afresh
  }

  function onFrame(/** @type {number} */ dt) {
    rig.update(dt);
    if (ring) ring.update(dt);
    updateLeds();
    placeCallouts();
    placeDims();
    liveClock += dt;
    if (liveClock >= 0.1) { liveClock = 0; updateLive(false); }
  }
  function syncViewButtons() {
    if (!host) return;
    const moved = !rig;
    host.querySelectorAll('[data-view]').forEach((el) => el.setAttribute('aria-pressed', String(!moved && el.getAttribute('data-view') === viewName)));
    $('#hudAuto').setAttribute('aria-pressed', String(!!(rig && rig.isAutoRotating())));
    $('#hudXray').setAttribute('aria-pressed', String(xray));
    $('#hudDims').setAttribute('aria-pressed', String(dimsOn));
    $('#hudXrayNote').hidden = !xray;
  }
  let viewName = 'hero';

  function buildBoard() {
    const L = Lab3D();
    if (board) { board.dispose(); board = null; }
    if (materials) { materials.dispose(); materials = null; }
    schema = L.schema.get(boardId);
    if (!schema) throw new Error('no board schema for ' + boardId);
    materials = L.createMaterials(engine, lighting.envIntensity);
    board = L.buildBoard(schema, { engine: engine, materials: materials });
    engine.scene.add(board.group);
    board.setXray(xray);
    // The camera frames the board and the dimension lines drawn around it, so the figures are never cut off.
    const reach = L.dimensions ? L.dimensions.OFFSET_MM + 2 : 0;
    rig.frame(board.bounds.clone().expandByVector(new engine.THREE.Vector3(reach, 0, reach)));
    engine.resize();
    viewName = 'hero';
    rig.preset('hero', true);
    buildCallouts();
    buildDims();
    engine.canvas.setAttribute('aria-label', '3D view of the ' + schema.title + '. Arrow keys orbit, plus and minus zoom, Home resets. Every part and pin is also a button on this page.');
  }

  function pick(/** @type {PointerEvent | MouseEvent} */ ev) {
    if (!engine || !board) return null;
    const r = engine.canvas.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, engine.camera);
    const hits = raycaster.intersectObjects([board.pinTops].concat(board.pickables), false);
    if (!hits.length) return null;
    const hit = hits[0];
    if (hit.object === board.pinTops) {
      const p = board.pins[hit.instanceId];
      return p ? { kind: /** @type {'pin'} */ ('pin'), id: String(p.name) } : null;
    }
    const id = hit.object.userData.componentId;
    return id ? { kind: /** @type {'component'} */ ('component'), id: String(id) } : null;
  }

  function wireCanvas() {
    const canvas = engine.canvas;
    let downX = 0, downY = 0;
    const down = (/** @type {PointerEvent} */ e) => { downX = e.clientX; downY = e.clientY; };
    const up = (/** @type {PointerEvent} */ e) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;   // that was a drag, not a click
      const hit = pick(e);
      if (hit) select(hit, {});
    };
    const dbl = (/** @type {MouseEvent} */ e) => {
      const hit = pick(e);
      if (hit) select(hit, { camera: true });
      else rig.fitAll();
    };
    const key = (/** @type {KeyboardEvent} */ e) => {
      const step = 0.12;
      if (e.key === 'ArrowLeft') rig.nudge(-step, 0, 1);
      else if (e.key === 'ArrowRight') rig.nudge(step, 0, 1);
      else if (e.key === 'ArrowUp') rig.nudge(0, -step, 1);
      else if (e.key === 'ArrowDown') rig.nudge(0, step, 1);
      else if (e.key === '+' || e.key === '=') rig.nudge(0, 0, 0.88);
      else if (e.key === '-' || e.key === '_') rig.nudge(0, 0, 1.14);
      else if (e.key === 'Home') { viewName = 'hero'; rig.preset('hero'); }
      else return;
      e.preventDefault();
      syncViewButtons();
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('dblclick', dbl);
    canvas.addEventListener('keydown', key);
    canvasOffs.push(() => {
      canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('dblclick', dbl); canvas.removeEventListener('keydown', key);
    });
  }

  /** Free everything the 3D view owns. Safe to call in any state. */
  function teardown3d() {
    for (const off of canvasOffs.splice(0)) { try { off(); } catch (e) { /* listener already gone */ } }
    if (dims) { try { dims.dispose(); } catch (e) { /* partly built */ } dims = null; }
    if (themeWatch) { themeWatch.disconnect(); themeWatch = null; }
    dimLabels = [];
    if (host) { const dl = host.querySelector('#hudDimLabels'); if (dl) dl.textContent = ''; }
    if (board) { try { board.dispose(); } catch (e) { /* partly built */ } board = null; }
    if (materials) { try { materials.dispose(); } catch (e) { /* partly built */ } materials = null; }
    if (rig) { try { rig.dispose(); } catch (e) { /* partly built */ } rig = null; }
    if (ring) { try { ring.dispose(); } catch (e) { /* partly built */ } ring = null; }
    if (lighting) { try { lighting.dispose(); } catch (e) { /* partly built */ } lighting = null; }
    if (engine) { try { engine.dispose(); } catch (e) { /* partly built */ } engine = null; }
    callouts = []; calloutOrder = [];
    if (host) { const layer = host.querySelector('#hudCallouts'); if (layer) layer.textContent = ''; }
  }

  function toFallback(/** @type {string} */ why, /** @type {unknown} */ detail) {
    teardown3d();
    fallback = why;
    if (root.LabDiag) root.LabDiag.log('webgl', 'The 3D board is unavailable (' + why + '). The parts and pins list is shown instead.', detail, 'warn');
    if (!host) return;
    host.classList.add('is-fallback');
    $('#hudLoading').hidden = true;
    $('#hudViews').hidden = true;
    notice(why === 'webgl2-unavailable'
      ? 'This browser cannot show the 3D board (WebGL2 is not available). Every part and pin is listed here instead.'
      : 'The 3D board could not be loaded. Every part and pin is listed here instead.');
    const L = Lab3D();
    schema = L && L.schema ? L.schema.get(boardId) : null;
    renderIndex();
  }

  function boot() {
    if (booting) return booting;
    const gen = ++bootGen;
    // dispose() bumps bootGen. A boot that was waiting on a script must then stop without touching the page.
    const current = () => gen === bootGen && !!host;
    booting = (async () => {
      try {
        await loadScript(THREE_SRC);
        await loadScript(ORBIT_SRC);
      } catch (e) { if (current()) toFallback('script-load-failed', String(e)); return; }
      if (!current()) return;
      const L = Lab3D();
      try {
        engine = L.createEngine(/** @type {HTMLCanvasElement} */ ($('#hudCanvas')), {
          search: root.location.search,
          onLost: () => notice('The 3D view paused because the browser reclaimed the graphics context. It will come back by itself.'),
          onRestored: () => { try { lighting.dispose(); lighting = L.setupLighting(engine); buildBoard(); select(selected, { fromChallenge: !!intercept, silent: true }); notice(''); } catch (e) { toFallback('restore-failed', String(e)); } },
        });
      } catch (e) {
        toFallback(String(e && /** @type {any} */ (e).message) === 'webgl2-unavailable' ? 'webgl2-unavailable' : 'engine-failed', String(e));
        return;
      }
      try {
        const T = engine.THREE;
        raycaster = new T.Raycaster(); ndc = new T.Vector2(); proj = new T.Vector3();
        lighting = L.setupLighting(engine);
        rig = L.createCameraRig(engine);
        ring = L.fx.createRing(engine);
        buildBoard();
        wireCanvas();
        engine.onFrame(onFrame);
        $('#hudLoading').hidden = true;
        renderIndex();
        syncViewButtons();
        if (visible) engine.start();
      } catch (e) {
        toFallback('engine-failed', String(e));   // frees the rig, lights, board, and engine made so far
      }
    })();
    return booting;
  }

  function onClick(/** @type {MouseEvent} */ e) {
    const t = /** @type {HTMLElement} */ (e.target);
    if (!t || !t.closest) return;
    const pinEl = t.closest('[data-pin]'), compEl = t.closest('[data-comp]'), viewEl = t.closest('[data-view]');
    if (t.closest('#hudCardClose')) { select(null, {}); return; }
    if (pinEl) { select({ kind: 'pin', id: String(pinEl.getAttribute('data-pin')) }, { camera: true, focus: true }); return; }
    if (compEl) { select({ kind: 'component', id: String(compEl.getAttribute('data-comp')) }, { camera: true, focus: true }); return; }
    if (!rig || !board) return;
    if (viewEl) { viewName = String(viewEl.getAttribute('data-view')); rig.setAutoRotate(false); rig.preset(viewName); }
    else if (t.closest('#hudAuto')) rig.setAutoRotate(!rig.isAutoRotating());
    else if (t.closest('#hudFit')) rig.fitAll();
    else if (t.closest('#hudReset')) { viewName = 'hero'; rig.setAutoRotate(false); select(null, {}); rig.preset('hero'); }
    else if (t.closest('#hudXray')) { xray = !xray; board.setXray(xray); }
    else if (t.closest('#hudDims')) setDims(!dimsOn);
    else return;
    syncViewButtons();
  }

  const api = {
    /** @param {HTMLElement} el the #hudBoards section */
    mount(el) {
      if (host) return;
      host = el;
      host.innerHTML = markup();
      host.addEventListener('click', onClick);
      const b = bridge();
      if (b) {
        offs.push(b.on('lifecycle', (ev) => {
          running = ev.payload.state === 'running';
          runBoard = running && root.Boards && root.app && root.app.proj ? String(root.Boards.boardKind(root.app.proj)) : '';
        }, { replay: true }));
      }
    },
    show() {
      visible = true;
      if (fallback) return;
      boot().then(() => { if (visible && engine) engine.start(); });
    },
    hide() { visible = false; if (engine) engine.stop(); },
    /** @param {Lab.BoardId} id */
    setBoard(id) {
      if (id !== 'esp32' && id !== 'pico') return;
      if (id === boardId && (board || fallback)) return;
      boardId = id;
      selected = null;
      if (fallback) { const L = Lab3D(); schema = L && L.schema ? L.schema.get(boardId) : null; renderIndex(); renderCard(); return; }
      if (!engine || !rig) return;
      try { buildBoard(); renderIndex(); renderCard(); syncViewButtons(); }
      catch (e) { toFallback('engine-failed', String(e)); }
    },
    select: select,
    /**
     * Hand every pick (3D click, callout, list button) to a challenge instead of opening the info card.
     * Callout badges are hidden while it is set, since they name the parts. Pass null to end it.
     * @param {((target: { kind: 'pin' | 'component', id: string }) => void) | null} fn
     */
    setChallenge(fn) {
      intercept = fn;
      selected = null;
      if (host) { host.classList.toggle('is-quiz', !!fn); const card = host.querySelector('#hudCard'); if (card) (/** @type {HTMLElement} */ (card)).hidden = true; }
      if (board) { board.highlightPin(null); board.highlightComponent(null); }
      if (host) host.querySelectorAll('[aria-pressed="true"][data-pin],[aria-pressed="true"][data-comp]').forEach((el) => el.setAttribute('aria-pressed', 'false'));
    },
    /** Tell a page about every pick made on the board (3D click, callout, list). Pass null to stop. @param {((target: { kind: 'pin' | 'component', id: string } | null) => void) | null} fn */
    onPick(fn) { onPick = fn; },
    /** Highlight a target for the challenge, with no info card. @param {{ kind: 'pin' | 'component', id: string } | null} target @param {boolean} [camera] */
    mark(target, camera) { select(target, { fromChallenge: true, camera: !!camera }); },
    /** An expanding ring at a target. @param {{ kind: 'pin' | 'component', id: string }} target @param {number} hex */
    burst(target, hex) {
      if (!ring || !board) return false;
      const at = target.kind === 'pin' ? board.pinWorld(target.id) : board.anchors.get(target.id);
      if (!at) return false;
      ring.burst(at, hex, target.kind === 'pin' ? 5 : 9);
      return true;
    },
    /** The board being shown. */
    schema: () => schema,
    ringActive: () => !!(ring && ring.active()),
    /** Where a pin or part is on screen, in client pixels, or null when it is not drawn. @param {{ kind: 'pin' | 'component', id: string }} what */
    screenOf(what) {
      if (!engine || !board || !what) return null;
      const point = what.kind === 'pin' ? board.pinWorld(what.id) : board.anchors.get(what.id);
      if (!point) return null;
      engine.camera.updateMatrixWorld();
      proj.copy(point).project(engine.camera);
      const r = engine.canvas.getBoundingClientRect();
      return { x: r.left + (proj.x * 0.5 + 0.5) * r.width, y: r.top + (-proj.y * 0.5 + 0.5) * r.height };
    },
    /** Render one frame and count the canvas pixels that are not empty. A diagnostic for "is the board really drawn". */
    sample() {
      if (!engine || engine.isLost()) return { ok: false, filled: 0, total: 0 };
      engine.renderOnce();
      const gl = engine.renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      const px = new Uint8Array(w * h * 4), n = 48;
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);   // one read, straight after the render
      let filled = 0;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const at = (Math.floor((j + 0.5) * h / n) * w + Math.floor((i + 0.5) * w / n)) * 4;
          if (px[at + 3] > 8) filled++;
        }
      }
      return { ok: true, filled: filled, total: n * n };
    },
    state() {
      return {
        ready: !!(engine && board), board: boardId, fallback: fallback, visible: visible, xray: xray,
        view: viewName, autoRotate: !!(rig && rig.isAutoRotating()), selected: selected,
        softGL: engine ? engine.softGL : null, hasEnv: lighting ? lighting.hasEnv : false,
        callouts: callouts.length, stats: engine ? engine.stats() : null,
        materials: materials ? materials.count() : 0, leds: Object.assign({}, ledNow),
      };
    },
    dispose() {
      bootGen++;   // cancels a boot that is still loading scripts
      for (const off of offs.splice(0)) off();
      teardown3d();
      if (host) { host.removeEventListener('click', onClick); host.innerHTML = ''; host = null; }
      liveRows = []; booting = null; visible = false; fallback = ''; selected = null; schema = null;
    },
  };
  root.HudExplorer = api;
})(typeof window !== 'undefined' ? window : globalThis);
