/* The one place app.js talks to the bridge. Every call is a thin copy of state the app
 * already holds. With the glass HUD off this file is not loaded and app.js skips the calls. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const bridge = /** @type {Lab.Bridge} */ (root.LabStateBridge);
  if (!bridge || !root.LabTelemetry) return;

  /** @type {ReturnType<typeof import('./telemetry.js').createPublisher> | null} */
  let publisher = null;
  let rev = 0, lastBoard = '', faulted = false;
  const KIND = { busy: 'compiling', run: 'running', err: 'error', error: 'error' };

  function boardOf(/** @type {any} */ proj) {
    const Boards = root.Boards;
    const id = Boards && Boards.boardKind ? Boards.boardKind(proj) : 'esp32';
    return /** @type {Lab.BoardId} */ (id === 'pico' ? 'pico' : 'esp32');
  }
  function hasBoard(/** @type {any} */ proj) {
    return !!(proj && proj.parts && proj.parts.some((/** @type {any} */ p) => p && (p.type === 'esp32' || p.type === 'pico')));
  }

  const api = {
    /** Called once per animation frame from the app loop. */
    frame(/** @type {any} */ app) {
      if (!app || !app.sim || !app.proj) return;
      if (!publisher) {
        const P = root.Parts;
        if (!P || !P.T) return;
        publisher = root.LabTelemetry.createPublisher(bridge.telemetry, {
          espGpio: P.espGpio,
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
      bridge.emit('lifecycle', { state: state, kind: run && (run.kind === 'qemu' || run.kind === 'js') ? run.kind : null, text: String(text == null ? '' : text) });
    },
    serial(/** @type {string} */ text) { bridge.emit('serial', { text: String(text) }); },
    warnings(/** @type {{ id?: string, msg: string }[]} */ list) {
      bridge.emit('warnings', { items: (list || []).map((w) => ({ partId: w && w.id ? String(w.id) : null, text: String((w && w.msg) || '') })) });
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
  root.LabAdapter = api;
})(typeof window !== 'undefined' ? window : globalThis);
