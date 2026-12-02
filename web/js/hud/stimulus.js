/* Environment Stimulus: a floating panel for the selected sensor. Its sliders, switch, and
 * buttons change the sensor's surroundings by sending setProp and press commands over the
 * bridge. Those commands set the same properties the part's emulator reads, so what the
 * firmware sees is what the panel shows. Everything here works from the keyboard. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const doc = /** @type {Document} */ (root.document);
  const STEPS = 1000;
  const esc = (/** @type {unknown} */ s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => (/** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }))[c]);

  /** @type {HTMLElement | null} */ let panel = null;
  /** @type {any} */ let spec = null;
  let partId = '', dismissed = '', timer = 0, shakeTimer = 0, held = '', pulseTimer = 0;
  /** @type {(() => void) | null} */ let shakeUndo = null;
  /** @type {(() => void)[]} */ const offs = [];

  const bridge = () => /** @type {Lab.Bridge | null} */ (root.LabStateBridge || null);
  const S = () => root.LabStimuli;
  function part() {
    const a = root.app;
    return a && a.proj && a.proj.parts ? a.proj.parts.find((/** @type {any} */ p) => p.id === partId) : null;
  }
  /** @param {string} key @param {number | boolean} value @param {string} [id] the part, when it is not the selected one */
  function send(key, value, id) { const b = bridge(); return b ? b.command('setProp', { partId: id || partId, key: key, value: value }) : false; }
  /** @param {{ digits: number, unit: string }} s @param {number} v */
  const text = (s, v) => (+v).toFixed(s.digits) + (s.unit ? ' ' + s.unit : '');

  function render() {
    if (!panel) return;
    const p = part();
    if (!p || !spec) { panel.hidden = true; panel.textContent = ''; return; }
    const P = root.Parts, def = P && P.T ? P.T[p.type] : null;
    let html = '<button type="button" class="hud-x" id="hudStimClose" aria-label="Close environment controls">×</button>' +
      '<h3 id="hudStimTitle">Environment <span>' + esc(p.id) + '</span></h3>' +
      '<p class="hud-stim-sub">' + esc(String((def && def.label) || p.type)) + ' · ' + esc(spec.title) + '</p>';
    if (spec.tilt) {
      html += '<div class="hud-stim-row"><label for="hudStimPitch">Pitch</label><input type="range" id="hudStimPitch" data-tilt="pitch" min="-80" max="80" step="1"><output for="hudStimPitch"></output></div>' +
        '<div class="hud-stim-row"><label for="hudStimRoll">Roll</label><input type="range" id="hudStimRoll" data-tilt="roll" min="-80" max="80" step="1"><output for="hudStimRoll"></output></div>';
    }
    for (const s of spec.sliders) {
      const id = 'hudStim_' + s.key;
      html += '<div class="hud-stim-row"><label for="' + id + '">' + esc(s.label) + '</label>' +
        '<input type="range" id="' + id + '" data-key="' + esc(s.key) + '" min="0" max="' + STEPS + '" step="1"><output for="' + id + '"></output></div>';
    }
    if (spec.toggle) html += '<label class="hud-stim-toggle"><input type="checkbox" id="hudStimToggle" data-toggle="' + esc(spec.toggle.key) + '"> ' + esc(spec.toggle.label) + '</label>';
    html += '<div class="hud-stim-actions">';
    if (spec.pulse) html += '<button type="button" class="hud-chip" id="hudStimPulse">' + esc(spec.pulse.label) + '</button>';
    if (spec.shake) html += '<button type="button" class="hud-chip" id="hudStimShake">Shake</button><button type="button" class="hud-chip" id="hudStimLevel">Lay flat</button>';
    html += '</div><p class="hud-stim-note">' + esc(spec.note) + (spec.pulse ? ' The button acts while a run is live.' : '') + '</p>';
    panel.innerHTML = html;
    panel.hidden = false;
    sync(true);
  }

  /** Copy the part's current values into the controls. A control being dragged is left alone. */
  function sync(/** @type {boolean} */ all) {
    const p = part();
    if (!panel || panel.hidden || !p || !spec) return;
    const active = doc.activeElement;
    for (const s of spec.sliders) {
      const el = /** @type {HTMLInputElement | null} */ (panel.querySelector('[data-key="' + s.key + '"]'));
      if (!el) continue;
      const v = +p.props[s.key], shown = String(Math.round(S().toUnit(s, v) * STEPS));
      if ((all || el !== active) && el.value !== shown) el.value = shown;
      const label = text(s, v), out = /** @type {HTMLElement} */ (el.nextElementSibling);
      if (out.textContent !== label) { out.textContent = label; el.setAttribute('aria-valuetext', label); }
    }
    if (spec.toggle) {
      const el = /** @type {HTMLInputElement | null} */ (panel.querySelector('#hudStimToggle'));
      const on = p.props[spec.toggle.key] === true || p.props[spec.toggle.key] === 'true';
      if (el && el.checked !== on) el.checked = on;
    }
    if (spec.tilt) {
      const a = S().attitude(+p.props.ax || 0, +p.props.ay || 0, p.props.az === undefined ? 1 : +p.props.az);
      for (const k of ['pitch', 'roll']) {
        const el = /** @type {HTMLInputElement | null} */ (panel.querySelector('[data-tilt="' + k + '"]'));
        if (!el) continue;
        const v = Math.round(/** @type {any} */ (a)[k]), label = v + '°';
        if ((all || el !== active) && el.value !== String(v)) el.value = String(v);
        const out = /** @type {HTMLElement} */ (el.nextElementSibling);
        if (out.textContent !== label) { out.textContent = label; el.setAttribute('aria-valuetext', label); }
      }
    }
  }

  function onInput(/** @type {Event} */ e) {
    const el = /** @type {HTMLInputElement} */ (e.target);
    if (!el || !spec || !panel) return;
    if (el.dataset.key) {
      const s = spec.sliders.find((/** @type {{ key: string }} */ q) => q.key === el.dataset.key);
      if (s) send(s.key, S().fromUnit(s, +el.value / STEPS));
    } else if (el.dataset.toggle) send(el.dataset.toggle, el.checked);
    else if (el.dataset.tilt) {
      const pitch = +(/** @type {HTMLInputElement} */ (panel.querySelector('[data-tilt="pitch"]'))).value;
      const roll = +(/** @type {HTMLInputElement} */ (panel.querySelector('[data-tilt="roll"]'))).value;
      const g = S().gravity(pitch, roll);
      send('ax', Math.round(g.ax * 100) / 100); send('ay', Math.round(g.ay * 100) / 100); send('az', Math.round(g.az * 100) / 100);
    }
    sync(false);
  }

  /** Hold or release the part's button. A release always goes to the part that was pressed. @param {boolean} down */
  function press(down) {
    const b = bridge();
    if (!b) return;
    if (down) { if (held) b.command('press', { partId: held, down: false }); held = partId; b.command('press', { partId: held, down: true }); }
    else if (held) { b.command('press', { partId: held, down: false }); held = ''; }
  }
  /** Let go of everything this panel is holding or has in motion. Called when the selection changes. */
  function settle() {
    if (pulseTimer) { root.clearTimeout(pulseTimer); pulseTimer = 0; }
    press(false);
    if (shakeTimer) { root.clearTimeout(shakeTimer); shakeTimer = 0; }
    if (shakeUndo) { const undo = shakeUndo; shakeUndo = null; undo(); }
  }
  /** A short burst of rotation and jolts on the gyro and accelerometer, then the values it started from. */
  function shake() {
    const p = part();
    if (!p || shakeTimer) return;
    const keys = ['gx', 'gy', 'gz', 'ax'], before = keys.map((k) => +p.props[k] || 0), id = partId;
    const beats = [[180, -140, 90, 0.6], [-200, 160, -120, -0.5], [150, -90, 140, 0.4], [-120, 100, -60, -0.3]];
    let i = 0;
    // However the shake ends, the sensor gets back the values it had before.
    shakeUndo = () => { keys.forEach((k, n) => send(k, before[n], id)); };
    const step = () => {
      if (i < beats.length) { keys.forEach((k, n) => send(k, beats[i][n], id)); i++; shakeTimer = root.setTimeout(step, 120); }
      else { shakeTimer = 0; const undo = shakeUndo; shakeUndo = null; if (undo) undo(); sync(true); }
    };
    step();
  }

  function onClick(/** @type {MouseEvent} */ e) {
    const t = /** @type {HTMLElement} */ (e.target);
    if (!t || !t.closest) return;
    if (t.closest('#hudStimClose')) { dismissed = partId; show(''); return; }
    if (t.closest('#hudStimShake')) shake();
    else if (t.closest('#hudStimLevel')) { send('ax', 0); send('ay', 0); send('az', 1); send('gx', 0); send('gy', 0); send('gz', 0); sync(true); }
    // A keyboard "click" on the pulse button has no press and release of its own, so it is one timed pulse.
    else if (t.closest('#hudStimPulse') && e.detail === 0 && spec && spec.pulse) { press(true); if (pulseTimer) root.clearTimeout(pulseTimer); pulseTimer = root.setTimeout(() => { pulseTimer = 0; press(false); }, spec.pulse.ms); }
  }
  function onPointer(/** @type {PointerEvent} */ e) {
    const t = /** @type {HTMLElement} */ (e.target);
    if (e.type !== 'pointerdown') { press(false); return; }   // up or cancel, wherever it lands
    if (e.button !== 0 || !t || !t.closest || !t.closest('#hudStimPulse')) return;
    press(true);
  }

  /** @param {string} id the selected part, or '' */
  function show(id) {
    const a = root.app, P = root.Parts;
    const p = id && a && a.proj ? a.proj.parts.find((/** @type {any} */ q) => q.id === id) : null;
    const next = p && P && P.T && S() ? S().forPart(p, P.T[p.type]) : null;
    if (id !== dismissed) dismissed = '';
    if (id === partId && spec && next && id !== dismissed) { sync(false); return; }
    settle();   // the selection is changing: release a held button and finish a shake on the part they belong to
    // Phones keep the legacy Inspector for these values.
    if (!next || id === dismissed || doc.body.classList.contains('m')) { partId = ''; spec = null; render(); return; }
    partId = id; spec = next;
    render();
  }

  const api = {
    /** @param {HTMLElement} parent the element the panel floats inside */
    mount(parent) {
      if (panel) return;
      panel = doc.createElement('div');
      panel.id = 'hudStim';
      panel.className = 'hud-panel hud-stim';
      panel.setAttribute('role', 'region');
      panel.setAttribute('aria-labelledby', 'hudStimTitle');
      panel.hidden = true;
      parent.appendChild(panel);
      panel.addEventListener('input', onInput);
      panel.addEventListener('click', onClick);
      panel.addEventListener('pointerdown', onPointer);
      panel.addEventListener('pointerup', onPointer);
      panel.addEventListener('pointercancel', onPointer);
      panel.addEventListener('pointerleave', () => press(false));
      const b = bridge();
      if (b) {
        offs.push(b.on('selection', (ev) => show(ev.payload.partId || ''), { replay: true }));
        offs.push(b.on('stimulus', (ev) => { if (ev.payload.partId === partId) sync(false); }));
        offs.push(b.on('netlist', () => { if (partId && !part()) show(''); }));
      }
      // The Inspector can change the same values; pick those up too.
      timer = root.setInterval(() => sync(false), 250);
    },
    show: show,
    state: () => ({ open: !!(panel && !panel.hidden), partId: partId, type: spec ? spec.type : '' }),
    dispose() {
      for (const off of offs.splice(0)) off();
      settle();
      if (timer) root.clearInterval(timer);
      if (panel) panel.remove();
      panel = null; spec = null; partId = ''; timer = 0; shakeTimer = 0;
    },
  };
  root.HudStimulus = api;
})(typeof window !== 'undefined' ? window : globalThis);
