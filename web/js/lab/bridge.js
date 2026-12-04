/* LabStateBridge: a typed publish/subscribe link from the simulator to presentation code.
 * It carries state that the solver, the runtime, and the editor already own. It computes nothing.
 * Loaded only by the glass HUD (data-ui="6"). Contracts are in js/lab/types.d.ts. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const VERSION = 1;
  const PIN_SLOTS = 512;
  const BOARD_SLOTS = 16;
  const WIRE_SLOTS = 1024;

  const isStr = (/** @type {unknown} */ v) => typeof v === 'string';
  const isNum = (/** @type {unknown} */ v) => typeof v === 'number' && Number.isFinite(v);
  const strOrNull = (/** @type {unknown} */ v) => v === null || typeof v === 'string';
  const BOARDS = { esp32: 1, pico: 1 };
  const STATES = { idle: 1, compiling: 1, running: 1, error: 1 };

  /** @type {Record<string, (p: any) => boolean>} */
  const VALID = {
    lifecycle: (p) => !!STATES[/** @type {keyof typeof STATES} */ (p.state)] && (p.kind === null || p.kind === 'qemu' || p.kind === 'js' || p.kind === 'rp2040') && isStr(p.text),
    netlist: (p) => isNum(p.parts) && isNum(p.wires) && isNum(p.rev) && (p.board === null || !!BOARDS[/** @type {Lab.BoardId} */ (p.board)]),
    selection: (p) => strOrNull(p.partId) && strOrNull(p.wireId),
    serial: (p) => isStr(p.text),
    warnings: (p) => Array.isArray(p.items) && p.items.every((/** @type {any} */ w) => w && strOrNull(w.partId) && isStr(w.text)),
    board: (p) => !!BOARDS[/** @type {Lab.BoardId} */ (p.id)],
    route: (p) => isStr(p.mode),
    gpioMode: (p) => isNum(p.gpio) && (p.mode === 'in' || p.mode === 'out' || p.mode === 'pwm' || p.mode === 'adc'),
    net: (p) => isStr(p.kind) && isStr(p.line),
    probe: (p) => isStr(p.channel) && strOrNull(p.target),
    mission: (p) => strOrNull(p.id) && strOrNull(p.step),
    quiz: (p) => !!BOARDS[/** @type {Lab.BoardId} */ (p.board)] && isNum(p.round) && isNum(p.total) && isNum(p.score) && isNum(p.streak) && typeof p.done === 'boolean',
    assembly: (p) => !!BOARDS[/** @type {Lab.BoardId} */ (p.board)] && isNum(p.placed) && isNum(p.soldered) && isNum(p.parts) && isNum(p.pads) && (p.qc === 'locked' || p.qc === 'ready' || p.qc === 'passed'),
    stimulus: (p) => isStr(p.partId) && isStr(p.key) && (isNum(p.value) || typeof p.value === 'boolean'),
  };

  /** Commands a consumer may send to the owner of the state. Anything else is refused. @type {Record<string, (p: any) => boolean>} */
  const COMMANDS = {
    setProp: (p) => isStr(p.partId) && isStr(p.key) && (isNum(p.value) || typeof p.value === 'boolean'),
    press: (p) => isStr(p.partId) && typeof p.down === 'boolean',
  };

  /** @returns {Lab.Telemetry} */
  function createTelemetry() {
    return {
      rev: 0, pinCount: 0, wireCount: 0,
      pinIndexMap: new Map(), wireIndexMap: new Map(),
      boardLedIndexMap: new Map(), boardLedCount: 0, boardLeds: new Float32Array(BOARD_SLOTS),
      voltages: new Float32Array(PIN_SLOTS),
      pwmDuties: new Float32Array(PIN_SLOTS).fill(-1),
      wireCurrentsMa: new Float32Array(WIRE_SLOTS),
    };
  }

  /**
   * @param {{ now?: () => number, log?: (msg: string, detail?: unknown) => void }} [opts]
   * @returns {Lab.Bridge}
   */
  function createBridge(opts) {
    const now = (opts && opts.now) || (() => Date.now());
    const log = (opts && opts.log) || (() => {});
    /** @type {Map<string, Set<Function>>} */
    const subs = new Map();
    /** @type {Map<string, Lab.Event>} */
    const lastByType = new Map();
    const ctx = { sessionId: /** @type {string | null} */ (null), boardId: /** @type {Lab.BoardId | null} */ (null) };
    let seq = 0, dropped = 0, errors = 0;
    /** @type {Map<string, (payload: any) => boolean>} */
    const handlers = new Map();
    const telemetry = createTelemetry();

    /** @param {Function} fn @param {Lab.Event} event */
    function deliver(fn, event) {
      try { fn(event); } catch (e) { errors++; log('lab-bridge listener failed', { type: event.type, seq: event.seq, error: String(e) }); }
    }

    /** @type {Lab.Bridge} */
    const bridge = {
      version: VERSION,
      telemetry: telemetry,
      on(type, fn, o) {
        if (!VALID[type] || typeof fn !== 'function') throw new TypeError('lab-bridge: unknown event type or listener: ' + String(type));
        let set = subs.get(type);
        if (!set) { set = new Set(); subs.set(type, set); }
        set.add(fn);   // a Set: subscribing the same function twice is one subscription
        const held = lastByType.get(type);
        if (o && o.replay && held) deliver(fn, held);
        let live = true;
        return function off() {
          if (!live) return;
          live = false;
          const cur = subs.get(type);
          if (cur) { cur.delete(fn); if (!cur.size) subs.delete(type); }
        };
      },
      emit(type, payload) {
        const check = VALID[type];
        if (!check || !payload || typeof payload !== 'object' || !check(payload)) {
          dropped++;
          log('lab-bridge dropped an invalid event', { type: String(type) });
          return null;
        }
        const event = /** @type {any} */ ({
          v: VERSION, type: type, seq: ++seq, ts: now(),
          sessionId: ctx.sessionId, boardId: ctx.boardId, payload: payload,
        });
        lastByType.set(type, event);
        const set = subs.get(type);
        if (set) for (const fn of Array.from(set)) deliver(fn, event);
        return event;
      },
      last(type) { return /** @type {any} */ (lastByType.get(type) || null); },
      handle(name, fn) {
        if (!COMMANDS[name] || typeof fn !== 'function') throw new TypeError('lab-bridge: unknown command: ' + String(name));
        handlers.set(name, fn);
        return () => { if (handlers.get(name) === fn) handlers.delete(name); };
      },
      command(name, payload) {
        const check = COMMANDS[name], fn = handlers.get(name);
        if (!check || !fn || !payload || typeof payload !== 'object' || !check(payload)) {
          dropped++;
          log('lab-bridge refused a command', { name: String(name) });
          return false;
        }
        try { return fn(payload) === true; }
        catch (e) { errors++; log('lab-bridge command failed', { name: String(name), error: String(e) }); return false; }
      },
      setContext(next) {
        if (next.sessionId !== undefined) ctx.sessionId = next.sessionId;
        if (next.boardId !== undefined) ctx.boardId = next.boardId;
      },
      stats() {
        let n = 0;
        for (const set of subs.values()) n += set.size;
        return { seq: seq, listeners: n, dropped: dropped, errors: errors };
      },
      reset() { subs.clear(); lastByType.clear(); handlers.clear(); },
    };
    return bridge;
  }

  /** True when `event` is newer than the last sequence number a consumer handled. */
  function isFresh(/** @type {Lab.Event} */ event, /** @type {number} */ lastSeq) { return event.seq > lastSeq; }

  const api = { createBridge: createBridge, createTelemetry: createTelemetry, isFresh: isFresh, PIN_SLOTS: PIN_SLOTS, WIRE_SLOTS: WIRE_SLOTS, VERSION: VERSION };
  root.LabBridgeLib = api;
  if (!root.LabStateBridge) root.LabStateBridge = createBridge({ log: (msg, detail) => { if (root.LabDiag) root.LabDiag.log('bridge', msg, detail); } });
  if (typeof module !== 'undefined' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
