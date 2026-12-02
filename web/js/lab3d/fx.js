/* Lab3D effects: a ring that expands from a point, and smoke rising from a soldering tip.
 * Both use buffers made once and reused. With reduced motion the ring is a still mark and
 * there is no smoke. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Lab3D = root.Lab3D || (root.Lab3D = {});
  // One query object for the page. Reading .matches is free; asking matchMedia again every frame is not.
  const motion = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const still = () => !!(motion && motion.matches);

  /** A flat ring that grows and fades. @param {{ THREE: any, scene: any }} engine */
  function createRing(engine) {
    const T = engine.THREE;
    const geo = new T.RingGeometry(0.82, 1, 48);
    geo.rotateX(-Math.PI / 2);
    const mat = new T.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0, depthTest: false, side: T.DoubleSide, toneMapped: false });
    const mesh = new T.Mesh(geo, mat);
    mesh.visible = false; mesh.renderOrder = 6;
    engine.scene.add(mesh);
    let t = -1, size = 8;
    return {
      /** @param {any} at THREE.Vector3 @param {number} hex @param {number} [radius] final radius in scene units */
      burst(at, hex, radius) {
        mesh.position.copy(at); mat.color.setHex(hex); size = radius || 8; t = 0; mesh.visible = true;
        if (still()) { mesh.scale.setScalar(size * 0.6); mat.opacity = 0.9; }
      },
      /** @param {number} dt */
      update(dt) {
        if (t < 0) return;
        t += dt;
        const life = still() ? 0.9 : 0.7, k = Math.min(1, t / life);
        if (!still()) { mesh.scale.setScalar(0.4 + (size - 0.4) * (1 - Math.pow(1 - k, 3))); mat.opacity = 0.95 * (1 - k); }
        if (k >= 1) { t = -1; mesh.visible = false; mat.opacity = 0; }
      },
      active: () => t >= 0,
      dispose() { engine.scene.remove(mesh); geo.dispose(); mat.dispose(); },
    };
  }

  /** Smoke from a soldering tip: a fixed pool of points. @param {{ THREE: any, scene: any }} engine @param {number} [count] */
  function createSmoke(engine, count) {
    const T = engine.THREE, n = count || 48;
    const pos = new Float32Array(n * 3), age = new Float32Array(n).fill(-1), drift = new Float32Array(n * 2);
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    const mat = new T.PointsMaterial({ color: 0xcfd6de, size: 1.6, transparent: true, opacity: 0.34, depthWrite: false, sizeAttenuation: true });
    const points = new T.Points(geo, mat);
    points.frustumCulled = false; points.visible = false; points.renderOrder = 6;
    engine.scene.add(points);
    for (let i = 0; i < n; i++) pos[i * 3 + 1] = -9999;
    let next = 0, since = 0, live = 0, sx = 0, sy = 0, sz = 0, on = false;
    return {
      /** Start or move the source. @param {number} x @param {number} y @param {number} z */
      emitAt(x, y, z) { sx = x; sy = y; sz = z; on = !still(); },
      stop() { on = false; },
      /** @param {number} dt */
      update(dt) {
        if (on) {
          since += dt;
          while (since > 0.045) {
            since -= 0.045;
            const i = next; next = (next + 1) % n;
            age[i] = 0; pos[i * 3] = sx; pos[i * 3 + 1] = sy; pos[i * 3 + 2] = sz;
            drift[i * 2] = (((i * 37) % 11) - 5) * 0.12; drift[i * 2 + 1] = (((i * 53) % 13) - 6) * 0.1;
          }
        }
        live = 0;
        for (let i = 0; i < n; i++) {
          if (age[i] < 0) continue;
          age[i] += dt;
          if (age[i] > 1.4) { age[i] = -1; pos[i * 3 + 1] = -9999; continue; }
          pos[i * 3] += drift[i * 2] * dt * 6; pos[i * 3 + 1] += dt * (7 + age[i] * 5); pos[i * 3 + 2] += drift[i * 2 + 1] * dt * 6;
          live++;
        }
        points.visible = live > 0;
        if (live > 0 || on) geo.attributes.position.needsUpdate = true;
      },
      /** Particles in the air on the last update. */
      live: () => live,
      dispose() { engine.scene.remove(points); geo.dispose(); mat.dispose(); },
    };
  }

  Lab3D.fx = { createRing: createRing, createSmoke: createSmoke, still: still };
})(typeof window !== 'undefined' ? window : globalThis);
