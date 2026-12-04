/* Dimension lines for the 3D board, drawn the way a mechanical drawing shows them: two extension
 * lines leaving the feature, a dimension line between them with a tick at each end, and the figure
 * on the line. Every figure is read from the board definition (millimetres), never typed in here.
 *
 * plan() is plain arithmetic and runs under Node for the tests. create() turns a plan into one
 * line object (one draw call) and the points the page hangs its figures on. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Lab3D = root.Lab3D || (root.Lab3D = {});

  const OFFSET_MM = 6;                  // how far outside the feature the dimension line runs
  const GAP_MM = 1;                     // an extension line starts this far off the feature, so it never touches the outline
  const OVERRUN_MM = 1.4;               // and carries on this far past the dimension line
  const TICK_MM = 0.9;                  // half the length of the slash at each end

  /** A length as a drawing prints it: no trailing zeros. @param {number} mm */
  function figure(mm) { return String(Math.round(mm * 100) / 100) + ' mm'; }

  /**
   * @typedef {{ id: string, text: string, about: string, a: [number, number], b: [number, number], out: [number, number] }} Dimension
   *   a, b: the two ends of the dimension line, [x, z]. out: unit vector pointing away from the board.
   */

  /** The dimensions worth drawing for a board. @param {Lab.Board3DSchema} s @returns {Dimension[]} */
  function plan(s) {
    const w = s.pcb.w, d = s.pcb.d, hx = w / 2, hz = d / 2;
    /** @type {Dimension[]} */
    const out = [
      { id: 'length', text: figure(w), about: 'Board length', a: [-hx, hz + OFFSET_MM], b: [hx, hz + OFFSET_MM], out: [0, 1] },
      { id: 'width', text: figure(d), about: 'Board width', a: [hx + OFFSET_MM, -hz], b: [hx + OFFSET_MM, hz], out: [1, 0] },
    ];
    const zs = s.headers.map((h) => h.z);
    const lo = Math.min.apply(null, zs), hi = Math.max.apply(null, zs);
    if (s.headers.length >= 2 && hi > lo) {
      // Measured between the two rows of pins, on the end the USB connector is at.
      out.push({ id: 'rows', text: figure(hi - lo), about: 'Between the two pin rows', a: [-hx - OFFSET_MM, lo], b: [-hx - OFFSET_MM, hi], out: [-1, 0] });
    }
    return out;
  }

  /** One sentence with the same figures, for the pins panel and for anyone not looking at the 3D view. @param {Lab.Board3DSchema} s */
  function summary(s) {
    const zs = s.headers.map((h) => h.z);
    const rows = s.headers.length >= 2 ? Math.max.apply(null, zs) - Math.min.apply(null, zs) : 0;
    const pitch = s.headers.length ? s.headers[0].pitch : 0;
    return 'Board ' + figure(s.pcb.w).replace(' mm', '') + ' × ' + figure(s.pcb.d) + ', ' + figure(s.pcb.t) + ' thick.' +
      (rows > 0 ? ' Pin rows ' + figure(rows) + ' apart' + (pitch ? ', pins every ' + figure(pitch) + '.' : '.') : '');
  }

  /**
   * The line segments of a plan, as [x, z] pairs: for each dimension its line, two extension lines, two ticks.
   * @param {Dimension[]} dims @returns {number[]} x0, z0, x1, z1 for each segment
   */
  function segments(dims) {
    /** @type {number[]} */
    const seg = [];
    for (const m of dims) {
      const ox = m.out[0], oz = m.out[1];
      const len = Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]) || 1;
      const tx = (m.b[0] - m.a[0]) / len, tz = (m.b[1] - m.a[1]) / len;
      seg.push(m.a[0], m.a[1], m.b[0], m.b[1]);
      for (const p of [m.a, m.b]) {
        const back = OFFSET_MM - GAP_MM;
        seg.push(p[0] - ox * back, p[1] - oz * back, p[0] + ox * OVERRUN_MM, p[1] + oz * OVERRUN_MM);
        const sx = (tx + ox) * TICK_MM * Math.SQRT1_2, sz = (tz + oz) * TICK_MM * Math.SQRT1_2;
        seg.push(p[0] - sx, p[1] - sz, p[0] + sx, p[1] + sz);
      }
    }
    return seg;
  }

  /**
   * @param {any} engine @param {Lab.Board3DSchema} s @param {string} cssColour the line colour, as the page's stylesheet gives it
   */
  function create(engine, s, cssColour) {
    const T = engine.THREE, dims = plan(s), flat = segments(dims), y = s.pcb.t;
    const pos = new Float32Array((flat.length / 2) * 3);
    for (let i = 0, j = 0; i < flat.length; i += 2) { pos[j++] = flat[i]; pos[j++] = y; pos[j++] = flat[i + 1]; }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    const mat = new T.LineBasicMaterial({ transparent: true, opacity: 0.85, toneMapped: false });
    const lines = new T.LineSegments(geo, mat);
    lines.renderOrder = 2;
    /** The renderer writes sRGB, so a stylesheet colour is converted to the linear value that comes out as itself. @param {string} css */
    function setColour(css) {
      try { mat.color.set(css || '#bfd9f5').convertSRGBToLinear(); } catch (e) { mat.color.set(0xbfd9f5); }
    }
    setColour(cssColour);
    engine.scene.add(lines);
    return {
      object: lines,
      /** Where each figure sits: the middle of its dimension line. */
      labels: dims.map((m) => ({ id: m.id, text: m.text, about: m.about, at: new T.Vector3((m.a[0] + m.b[0]) / 2, y, (m.a[1] + m.b[1]) / 2) })),
      setColour: setColour,
      /** @param {boolean} on */
      setVisible(on) { lines.visible = !!on; },
      dispose() { engine.scene.remove(lines); geo.dispose(); mat.dispose(); },
    };
  }

  const api = { plan: plan, summary: summary, segments: segments, create: create, figure: figure, OFFSET_MM: OFFSET_MM };
  Lab3D.dimensions = api;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
