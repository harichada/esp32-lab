/* Lab3D procedural textures, drawn on 2D canvases: the solder mask with silkscreen and
 * pads, the illustrative copper layer for X-ray mode, part markings, and brushed metal. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Lab3D = root.Lab3D || (root.Lab3D = {});
  const SILK = '#e9edf1', GOLD = '#d6ad45', COPPER = '#c9793a', DULL = '#8d949b';
  const FONT = '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';

  /** @param {number} w @param {number} h */
  function canvas(w, h) {
    const c = root.document.createElement('canvas');
    c.width = Math.max(2, Math.round(w)); c.height = Math.max(2, Math.round(h));
    return c;
  }
  /** @param {{ THREE: any, renderer: any, softGL: boolean }} engine @param {HTMLCanvasElement} c */
  function toTexture(engine, c) {
    const T = engine.THREE;
    const tex = new T.CanvasTexture(c);
    tex.encoding = T.sRGBEncoding;
    tex.anisotropy = engine.softGL ? 1 : engine.renderer.capabilities.getMaxAnisotropy();
    tex.needsUpdate = true;
    return tex;
  }
  /** Canvas size for a board sheet: 2048 px on the long side on a GPU, 1024 in software GL. */
  function sheetSize(/** @type {{ softGL: boolean }} */ engine, /** @type {Lab.Board3DSchema} */ s) {
    const long = engine.softGL ? 1024 : 2048;
    const k = long / Math.max(s.pcb.w, s.pcb.d);
    return { w: Math.round(s.pcb.w * k), h: Math.round(s.pcb.d * k), k: k };
  }

  /**
   * Solder mask, silkscreen, and exposed pads. For the bare board of the assembly exercise the pads are
   * dull tinned copper, and every part has its outline and its solder pads on the silkscreen.
   * @param {any} engine @param {Lab.Board3DSchema} s @param {{ bare?: boolean, pads?: { x: number, z: number }[] }} [o]
   */
  function maskTexture(engine, s, o) {
    const bare = !!(o && o.bare), PAD = bare ? DULL : GOLD;
    const size = sheetSize(engine, s), k = size.k;
    const c = canvas(size.w, size.h), g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    const X = (/** @type {number} */ x) => (x + s.pcb.w / 2) * k, Z = (/** @type {number} */ z) => (z + s.pcb.d / 2) * k;
    g.fillStyle = s.pcb.color; g.fillRect(0, 0, c.width, c.height);
    // A faint weave so the mask does not read as flat paint.
    g.globalAlpha = 0.022; g.strokeStyle = '#ffffff'; g.lineWidth = 1;
    for (let i = 0; i < c.width; i += Math.max(3, Math.round(k * 0.5))) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, c.height); g.stroke(); }
    g.globalAlpha = 1;
    const pins = Lab3D.schema.pinPositions(s);
    for (const p of pins) {
      if (s.pcb.castellated) {
        g.fillStyle = PAD;
        const edge = p.z < 0 ? 0 : c.height - 1.3 * k;
        g.fillRect(X(p.x) - 0.8 * k, edge, 1.6 * k, 1.3 * k);
      }
      g.fillStyle = PAD; g.beginPath(); g.arc(X(p.x), Z(p.z), 0.95 * k, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#07090e'; g.beginPath(); g.arc(X(p.x), Z(p.z), 0.5 * k, 0, Math.PI * 2); g.fill();
    }
    if (bare) {
      g.strokeStyle = SILK; g.lineWidth = Math.max(1, 0.16 * k);
      for (const part of s.components) {
        if (part.kind === 'antenna' || part.kind === 'pad') continue;
        const n = Math.max(1, part.count || 1), span = (n - 1) * (part.gap || 0), az = part.axis === 'z';
        const w = part.w + (az ? 0 : span), d = part.d + (az ? span : 0), cx = part.x + (az ? 0 : span / 2), cz = part.z + (az ? span / 2 : 0);
        g.strokeRect(X(cx - w / 2), Z(cz - d / 2), w * k, d * k);
        if (Lab3D.assembly && Lab3D.assembly.POLAR[part.kind]) { g.fillStyle = SILK; g.beginPath(); g.arc(X(cx - w / 2) + 0.7 * k, Z(cz + d / 2) - 0.7 * k, 0.3 * k, 0, Math.PI * 2); g.fill(); }   // pin-1 / polarity dot
      }
      g.fillStyle = DULL;
      for (const pad of (o && o.pads) || []) g.fillRect(X(pad.x) - 0.55 * k, Z(pad.z) - 0.55 * k, 1.1 * k, 1.1 * k);
    }
    for (const h of s.holes) {
      g.fillStyle = PAD; g.beginPath(); g.arc(X(h.x), Z(h.z), (h.r + 0.7) * k, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = SILK; g.textBaseline = 'middle';
    const px = Math.max(8, Math.round(1.05 * k));
    g.font = '600 ' + px + 'px ' + FONT;
    for (const p of pins) {
      // Labels read along the board's depth, on the inner side of each pad, as on the real silkscreen.
      const label = p.name.replace(/\.\d+$/, '');
      g.save();
      g.translate(X(p.x), Z(p.z) + (p.z < 0 ? 1.5 : -1.5) * k);
      g.rotate(-Math.PI / 2);
      g.textAlign = p.z < 0 ? 'right' : 'left';
      g.fillText(label, 0, 0);
      g.restore();
    }
    g.textAlign = 'center';
    for (const t of s.silk) {
      g.save();
      g.translate(X(t.x), Z(t.z));
      if (t.rot) g.rotate(-t.rot * Math.PI / 180);
      g.font = '700 ' + Math.max(8, Math.round(t.size * k)) + 'px ' + FONT;
      g.fillText(t.text, 0, 0);
      g.restore();
    }
    return toTexture(engine, c);
  }

  /**
   * The illustrative routing, in millimetres: one trace from each header pad to the target part, with a via
   * at the bend. The X-ray copper and the underside both draw from this, so the two views agree.
   * @param {Lab.Board3DSchema} s
   * @returns {{ x: number, z: number, lane: number, tx: number, tz: number, wide: boolean }[]}
   */
  function routes(s) {
    const target = s.components.find((q) => q.id === s.copperTarget);
    if (!target) return [];
    /** @type {Map<string, any[]>} */
    const rows = new Map();
    for (const p of Lab3D.schema.pinPositions(s)) { const list = rows.get(p.row) || []; list.push(p); rows.set(p.row, list); }
    /** @type {{ x: number, z: number, lane: number, tx: number, tz: number, wide: boolean }[]} */
    const out = [];
    for (const list of rows.values()) {
      const n = list.length;
      list.forEach((p, i) => {
        const side = p.z < 0 ? -1 : 1;
        out.push({
          x: p.x, z: p.z,
          // Each pad gets its own lane between the header and the target, then runs along x to the part.
          lane: side * (Math.abs(p.z) - 1.6 - (i % 6) * 0.42),
          tx: Math.max(target.x - target.w / 2, Math.min(target.x + target.w / 2, target.x - target.w / 2 + (i + 0.5) * target.w / n)),
          tz: side * (target.d / 2),
          wide: p.info.kind === 'ground' || p.info.kind === 'power',
        });
      });
    }
    return out;
  }

  /** Illustrative copper: one trace from each signal and power pad to the target part. @param {any} engine @param {Lab.Board3DSchema} s */
  function copperTexture(engine, s) {
    const size = sheetSize(engine, s), k = size.k;
    const c = canvas(size.w, size.h), g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    const X = (/** @type {number} */ x) => (x + s.pcb.w / 2) * k, Z = (/** @type {number} */ z) => (z + s.pcb.d / 2) * k;
    const target = s.components.find((q) => q.id === s.copperTarget);
    g.clearRect(0, 0, c.width, c.height);
    if (!target) return toTexture(engine, c);
    g.strokeStyle = COPPER; g.fillStyle = COPPER; g.lineJoin = 'round'; g.lineCap = 'round';
    for (const r of routes(s)) {
      g.lineWidth = Math.max(1.5, (r.wide ? 0.5 : 0.24) * k);
      g.beginPath();
      g.moveTo(X(r.x), Z(r.z)); g.lineTo(X(r.x), Z(r.lane)); g.lineTo(X(r.tx), Z(r.lane)); g.lineTo(X(r.tx), Z(r.tz));
      g.stroke();
      g.beginPath(); g.arc(X(r.tx), Z(r.lane), 0.34 * k, 0, Math.PI * 2); g.fill();   // via at the bend
    }
    g.fillStyle = COPPER; g.globalAlpha = 0.55;
    g.fillRect(X(target.x - target.w / 2), Z(target.z - target.d / 2), target.w * k, target.d * k);
    g.globalAlpha = 1;
    return toTexture(engine, c);
  }

  /**
   * The underside: solder mask, the through-hole pads, the vias of the illustrative routing with the trace
   * between pad and via showing as a ridge under the mask, and whatever the schema lists for this side
   * (pin labels, test points, text). The sheet is seen from below, which mirrors it across z, so every
   * label is drawn mirrored here and reads the right way round on the board.
   * @param {any} engine @param {Lab.Board3DSchema} s @param {{ bare?: boolean }} [o]
   */
  function bottomTexture(engine, s, o) {
    const PAD = o && o.bare ? DULL : GOLD, b = s.bottom || {};
    const k = (engine.softGL ? 768 : 1536) / Math.max(s.pcb.w, s.pcb.d);
    const c = canvas(s.pcb.w * k, s.pcb.d * k), g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    const X = (/** @type {number} */ x) => (x + s.pcb.w / 2) * k, Z = (/** @type {number} */ z) => (z + s.pcb.d / 2) * k;
    /** @param {string} text @param {number} x @param {number} z @param {number} mm @param {number} rad @param {CanvasTextAlign} align */
    function label(text, x, z, mm, rad, align) {
      g.save();
      g.translate(X(x), Z(z)); g.scale(1, -1); g.rotate(rad);
      g.font = '600 ' + Math.max(8, Math.round(mm * k)) + 'px ' + FONT; g.textAlign = align; g.textBaseline = 'middle';
      g.fillStyle = SILK; g.fillText(text, 0, 0);
      g.restore();
    }
    g.fillStyle = s.pcb.color; g.fillRect(0, 0, c.width, c.height);
    g.globalAlpha = 0.022; g.strokeStyle = '#ffffff'; g.lineWidth = 1;
    for (let i = 0; i < c.width; i += Math.max(3, Math.round(k * 0.5))) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, c.height); g.stroke(); }
    // Copper under the mask reads as a slightly lighter ridge.
    g.globalAlpha = 0.085; g.lineJoin = 'round'; g.lineCap = 'round';
    const list = routes(s);
    for (const r of list) {
      g.lineWidth = Math.max(1.5, (r.wide ? 0.5 : 0.24) * k);
      g.beginPath(); g.moveTo(X(r.x), Z(r.z)); g.lineTo(X(r.x), Z(r.lane)); g.lineTo(X(r.tx), Z(r.lane)); g.stroke();
    }
    g.globalAlpha = 1;
    for (const r of list) {
      g.fillStyle = PAD; g.beginPath(); g.arc(X(r.tx), Z(r.lane), 0.34 * k, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#07090e'; g.beginPath(); g.arc(X(r.tx), Z(r.lane), 0.15 * k, 0, Math.PI * 2); g.fill();
    }
    const pins = Lab3D.schema.pinPositions(s);
    for (const p of pins) {
      if (s.pcb.castellated) {
        g.fillStyle = PAD;
        g.fillRect(X(p.x) - 0.8 * k, p.z < 0 ? 0 : c.height - 1.3 * k, 1.6 * k, 1.3 * k);
      }
      g.fillStyle = PAD; g.beginPath(); g.arc(X(p.x), Z(p.z), 0.95 * k, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#07090e'; g.beginPath(); g.arc(X(p.x), Z(p.z), 0.5 * k, 0, Math.PI * 2); g.fill();
      if (b.pinLabels) {
        // A label starts just inside its pad, or just inside a mounting hole that sits in its way.
        const side = p.z < 0 ? -1 : 1;
        let start = Math.abs(p.z) - 1.5;
        for (const h of s.holes) if (h.z * side > 0 && Math.abs(h.x - p.x) < h.r + 1.3) start = Math.min(start, Math.abs(h.z) - h.r - 1.1);
        label(p.name.replace(/\.\d+$/, ''), p.x, side * start, 1.05, -Math.PI / 2, side < 0 ? 'left' : 'right');
      }
    }
    for (const h of s.holes) { g.fillStyle = PAD; g.beginPath(); g.arc(X(h.x), Z(h.z), (h.r + 0.7) * k, 0, Math.PI * 2); g.fill(); }
    for (const t of b.pads || []) {
      g.fillStyle = PAD; g.beginPath(); g.arc(X(t.x), Z(t.z), t.r * k, 0, Math.PI * 2); g.fill();
      if (t.label) label(t.label, t.x + t.r + 0.4, t.z, 0.9, 0, 'left');
    }
    for (const t of b.silk || []) label(t.text, t.x, t.z, t.size, (t.rot || 0) * Math.PI / 180, 'center');
    return toTexture(engine, c);
  }

  /** A part's top face: its printed marking on a package or metal background. @param {any} engine @param {string} text @param {{ w: number, d: number, metal?: boolean, antenna?: number }} o */
  function markTexture(engine, text, o) {
    const k = (engine.softGL ? 256 : 512) / Math.max(o.w, o.d);
    const c = canvas(o.w * k, o.d * k), g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    if (o.metal) {
      g.fillStyle = '#b4b9bf'; g.fillRect(0, 0, c.width, c.height);
      g.globalAlpha = 0.16;
      for (let y = 0; y < c.height; y += 2) { g.fillStyle = (y / 2) % 2 ? '#ffffff' : '#6c7178'; g.fillRect(0, y, c.width, 1); }
      g.globalAlpha = 1; g.fillStyle = '#4a4f55';
    } else {
      g.fillStyle = o.antenna ? '#14181c' : '#17191d'; g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = '#c9ced4';
    }
    if (o.antenna) {
      // The meandered antenna trace at the +x end of the module.
      const x0 = c.width - o.antenna * k, step = (o.antenna * k) / 6;
      g.strokeStyle = GOLD; g.lineWidth = Math.max(2, 0.5 * k); g.lineJoin = 'miter';
      g.beginPath(); g.moveTo(x0, c.height * 0.9);
      for (let i = 0; i < 5; i++) {
        const x = x0 + step * (i + 0.5);
        g.lineTo(x, i % 2 ? c.height * 0.9 : c.height * 0.12);
        g.lineTo(x + step, i % 2 ? c.height * 0.9 : c.height * 0.12);
      }
      g.stroke();
    }
    if (text) {
      const lines = String(text).split(' ');
      const px = Math.max(8, Math.min((c.width * 0.86) / Math.max.apply(null, lines.map((l) => l.length)) / 0.62, (c.height * 0.7) / lines.length));
      g.font = '700 ' + Math.round(px) + 'px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
      const cx = o.antenna ? (c.width - o.antenna * k) / 2 : c.width / 2;
      lines.forEach((l, i) => g.fillText(l, cx, c.height / 2 + (i - (lines.length - 1) / 2) * px * 1.15));
      if (!o.metal && !o.antenna) { g.beginPath(); g.arc(px * 0.5, c.height - px * 0.5, px * 0.18, 0, Math.PI * 2); g.fill(); }   // pin-1 dot
    }
    return toTexture(engine, c);
  }

  Lab3D.textures = { maskTexture: maskTexture, copperTexture: copperTexture, bottomTexture: bottomTexture, routes: routes, markTexture: markTexture, sheetSize: sheetSize };
})(typeof window !== 'undefined' ? window : globalThis);
