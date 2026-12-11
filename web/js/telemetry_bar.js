/* Docked telemetry bar: a solid bar at the top of the canvas area (in the layout flow, so the canvas below it
 * shrinks and nothing is overlaid). It shows one live tile per watched signal: value, HIGH/LOW, current where the
 * simulator has one, and a scrolling mini graph. It replaces the small floating strip (#telStrip) while this
 * file is loaded. The flag is <meta name="telemetry-bar" content="1">, which the server adds (SIM_TELEMETRY_BAR;
 * unset = on only with SIM_THEME=afterglow). ?telbar=0 turns it off for one visit.
 *
 * It only reads: Instruments.watch (the pinned probes and their sample buffers, filled by the simulator) and the
 * simulator's existing state. It never touches the sim loop. Painting runs on requestAnimationFrame at <= 30 fps,
 * is skipped while the tab is hidden or the bar is collapsed, backs off if a frame is slow, and shuts itself off
 * after repeated errors. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const VDD = 3.3, WINDOW_S = 6, STORE_KEY = 'esp32lab.telbar', MAX_AUTO = 3;
  const PALETTE = ['#7cf3ff', '#ffb35a', '#c69bff'];

  // ---------- pure helpers (unit-tested) ----------
  const core = {
    /** What the user last chose: '' (follow Run/Stop), 'open' or 'collapsed'. */
    cleanPref(v) { return v === 'open' || v === 'collapsed' ? v : ''; },
    /** Open while running, a thin line when stopped, unless the user chose otherwise. */
    isOpen(running, pref) { return pref === 'open' ? true : pref === 'collapsed' ? false : !!running; },
    /** The preference after the user clicks the toggle. Choosing what Run/Stop would show clears the choice. */
    togglePref(running, pref) {
      const nowOpen = core.isOpen(running, pref), next = !nowOpen;
      return next === !!running ? '' : (next ? 'open' : 'collapsed');
    },
    /** @param {number} v volts @param {boolean} digital */
    fmtV(v) { return isFinite(v) ? (Math.abs(v) < 0.005 ? '0.00' : v.toFixed(2)) : '—'; },
    fmtMa(ma) { return ma === null || ma === undefined || !isFinite(ma) ? '' : (Math.abs(ma) < 0.05 ? '0.0' : Math.abs(ma) < 100 ? ma.toFixed(1) : ma.toFixed(0)); },
    fmtHz(hz) { return !isFinite(hz) || hz <= 0 ? '' : hz >= 1000 ? (hz / 1000).toFixed(1) + ' kHz' : hz >= 10 ? hz.toFixed(0) + ' Hz' : hz.toFixed(1) + ' Hz'; },
    /** @param {number} v volts, already scaled for GPIO levels */
    logic(v, digital) { return !digital || !isFinite(v) ? '' : v >= VDD / 2 ? 'HIGH' : 'LOW'; },
    /** Fixed 0..1 axis for logic levels, else 0..max with a floor so noise does not fill the box. */
    scale(kind, mn, mx) {
      if (kind === 'gpio') return { lo: 0, hi: 1 };
      let lo = Math.min(0, isFinite(mn) ? mn : 0), hi = Math.max(isFinite(mx) ? mx : 1, lo + 1);
      if (hi - lo < 1) hi = lo + 1;
      return { lo: lo, hi: hi };
    },
    /**
     * Column-bucketed min/max polyline for the last windowS seconds of a sample ring (T(k), V(k), n, first(t)).
     * Keeps every pulse visible however fast it is. Also counts rising edges to estimate a frequency.
     * @returns {{ pts: number[][], mn: number, mx: number, rises: number, span: number }}
     */
    sweep(ring, tNow, windowS, w, h, lo, hi, pad) {
      const out = { pts: [], mn: Infinity, mx: -Infinity, rises: 0, span: 0 };
      if (!ring || !ring.n || w < 2 || h < 2) return out;
      const t0 = tNow - windowS, a = ring.first(t0), n = ring.n;
      if (n - a < 1) return out;
      const cols = Math.max(2, Math.floor(w));
      const cmin = new Float64Array(cols).fill(Infinity), cmax = new Float64Array(cols).fill(-Infinity);
      const stride = Math.max(1, Math.ceil((n - a) / 40000));
      let prev = NaN, mid = (lo + hi) / 2;
      for (let k = a; k < n; k += stride) {
        const v = ring.V(k); if (!isFinite(v)) continue;
        const c = Math.min(cols - 1, Math.max(0, Math.floor((ring.T(k) - t0) / windowS * cols)));
        if (v < cmin[c]) cmin[c] = v; if (v > cmax[c]) cmax[c] = v;
        if (v < out.mn) out.mn = v; if (v > out.mx) out.mx = v;
        if (isFinite(prev) && prev < mid && v >= mid) out.rises++;
        prev = v;
      }
      const Y = (v) => h - pad - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo || 1) * (h - 2 * pad);
      let lastY = NaN;
      for (let c = 0; c < cols; c++) {
        if (cmin[c] === Infinity) continue;
        const x = c * (w / cols), y0 = Y(cmin[c]), y1 = Y(cmax[c]);
        if (isFinite(lastY) && Math.abs(lastY - y0) > Math.abs(lastY - y1)) { out.pts.push([x, y1]); if (y1 !== y0) out.pts.push([x, y0]); lastY = y0; }
        else { out.pts.push([x, y0]); if (y1 !== y0) out.pts.push([x, y1]); lastY = y1; }
      }
      out.span = Math.min(windowS, Math.max(0, tNow - ring.T(a)));
      return out;
    },
    /** Which probes to watch when nothing is pinned: outputs the sketch drives first, then LEDs. */
    pickAuto(info) {
      const out = [];
      for (const g of (info.gpios || [])) { if (out.length >= 2) break; out.push({ kind: 'gpio', gpio: g, label: 'GPIO' + g }); }
      for (const id of (info.leds || [])) { if (out.length >= MAX_AUTO) break; out.push({ kind: 'pin', part: id, pin: 'A', label: id + ' LED' }); }
      return out;
    },
    keyOf(pr) { return JSON.stringify([pr.kind, pr.part, pr.pin, pr.wire, pr.gpio]); },
  };

  const api = { core: core, VERSION: 1 };
  root.TelemetryBar = api;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = api;

  // ---------- the bar itself ----------
  const doc = root.document;
  if (!doc || typeof doc.querySelector !== 'function' || !doc.getElementById) return;
  const meta = doc.querySelector('meta[name="telemetry-bar"]');
  let off = !meta || String(meta.getAttribute('content') || '') !== '1';
  try { if (/[?&]telbar=(0|off)\b/.test(root.location.search)) off = true; } catch (e) { /* no location */ }
  if (off) return;

  const html = doc.documentElement;
  let bar = null, listEl = null, lineEl = null, toggleEl = null, countEl = null, emptyEl = null;
  let pref = '', sig = '', tiles = [], errors = 0, dead = false, lastPaint = 0, lastLine = 0, interval = 0, paintMs = 0, minGap = 33;
  let autoSig = '', wasRunning = null, lastOpen = null, lastHidden = null;
  const mobile = () => !!(doc.body && doc.body.classList.contains('m'));

  function store(get, v) {
    try { const s = root.clStorage && root.clStorage.local ? root.clStorage.local : root.localStorage; return get ? s.getItem(STORE_KEY) : s.setItem(STORE_KEY, v); } catch (e) { return null; }
  }
  const I = () => root.Instruments;
  const running = () => !!(doc.body && doc.body.classList.contains('running'));
  const sim = () => (root.app && root.app.sim) || null;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function build() {
    const center = doc.getElementById('center');
    if (!center || bar) return !!bar;
    bar = doc.createElement('section');
    bar.id = 'telBar';
    bar.setAttribute('aria-label', 'Live telemetry');
    bar.innerHTML = '<div class="tb-head"><span class="tb-dot" aria-hidden="true"></span><span class="tb-title">Telemetry</span><span class="tb-count"></span></div>' +
      '<div class="tb-line" aria-hidden="true"></div>' +
      '<div class="tb-tiles" role="group" aria-label="Watched signals" tabindex="0"></div>' +
      '<p class="tb-empty" hidden>Nothing to watch yet. Pin a pin or wire from the Inspector (the pin icon) and it appears here.</p>' +
      '<button type="button" class="tb-toggle" aria-expanded="false" aria-label="Show telemetry"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4.5 6 8.5 10 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>';
    center.insertBefore(bar, center.firstChild);
    listEl = bar.querySelector('.tb-tiles'); lineEl = bar.querySelector('.tb-line'); toggleEl = bar.querySelector('.tb-toggle');
    countEl = bar.querySelector('.tb-count'); emptyEl = bar.querySelector('.tb-empty');
    toggleEl.addEventListener('click', () => { pref = core.togglePref(running(), pref); store(false, pref); apply(true); paint(true); });
    listEl.addEventListener('click', (e) => {
      const t = e.target && e.target.closest ? e.target.closest('button[data-act]') : null; if (!t || !I()) return;
      const i = +t.getAttribute('data-i'), w = I().watch[i];
      if (t.getAttribute('data-act') === 'unpin') I().unwatch(i);
      else if (t.getAttribute('data-act') === 'scope' && w) I().probe(Object.assign({}, w.probe));
    });
    return true;
  }

  function apply(force) {
    if (!bar) return;
    const open = core.isOpen(running(), pref);
    const hidden = !bar.getClientRects().length;
    if (!force && open === lastOpen && hidden === lastHidden) return;
    lastOpen = open; lastHidden = hidden;
    html.setAttribute('data-telbar', open ? 'open' : 'collapsed');
    toggleEl.setAttribute('aria-expanded', String(open));
    toggleEl.setAttribute('aria-label', open ? 'Collapse telemetry' : 'Expand telemetry');
    const h = hidden ? 0 : open ? (mobile() ? 92 : 100) : 28;
    html.style.setProperty('--telbar-h', h + 'px');
  }

  function curMa(t) {
    try {
      const s = sim(), pr = t.w.probe;
      if (!s) return null;
      if (pr.kind === 'wire') { const f = s._wireFlow && s._wireFlow[pr.wire]; return f ? f.i * 1000 : null; }
      if (t.led && t.part) { const st = s.partState ? s.partState(t.part) : s.state && s.state[pr.part]; return st && typeof st.i === 'number' ? st.i * 1000 : null; }
    } catch (e) { /* no current for this one */ }
    return null;
  }
  function findPart(id) { try { return root.app.proj.parts.find((q) => q.id === id) || null; } catch (e) { return null; } }
  
  function labelOf(w) { const pr = w.probe; return pr.label || (pr.kind === 'pin' ? pr.part + '.' + pr.pin : pr.kind === 'wire' ? 'wire ' + pr.wire : pr.kind === 'probe' ? 'probe CH' + pr.ch : 'GPIO' + pr.gpio); }

  function rebuildTiles() {
    const ins = I(), watch = ins ? ins.watch : [];
    tiles = [];
    listEl.textContent = '';
    watch.forEach((w, i) => {
      const el = doc.createElement('div');
      el.className = 'tb-tile';
      el.style.setProperty('--c', w.col || PALETTE[i % 3]);
      const name = esc(labelOf(w));
      el.innerHTML = '<div class="tb-top"><span class="tb-name">' + name + '</span><span class="tb-badge" hidden></span>' +
        '<span class="tb-acts"><button type="button" class="tb-act" data-act="scope" data-i="' + i + '" aria-label="Send ' + name + ' to the scope" title="Send to scope">&#x2301;</button>' +
        '<button type="button" class="tb-act" data-act="unpin" data-i="' + i + '" aria-label="Remove ' + name + ' from telemetry" title="Remove">&times;</button></span></div>' +
        '<div class="tb-body"><div class="tb-read"><div class="tb-val"><span class="tb-num">—</span><span class="tb-unit">V</span></div><div class="tb-sub"></div></div>' +
        '<canvas class="tb-g" aria-hidden="true"></canvas></div>';
      listEl.appendChild(el);
      tiles.push({ w: w, el: el, num: el.querySelector('.tb-num'), unit: el.querySelector('.tb-unit'), badge: el.querySelector('.tb-badge'), sub: el.querySelector('.tb-sub'),
        cv: el.querySelector('canvas'), part: null, led: false, cache: {}, high: false });
      const t = tiles[tiles.length - 1];
      if (w.probe.kind === 'pin') { t.part = findPart(w.probe.part); t.led = !!t.part && t.part.type === 'led'; }
    });
    countEl.textContent = watch.length ? watch.length + (watch.length === 1 ? ' signal' : ' signals') : '';
    emptyEl.hidden = watch.length > 0;
    listEl.hidden = !watch.length;
    sig = watch.map((w) => w.key).join('|');
  }

  /** Read this tile's current numbers. Cheap: no allocation beyond a small object. */
  function read(t) {
    const w = t.w, pr = w.probe, raw = w.buf.last(), gpio = pr.kind === 'gpio';
    const volts = gpio ? raw * VDD : raw;
    const digital = gpio || (isFinite(volts) && volts > -0.3 && volts < 5.6 && (t.maxSeen || 0) < 5.6);
    if (isFinite(volts) && volts > (t.maxSeen || 0)) t.maxSeen = volts;
    const ma = curMa(t);
    let state = core.logic(volts, digital && (gpio || t.maxSeen > 1.2));
    if (t.led) state = (ma !== null ? ma > 0.05 : volts > 1.4) ? 'ON' : 'OFF';
    return { volts: volts, raw: raw, ma: ma, state: state, high: state === 'HIGH' || state === 'ON', gpio: gpio };
  }

  function setText(el, cache, key, v) { if (cache[key] !== v) { cache[key] = v; el.textContent = v; } }

  function drawGraph(t, r, now) {
    const cv = t.cv; if (!cv || !cv.getClientRects().length) return;
    const dpr = Math.min(2, root.devicePixelRatio || 1);
    const w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
    if (w < 4 || h < 4) return;
    if (cv.width !== w) cv.width = w; if (cv.height !== h) cv.height = h;
    const g = cv.getContext('2d'); if (!g) return;
    g.clearRect(0, 0, w, h);
    const ring = t.w.buf, pr = t.w.probe;
    const sc0 = core.scale(pr.kind, t.mn, t.mx);
    const sw = core.sweep(ring, now, WINDOW_S, w, h, sc0.lo, sc0.hi, 3 * dpr);
    t.mn = isFinite(sw.mn) ? sw.mn : t.mn; t.mx = isFinite(sw.mx) ? sw.mx : t.mx;
    const sc = core.scale(pr.kind, sw.mn, sw.mx);
    if (sc.lo !== sc0.lo || sc.hi !== sc0.hi) { const again = core.sweep(ring, now, WINDOW_S, w, h, sc.lo, sc.hi, 3 * dpr); sw.pts = again.pts; }
    t.hz = sw.span >= 1.5 && sw.rises >= 2 ? sw.rises / sw.span : 0;
    if (!sw.pts.length) return;
    const col = r.high ? '#ffb24a' : (getComputedStyle(t.el).getPropertyValue('--c') || '#7cf3ff').trim() || '#7cf3ff';
    g.lineJoin = 'round'; g.beginPath();
    sw.pts.forEach((p, k) => { if (k) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); });
    g.strokeStyle = col; g.globalAlpha = 0.22; g.lineWidth = 4 * dpr; g.stroke();
    g.globalAlpha = 1; g.lineWidth = 1.4 * dpr; g.stroke();
    const last = sw.pts[sw.pts.length - 1];
    g.lineTo(last[0], h); g.lineTo(sw.pts[0][0], h); g.closePath();
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, col + '38'); gr.addColorStop(1, col + '00');
    g.fillStyle = gr; g.fill();
  }

  function paint(forceAll) {
    if (!bar || dead) return;
    const ins = I(); if (!ins) return;
    const open = html.getAttribute('data-telbar') === 'open';
    const now = ins.lastT >= 0 ? ins.lastT : 0;
    const parts = [];
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i], r = read(t);
      let num, unit;
      if (r.gpio && r.raw !== r.raw) { num = '—'; unit = ''; }
      else if (t.w.probe.kind === 'gpio' && r.raw > 0 && r.raw < 1) { num = Math.round(r.raw * 100) + ''; unit = '% PWM'; }
      else { num = core.fmtV(r.volts); unit = 'V'; }
      const maTxt = core.fmtMa(r.ma);
      const lineTxt = labelOf(t.w) + ' ' + (r.state && !(num && unit === '% PWM') ? r.state : num + (unit === 'V' ? ' V' : unit)) + (maTxt && t.led ? ' · ' + maTxt + ' mA' : '');
      parts.push(lineTxt);
      if (open || forceAll) {
        setText(t.num, t.cache, 'n', num); setText(t.unit, t.cache, 'u', unit);
        if (t.cache.s !== r.state) { t.cache.s = r.state; t.badge.hidden = !r.state; t.badge.textContent = r.state; }
        const sub = (maTxt ? maTxt + ' mA' : '') + (t.hz ? (maTxt ? ' · ' : '') + core.fmtHz(t.hz) : '');
        setText(t.sub, t.cache, 'm', sub || (t.w.auto ? 'auto-watched' : ''));
        if (t.high !== r.high) { t.high = r.high; t.el.classList.toggle('is-high', r.high); }
        drawGraph(t, r, now);
      }
    }
    if (!open || forceAll) {
      const txt = parts.join('   ·   ') || 'no signals';
      if (lineEl.__t !== txt) { lineEl.__t = txt; lineEl.textContent = txt; }
    }
  }

  function autoInfo() {
    const s = sim(), a = root.app, gpios = [], leds = [];
    if (!s || !a || !a.proj || !a.proj.parts) return { gpios: gpios, leds: leds };
    for (const p of a.proj.parts) {
      if (p.type === 'led') leds.push(p.id);
      else if (p.type === 'esp32' && !gpios.length && running() && typeof s.espRuntime === 'function') {
        const rt = s.espRuntime(p);
        for (let g = 0; g < 40; g++) { const pin = rt && rt.pins ? rt.pins[g] : null; if (pin && pin.out && g !== 1 && g !== 3 && !(g >= 6 && g <= 11)) gpios.push(g); }
      }
    }
    return { gpios: gpios, leds: leds };
  }

  /** Never empty: while the user has pinned nothing, watch what the sketch drives and the circuit's LEDs. */
  function autoWatch() {
    const ins = I(); if (!ins || !ins.watch || !ins.Ring) return;
    if (ins.watch.some((w) => !w.auto)) { autoSig = ''; return; }
    // stopped: keep what the run was watching, so the thin line still shows the last values
    if (!running() && ins.watch.length && ins.watch.every((w) => w.auto)) return;
    const want = core.pickAuto(autoInfo()), s2 = want.map(core.keyOf).join('|');
    if (s2 === autoSig && ins.watch.length === want.length) return;
    autoSig = s2;
    ins.watch = want.map((pr, i) => ({ key: core.keyOf(pr), probe: pr, buf: new ins.Ring(1 << 16), col: PALETTE[i % 3], auto: true }));
    rebuildTiles(); apply(true); paint(true);
  }

  function housekeeping() {
    if (dead) return;
    try {
      if (!build()) return;
      const ins = I(); if (!ins) return;
      const r = running();
      if (r !== wasRunning) { wasRunning = r; apply(true); }
      else apply(false);
      autoWatch();
      const now = (ins.watch || []).map((w) => w.key).join('|');
      if (now !== sig) { rebuildTiles(); paint(true); }
    } catch (e) { fail(e); }
  }

  function fail(e) {
    errors++;
    if (root.console && errors === 1) root.console.warn('telemetry bar:', e && e.message);
    if (errors >= 5) { dead = true; if (bar) bar.hidden = true; html.style.setProperty('--telbar-h', '0px'); html.removeAttribute('data-telbar'); }
  }

  function frame(ts) {
    root.requestAnimationFrame(frame);
    if (dead || !bar || doc.hidden) return;
    if (ts - lastPaint < minGap) return;
    const open = html.getAttribute('data-telbar') === 'open';
    if (!open && ts - lastLine < 250) return;
    if (!bar.getClientRects().length) return;
    lastPaint = ts; if (!open) lastLine = ts;
    const t0 = root.performance ? root.performance.now() : 0;
    try { paint(false); } catch (e) { fail(e); }
    const dt = (root.performance ? root.performance.now() : 0) - t0;
    paintMs += (dt - paintMs) * 0.2;
    minGap = paintMs > 8 ? 66 : 33;   // slow frames: halve the rate rather than compete with the simulator
  }

  function start() {
    const ins = I();
    if (!ins || !doc.getElementById('center')) { root.setTimeout(start, 250); return; }
    if (root.Features && typeof root.Features.on === 'function' && root.Features.on('scope') === false) return;
    pref = core.cleanPref(String(store(true) || ''));
    html.setAttribute('data-telbar', 'collapsed');
    // the old strip is replaced: its refresh becomes a no-op and rebuilds just refresh our tiles
    if (typeof ins.renderStrip === 'function' && !ins.__telbar) {
      ins.__telbar = true;
      ins.renderStrip = function (rebuild) { if (rebuild) { sig = ''; } };
      const orig = ins.watchProbe;
      // a user's pin replaces the auto-watched signals
      ins.watchProbe = function (pr) { ins.watch = ins.watch.filter((w) => !w.auto); autoSig = ''; return orig.call(ins, pr); };
    }
    build();
    housekeeping();
    interval = root.setInterval(housekeeping, 250);
    root.requestAnimationFrame(frame);
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start); else start();
  api.state = () => ({ open: html.getAttribute('data-telbar'), tiles: tiles.length, errors: errors, dead: dead, pref: pref, paintMs: paintMs, minGap: minGap, h: html.style.getPropertyValue('--telbar-h') });
})(typeof window !== 'undefined' ? window : globalThis);
