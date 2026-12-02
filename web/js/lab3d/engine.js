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
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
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
  if (typeof module !== 'undefined' && module && module.exports) module.exports = { createDisposer: createDisposer, glMode: glMode };
})(typeof window !== 'undefined' ? window : globalThis);
