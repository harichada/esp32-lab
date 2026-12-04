/* The one place app.js talks to the bridge. Every call is a thin copy of state the app
 * already holds. With the glass HUD off this file is not loaded and app.js skips the calls. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const bridge = /** @type {Lab.Bridge} */ (root.LabStateBridge);
  if (!bridge || !root.LabTelemetry) return;

  /** @type {ReturnType<typeof import('./telemetry.js').createPublisher> | null} */
  let publisher = null;
  let rev = 0, lastBoard = '', faulted = false, warnSig = '\u0000';
  const KIND = { busy: 'compiling', run: 'running', err: 'error', error: 'error' };

  function boardOf(/** @type {any} */ proj) {
    const Boards = root.Boards;
    const id = Boards && Boards.boardKind ? Boards.boardKind(proj) : 'esp32';
    return /** @type {Lab.BoardId} */ (id === 'pico' ? 'pico' : 'esp32');
  }
  function hasBoard(/** @type {any} */ proj) {
    return !!(proj && proj.parts && proj.parts.some((/** @type {any} */ p) => p && (p.type === 'esp32' || p.type === 'pico')));
  }

  /** @type {any} */
  const api = {
    /** Called once per animation frame from the app loop. */
    frame(/** @type {any} */ app) {
      if (!app || !app.sim || !app.proj) return;
      if (!publisher) {
        const P = root.Parts;
        if (!P || !P.T) return;
        publisher = root.LabTelemetry.createPublisher(bridge.telemetry, {
          espGpio: P.espGpio,
          hasBoardLed: (/** @type {any} */ part) => part.type === 'pico',
          // A breadboard lists every hole as a pin: hundreds of slots that no consumer reads. Wires and part legs already carry those nets.
          pinsOf: (/** @type {any} */ part) => { if (part.type === 'breadboard') return []; const d = P.T[part.type]; try { return d && d.pins ? d.pins(part) : []; } catch (e) { return []; } },
        });
      }
      if (!publisher) return;
      const before = bridge.telemetry.rev;
      // This runs inside the app's main loop. A fault here must cost one frame of telemetry, never the simulator.
      try { publisher.publish(app.sim, app.proj); }
      catch (e) {
        if (!faulted && root.LabDiag) root.LabDiag.log('bridge', 'Telemetry could not be read this frame. Live values in the board explorer may be stale.', String(e), 'error');
        faulted = true;
        return;
      }
      if (bridge.telemetry.rev !== before) {
        if (publisher.overflowed() && root.LabDiag) root.LabDiag.log('bridge', 'This circuit has more pins than the telemetry buffers hold. Some live values are missing.', { pins: bridge.telemetry.pinCount }, 'warn');
        api.changed(app);
      }
    },
    status(/** @type {string} */ kind, /** @type {string} */ text, /** @type {any} */ app) {
      const state = /** @type {Lab.EventPayloads['lifecycle']['state']} */ (KIND[/** @type {keyof typeof KIND} */ (kind)] || 'idle');
      const run = app && app.run;
      bridge.emit('lifecycle', { state: state, kind: run && (run.kind === 'qemu' || run.kind === 'js' || run.kind === 'rp2040') ? run.kind : null, text: String(text == null ? '' : text) });
    },
    serial(/** @type {string} */ text) { bridge.emit('serial', { text: String(text) }); },
    warnings(/** @type {{ id?: string, msg: string }[]} */ list) {
      // The app repaints its warning list several times a second. Only a changed list is an event.
      const items = (list || []).map((w) => ({ partId: w && w.id ? String(w.id) : null, text: String((w && w.msg) || '') }));
      const sig = items.map((w) => (w.partId || '') + '\u0001' + w.text).join('\u0002');
      if (sig === warnSig) return;
      warnSig = sig;
      bridge.emit('warnings', { items: items });
    },
    selected(/** @type {any} */ sel) {
      bridge.emit('selection', { partId: sel && sel.part ? String(sel.part) : null, wireId: sel && sel.wire ? String(sel.wire) : null });
    },
    changed(/** @type {any} */ app) {
      const proj = app && app.proj;
      if (!proj || !proj.parts || !proj.wires) return;
      const board = hasBoard(proj) ? boardOf(proj) : null;
      if (board !== lastBoard) { lastBoard = board || ''; bridge.setContext({ boardId: board }); }
      bridge.emit('netlist', { parts: proj.parts.length, wires: proj.wires.length, rev: ++rev, board: board });
    },
  };
  /** Which inputs a command may change: only a sensor's own stimulus keys, never an arbitrary property. */
  function allowed(/** @type {any} */ part, /** @type {string} */ key) {
    const S = root.LabStimuli, P = root.Parts;
    const spec = S && P && P.T ? S.forPart(part, P.T[part.type]) : null;
    if (!spec) return null;
    const slider = spec.sliders.find((/** @type {{ key: string }} */ s) => s.key === key);
    if (slider) return slider;
    return spec.toggle && spec.toggle.key === key ? { key: key, bool: true } : null;
  }
  bridge.handle('setProp', (c) => {
    const app = root.app;
    const part = app && app.proj && app.proj.parts ? app.proj.parts.find((/** @type {any} */ p) => p.id === c.partId) : null;
    if (!part || !app.cmd || !app.cmd.setProp) return false;
    const rule = allowed(part, c.key);
    if (!rule) return false;
    let value = c.value;
    if (rule.bool) { if (typeof value !== 'boolean') return false; }
    else { if (typeof value !== 'number') return false; value = Math.max(rule.min, Math.min(rule.max, value)); }
    if (!app.cmd.setProp(c.partId, c.key, value)) return false;
    bridge.emit('stimulus', { partId: c.partId, key: c.key, value: value });
    return true;
  });
  bridge.handle('press', (c) => {
    const app = root.app, P = root.Parts;
    const part = app && app.proj && app.proj.parts ? app.proj.parts.find((/** @type {any} */ p) => p.id === c.partId) : null;
    const def = part && P && P.T ? P.T[part.type] : null;
    if (!part || !def || !def.interactive || !app.editor || !app.editor.hooks || !app.editor.hooks.press) return false;
    // The same rule as the 2D editor and the 3D view: a part is pressed only while a run is live. A release always goes through.
    const H = app.editor.hooks;
    if (c.down && typeof H.running === 'function' && !H.running()) return false;
    H.press(part, c.down);
    return true;
  });
  api.mission = (/** @type {string | null} */ id, /** @type {string | null} */ step) => { bridge.emit('mission', { id: id, step: step }); };
  root.LabAdapter = api;
})(typeof window !== 'undefined' ? window : globalThis);
