/* Lab3D engine: renderer, frame loop, resize, context loss, disposal, and render stats.
 * Built beside js/view3d.js, which it does not touch. Needs the vendored THREE r134 global. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Lab3D = root.Lab3D || (root.Lab3D = {});

  /** Tracks GPU resources so one call frees them. */
  function createDisposer() {
    /** @type {Set<{ dispose: () => void }>} */
    const items = new Set();
    return {
      /** @template T @param {T} item @returns {T} */
      track(item) { if (item && typeof (/** @type {any} */ (item)).dispose === 'function') items.add(/** @type {any} */ (item)); return item; },
      size: () => items.size,
      disposeAll() { for (const it of items) { try { it.dispose(); } catch (e) { /* already released */ } } items.clear(); },
    };
  }

  function log(/** @type {string} */ msg, /** @type {unknown} */ detail, /** @type {'info'|'warn'|'error'} */ level) {
    if (root.LabDiag) root.LabDiag.log('webgl', msg, detail, level);
  }

  /* Tone curve for the lab's 3D views. A filmic curve bends bright saturated colours toward white, which made
   * red cables pink and every coloured part pale. After the exposure gain, this one leaves a colour as it is up to KNEE, then
   * squeezes only the brightest channel toward 1 and scales the others with it, so the hue is kept. A bright colour
   * that is already nearly white (bare metal under the lamps) goes the rest of the way to white, as it would in a
   * photograph; a saturated one (a lit red LED) stays its colour. */
  const KNEE = 0.8, WASH = 4, EXPOSURE = 0.85;
  const TRUE_COLOUR_GLSL = [
    'vec3 CustomToneMapping( vec3 color ) {',
    '  color *= toneMappingExposure;',
    '  float peak = max( color.r, max( color.g, color.b ) );',
    '  const float knee = ' + KNEE.toFixed(2) + ';',
    '  if ( peak <= knee ) return color;',
    '  float room = 1.0 - knee;',
    '  float squeezed = 1.0 - room * room / ( peak - knee + room );',
    '  color *= squeezed / peak;',
    '  float pale = min( color.r, min( color.g, color.b ) ) / peak;',
    '  float wash = 1.0 - 1.0 / ( ' + WASH.toFixed(2) + ' * pale * ( peak - squeezed ) + 1.0 );',
    '  return mix( color, vec3( squeezed ), wash );',
    '}',
  ].join('\n');
  /** The same curve in JavaScript, for tests. It takes the value after the exposure gain (Lab3D.colour.exposure). @param {number[]} rgb linear @returns {number[]} */
  function trueColour(rgb) {
    const peak = Math.max(rgb[0], rgb[1], rgb[2]);
    if (!(peak > KNEE)) return [rgb[0], rgb[1], rgb[2]];
    const room = 1 - KNEE, squeezed = 1 - room * room / (peak - KNEE + room), k = squeezed / peak;
    const pale = Math.min(rgb[0], rgb[1], rgb[2]) / peak;
    const wash = 1 - 1 / (WASH * pale * (peak - squeezed) + 1);
    return [rgb[0], rgb[1], rgb[2]].map((v) => v * k + (squeezed - v * k) * wash);
  }
  const STOCK_CURVE = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
  /** Puts the curve into the renderer's shader source, once. False when this build of the renderer has no such hook. @param {any} T */
  function useTrueColour(T) {
    const chunks = T && T.ShaderChunk;
    if (!chunks || typeof chunks.tonemapping_pars_fragment !== 'string' || T.CustomToneMapping == null) return false;
    const src = chunks.tonemapping_pars_fragment;
    if (src.indexOf(TRUE_COLOUR_GLSL) >= 0) return true;
    if (src.indexOf(STOCK_CURVE) < 0) return false;
    chunks.tonemapping_pars_fragment = src.replace(STOCK_CURVE, TRUE_COLOUR_GLSL);
    return true;
  }
  /** One sRGB channel, 0 to 1, as the linear value the renderer lights with. @param {number} v */
  const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  /**
   * A colour written the way stylesheets and the 2D editor write it, as linear [r, g, b]. The renderer encodes to
   * sRGB on output, so a value used as it is would be encoded twice and come out pale.
   * @param {number} hex 0xRRGGBB @returns {number[]}
   */
  function linearRgb(hex) { return [toLinear(((hex >> 16) & 255) / 255), toLinear(((hex >> 8) & 255) / 255), toLinear((hex & 255) / 255)]; }

  /** @param {string} search */
  function glMode(search) {
    if (/[?&]gl3d=hw\b/.test(search)) return 'hw';
    if (/[?&]gl3d=soft\b/.test(search)) return 'soft';
    return '';
  }

  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ search?: string, onLost?: () => void, onRestored?: () => void }} [opts]
   */
  function createEngine(canvas, opts) {
    const T = root.THREE;
    if (!T) throw new Error('three-missing');
    const o = opts || {};
    const attrs = { antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: false };
    const gl = /** @type {WebGL2RenderingContext | null} */ (canvas.getContext('webgl2', attrs));
    if (!gl) throw new Error('webgl2-unavailable');

    let info = '';
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) info = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
      info += ' ' + String(gl.getParameter(gl.RENDERER) || '');
    } catch (e) { /* the renderer string is optional */ }
    let softGL = /SwiftShader|llvmpipe|Software|Subzero|Microsoft Basic Render/i.test(info);
    const forced = glMode(o.search || '');
    if (forced === 'hw') softGL = false;
    if (forced === 'soft') softGL = true;

    /** @type {any} */
    let renderer;
    try { renderer = new T.WebGLRenderer({ canvas: canvas, context: gl, antialias: true, alpha: true }); }
    catch (e) {
      // The context exists but the renderer does not: give the context back now instead of waiting for garbage collection.
      try { const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext(); } catch (e2) { /* nothing more to do */ }
      throw e;
    }
    renderer.outputEncoding = T.sRGBEncoding;
    const ownCurve = useTrueColour(T);
    if (!ownCurve) log('This build of the renderer has no place for the lab tone curve. Colours use the filmic curve and look paler.', null, 'warn');
    renderer.toneMapping = ownCurve ? T.CustomToneMapping : T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = EXPOSURE;
    renderer.setClearColor(0x000000, 0);
    const dpr = Math.min(root.devicePixelRatio || 1, softGL ? 1 : 2);
    renderer.setPixelRatio(dpr);

    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(35, 1, 1, 2000);
    camera.position.set(60, 60, 80);

    /** @type {((dt: number, now: number) => void)[]} */
    const frameFns = [];
    const sizeNow = new T.Vector2();
    let raf = 0, running = false, lost = false, last = 0, disposed = false;
    const stats = { frames: 0, ms: 16.7, calls: 0, triangles: 0, geometries: 0, textures: 0 };

    function resize() {
      const host = canvas.parentElement || canvas;
      const w = Math.max(1, Math.floor(host.clientWidth)), h = Math.max(1, Math.floor(host.clientHeight));
      renderer.getSize(sizeNow);
      if (sizeNow.x === w && sizeNow.y === h) return false;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      return true;
    }

    function step(/** @type {number} */ now) {
      raf = 0;
      if (!running || lost || disposed) return;
      const dt = Math.min(0.1, last ? (now - last) / 1000 : 0.016);
      if (last) stats.ms += ((now - last) - stats.ms) * 0.1;
      last = now;
      resize();
      for (let i = 0; i < frameFns.length; i++) {
        try { frameFns[i](dt, now); } catch (e) { log('a frame callback failed and was skipped', String(e), 'error'); }
      }
      if (disposed || lost) return;   // a callback may have shut the view down
      renderer.render(scene, camera);
      stats.frames++;
      stats.calls = renderer.info.render.calls;
      stats.triangles = renderer.info.render.triangles;
      stats.geometries = renderer.info.memory.geometries;
      stats.textures = renderer.info.memory.textures;
      raf = root.requestAnimationFrame(step);
    }

    function start() {
      if (running || disposed) return;
      running = true; last = 0;
      if (!raf && !lost) raf = root.requestAnimationFrame(step);
    }
    function stop() {
      running = false;
      if (raf) { root.cancelAnimationFrame(raf); raf = 0; }
    }

    function onLost(/** @type {Event} */ e) {
      e.preventDefault();
      lost = true;
      if (raf) { root.cancelAnimationFrame(raf); raf = 0; }
      log('WebGL context lost. The 3D view is paused and will return when the browser restores it.', null, 'warn');
      if (o.onLost) o.onLost();
    }
    function onRestored() {
      lost = false; last = 0;
      log('WebGL context restored.', null, 'info');
      if (o.onRestored) o.onRestored();
      if (running && !raf) raf = root.requestAnimationFrame(step);
    }
    function onVisibility() {
      // A hidden tab stops the loop; coming back resets the clock so dt does not jump.
      if (root.document.hidden) { if (raf) { root.cancelAnimationFrame(raf); raf = 0; } }
      else if (running && !lost && !raf) { last = 0; raf = root.requestAnimationFrame(step); }
    }
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    root.document.addEventListener('visibilitychange', onVisibility);

    return {
      THREE: T, renderer: renderer, scene: scene, camera: camera, canvas: canvas, softGL: softGL, rendererInfo: info.trim(),
      start: start, stop: stop, resize: resize,
      /** @param {(dt: number, now: number) => void} fn */
      onFrame(fn) { if (frameFns.indexOf(fn) < 0) frameFns.push(fn); return () => { const i = frameFns.indexOf(fn); if (i >= 0) frameFns.splice(i, 1); }; },
      /** Draw one frame now, outside the loop. */
      renderOnce() { if (!lost && !disposed) { resize(); renderer.render(scene, camera); stats.calls = renderer.info.render.calls; stats.triangles = renderer.info.render.triangles; } },
      stats: () => Object.assign({ running: running, lost: lost }, stats),
      isLost: () => lost,
      dispose() {
        if (disposed) return;
        disposed = true;
        stop();
        frameFns.length = 0;
        canvas.removeEventListener('webglcontextlost', onLost);
        canvas.removeEventListener('webglcontextrestored', onRestored);
        root.document.removeEventListener('visibilitychange', onVisibility);
        scene.environment = null;
        renderer.renderLists.dispose();
        renderer.dispose();
        try { renderer.forceContextLoss(); } catch (e) { /* the context is already gone */ }
      },
    };
  }

  Lab3D.createEngine = createEngine;
  Lab3D.createDisposer = createDisposer;
  Lab3D.glMode = glMode;
  Lab3D.colour = { linearRgb: linearRgb, trueColour: trueColour, useTrueColour: useTrueColour, glsl: TRUE_COLOUR_GLSL, exposure: EXPOSURE };
  if (typeof module !== 'undefined' && module && module.exports) module.exports = { createDisposer: createDisposer, glMode: glMode, colour: Lab3D.colour };
})(typeof window !== 'undefined' ? window : globalThis);
