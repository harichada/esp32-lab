/* Lab3D camera rig: damped OrbitControls, eased presets, fit, focus, auto-rotate, and
 * keyboard orbit. Uses the vendored THREE.OrbitControls. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Lab3D = root.Lab3D || (root.Lab3D = {});

  /** View directions from the target to the camera. USB is at -x, so the hero view looks from the front left. */
  /** @type {Record<string, [number, number, number]>} */
  const PRESETS = {
    hero: [-0.5, 0.62, 0.82],
    top: [0, 1, 0.001],
    bottom: [0, -1, 0.001],
    front: [0, 0.14, 1],
    bench: [-0.3, 1, 0.66],        // the assembly bench: high enough that the tray in front does not crowd the board
  };
  const easeInOutCubic = (/** @type {number} */ t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const reducedMotion = () => !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);

  /**
   * Distance at which a sphere of `radius` fits the view on both axes.
   * @param {number} radius @param {number} fovDeg @param {number} aspect
   */
  function fitDistance(radius, fovDeg, aspect) {
    const v = (fovDeg * Math.PI) / 180;
    const h = 2 * Math.atan(Math.tan(v / 2) * Math.max(0.1, aspect));
    return radius / Math.sin(Math.min(v, h) / 2);
  }

  /** @param {{ THREE: any, camera: any, canvas: HTMLCanvasElement }} engine */
  function createCameraRig(engine) {
    const T = engine.THREE, cam = engine.camera;
    if (!T.OrbitControls) throw new Error('orbit-controls-missing');
    const controls = new T.OrbitControls(cam, engine.canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.autoRotateSpeed = 1.1;
    controls.screenSpacePanning = true;

    const center = new T.Vector3(), from = { pos: new T.Vector3(), target: new T.Vector3() }, to = { pos: new T.Vector3(), target: new T.Vector3() };
    const tmp = new T.Vector3(), sph = new T.Spherical();
    let radius = 40, tween = 0, tweenLen = 0, preset = 'hero';

    /** @param {any} pos @param {any} target @param {boolean} [instant] */
    function go(pos, target, instant) {
      to.pos.copy(pos); to.target.copy(target);
      if (instant || reducedMotion()) {
        cam.position.copy(pos); controls.target.copy(target); tweenLen = 0; controls.update();
        return;
      }
      from.pos.copy(cam.position); from.target.copy(controls.target);
      tween = 0; tweenLen = 0.6;
    }

    const rig = {
      controls: controls,
      /** @param {any} box THREE.Box3 of the board */
      frame(box) {
        const sphere = box.getBoundingSphere(new T.Sphere());
        center.copy(sphere.center); radius = Math.max(1, sphere.radius);
        controls.minDistance = radius * 0.35;
        controls.maxDistance = radius * 9;
        cam.near = Math.max(0.1, radius / 200); cam.far = radius * 40; cam.updateProjectionMatrix();
      },
      /** @param {string} name @param {boolean} [instant] */
      preset(name, instant) {
        const dir = PRESETS[name] || PRESETS.hero;
        preset = PRESETS[name] ? name : 'hero';
        const dist = fitDistance(radius, cam.fov, cam.aspect) * 1.02;
        tmp.set(dir[0], dir[1], dir[2]).normalize().multiplyScalar(dist).add(center);
        go(tmp, center, instant);
      },
      currentPreset: () => preset,
      /** Fit the whole board without changing the viewing direction. @param {boolean} [instant] */
      fitAll(instant) {
        tmp.copy(cam.position).sub(controls.target);
        if (tmp.lengthSq() < 1e-6) tmp.set(0, 1, 1);
        tmp.normalize().multiplyScalar(fitDistance(radius, cam.fov, cam.aspect) * 1.02).add(center);
        go(tmp, center, instant);
      },
      /** Move in on a point, keeping the viewing direction. @param {any} point @param {number} [size] */
      focus(point, size) {
        tmp.copy(cam.position).sub(controls.target);
        if (tmp.lengthSq() < 1e-6) tmp.set(-0.5, 0.62, 0.82);
        tmp.normalize().multiplyScalar(fitDistance(Math.max(3, size || 6), cam.fov, cam.aspect) * 1.6).add(point);
        go(tmp, point, false);
      },
      /** @param {boolean} on */
      setAutoRotate(on) { controls.autoRotate = !!on && !reducedMotion(); return controls.autoRotate; },
      isAutoRotating: () => !!controls.autoRotate,
      /** Keyboard orbit: angles in radians, zoom as a distance factor. @param {number} dTheta @param {number} dPhi @param {number} zoom */
      nudge(dTheta, dPhi, zoom) {
        tweenLen = 0;
        tmp.copy(cam.position).sub(controls.target);
        sph.setFromVector3(tmp);
        sph.theta += dTheta;
        sph.phi = Math.max(0.02, Math.min(Math.PI - 0.02, sph.phi + dPhi));
        sph.radius = Math.max(controls.minDistance, Math.min(controls.maxDistance, sph.radius * zoom));
        tmp.setFromSpherical(sph);
        cam.position.copy(controls.target).add(tmp);
        controls.update();
      },
      /** @param {number} dt seconds */
      update(dt) {
        if (tweenLen > 0) {
          tween = Math.min(1, tween + dt / tweenLen);
          const k = easeInOutCubic(tween);
          cam.position.lerpVectors(from.pos, to.pos, k);
          controls.target.lerpVectors(from.target, to.target, k);
          if (tween >= 1) tweenLen = 0;
        }
        controls.update();
      },
      isMoving: () => tweenLen > 0,
      dispose() { controls.dispose(); },
    };
    controls.addEventListener('start', () => { tweenLen = 0; });
    return rig;
  }

  Lab3D.createCameraRig = createCameraRig;
  Lab3D.cameraMath = { fitDistance: fitDistance, easeInOutCubic: easeInOutCubic, PRESETS: PRESETS };
  if (typeof module !== 'undefined' && module && module.exports) module.exports = Lab3D.cameraMath;
})(typeof window !== 'undefined' ? window : globalThis);
