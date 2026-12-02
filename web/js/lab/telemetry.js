/* Fills the bridge's Float32Array lanes from the simulator each frame.
 * The solver stays the owner: this reads node voltages, LEDC duty, and the wire currents
 * the app already computed. publish() allocates nothing; rebuild() runs only when the
 * netlist or the solved topology changes. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);

  /**
   * @param {Lab.Telemetry} t
   * @param {{ espGpio?: (name: string) => number, pinsOf: (part: any) => { name: string }[] }} deps
   */
  function createPublisher(t, deps) {
    const cap = t.voltages.length, wcap = t.wireCurrentsMa.length;
    const slotNet = new Int32Array(cap).fill(-1);
    const slotGpio = new Int16Array(cap).fill(-1);
    /** @type {any[]} runtime per slot, or undefined */
    const slotRt = new Array(cap);
    /** @type {string[]} */
    const wireIds = new Array(wcap);
    let sim = /** @type {any} */ (null), pinNet = /** @type {any} */ (null), parts = -1, wires = -1, proj = /** @type {any} */ (null);
    let overflow = false;

    function stale(/** @type {any} */ s, /** @type {any} */ p) {
      return s !== sim || p !== proj || s.pinNet !== pinNet || p.parts.length !== parts || p.wires.length !== wires;
    }

    function rebuild(/** @type {any} */ s, /** @type {any} */ p) {
      sim = s; proj = p; pinNet = s.pinNet; parts = p.parts.length; wires = p.wires.length;
      t.pinIndexMap.clear(); t.wireIndexMap.clear();
      let i = 0; overflow = false;
      for (const part of p.parts) {
        const list = deps.pinsOf(part);
        const rt = part.type === 'esp32' && s.esp ? s.espRuntime(part) : undefined;
        for (const pin of list) {
          if (i >= cap) { overflow = true; break; }
          const key = part.id + ':' + pin.name;
          const n = pinNet ? pinNet.get(key) : undefined;
          slotNet[i] = n === undefined ? -1 : n;
          slotGpio[i] = rt && deps.espGpio ? deps.espGpio(pin.name) : -1;
          slotRt[i] = rt;
          t.pinIndexMap.set(key, i);
          i++;
        }
      }
      for (let k = i; k < t.pinCount; k++) { t.voltages[k] = 0; t.pwmDuties[k] = -1; }
      t.pinCount = i;
      let w = 0;
      for (const wire of p.wires) {
        if (w >= wcap) { overflow = true; break; }
        wireIds[w] = wire.id; t.wireIndexMap.set(wire.id, w); w++;
      }
      for (let k = w; k < t.wireCount; k++) t.wireCurrentsMa[k] = 0;
      t.wireCount = w;
      t.rev++;
    }

    /** Copy this frame's solved values into the typed arrays. */
    function publish(/** @type {any} */ s, /** @type {any} */ p) {
      if (!s || !p || !p.parts || !p.wires) return;
      // The solver rebuilds its own topology when it next steps. Until then the old slots are not trustworthy, so skip the frame.
      if (s.topoDirty) return;
      if (stale(s, p)) rebuild(s, p);
      const c = s.circuit, v = t.voltages, d = t.pwmDuties, n = t.pinCount;
      for (let i = 0; i < n; i++) {
        const node = slotNet[i];
        v[i] = c && node > 0 ? c.v(node) : 0;
        const g = slotGpio[i];
        if (g >= 0) {
          const rt = slotRt[i], pin = rt && rt.pins ? rt.pins[g] : undefined;
          const duty = pin ? pin.pwm : undefined;
          d[i] = typeof duty === 'number' ? duty : -1;
        } else d[i] = -1;
      }
      const flow = s._wireFlow, m = t.wireCount, cur = t.wireCurrentsMa;
      for (let i = 0; i < m; i++) {
        const f = flow ? flow[wireIds[i]] : undefined;
        cur[i] = f ? f.i * 1000 : 0;
      }
    }

    return { publish: publish, rebuild: rebuild, overflowed: () => overflow };
  }

  const api = { createPublisher: createPublisher };
  root.LabTelemetry = api;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
