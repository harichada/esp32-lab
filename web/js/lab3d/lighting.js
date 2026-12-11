/* Lab3D lighting: a cool key, a warm rim, a soft fill, and a procedural studio
 * environment for reflections. THREE r134 does not ship RoomEnvironment in this
 * repo's vendor folder, so the studio is a handful of emissive panels baked by
 * PMREMGenerator. Software GL skips the bake and keeps the three lights. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Lab3D = root.Lab3D || (root.Lab3D = {});
  const ENV_INTENSITY = 0.35;

  /** @param {any} T @param {{ track: Function }} bin */
  function studioScene(T, bin) {
    const scene = new T.Scene();
    const geo = bin.track(new T.BoxGeometry(1, 1, 1));
    const wall = bin.track(new T.MeshBasicMaterial({ color: 0x0b1018, side: T.BackSide }));
    const room = new T.Mesh(geo, wall);
    room.scale.set(40, 24, 40);
    scene.add(room);
    /** @param {number} color @param {number} gain @param {number[]} pos @param {number[]} size */
    function panel(color, gain, pos, size) {
      const mat = bin.track(new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(gain) }));
      const m = new T.Mesh(geo, mat);
      m.position.set(pos[0], pos[1], pos[2]);
      m.scale.set(size[0], size[1], size[2]);
      scene.add(m);
    }
    panel(0xe0f2fe, 9, [-8, 11.5, 6], [14, 0.4, 10]);   // cool overhead softbox
    panel(0xfff1cf, 5, [17, 4, -12], [0.4, 9, 9]);      // warm rim card, kept pale so bare metal stays silver
    panel(0xffffff, 3, [-18, 3, -4], [0.4, 7, 12]);     // neutral side fill
    panel(0x9fb7d6, 1.5, [0, -11.5, 0], [30, 0.4, 30]); // floor bounce
    return scene;
  }

  /**
   * @param {{ THREE: any, scene: any, renderer: any, softGL: boolean }} engine
   * @returns {{ envIntensity: number, hasEnv: boolean, dispose: () => void }}
   */
  function setupLighting(engine) {
    const T = engine.THREE, scene = engine.scene;
    const bin = Lab3D.createDisposer();
    // Without a reflection map the direct lights carry the whole picture, so they are set a little lower.
    const key = new T.DirectionalLight(0xe0f2fe, engine.softGL ? 0.95 : 1.25);
    key.position.set(-40, 90, 55);
    const rim = new T.DirectionalLight(0xfde68a, 0.75);
    rim.position.set(60, 35, -70);
    const fill = new T.HemisphereLight(0xcfe3ff, 0x10141c, engine.softGL ? 0.55 : 0.45);
    // A bounce from below, so the underside of a board is readable when it is turned over. It faces up, so it adds nothing to the top face.
    const under = new T.DirectionalLight(0xdbe7f5, engine.softGL ? 0.8 : 0.7);
    under.position.set(20, -90, 30);
    scene.add(key, rim, fill, under);

    let hasEnv = false;
    /** @type {any} */
    let target = null;
    if (!engine.softGL) {
      try {
        const pmrem = new T.PMREMGenerator(engine.renderer);
        target = pmrem.fromScene(studioScene(T, bin), 0.04);
        scene.environment = target.texture;
        hasEnv = true;
        pmrem.dispose();
      } catch (e) {
        scene.environment = null;
        if (root.LabDiag) root.LabDiag.log('webgl', 'The studio reflection map could not be built. The board is lit by the direct lights only.', String(e), 'warn');
      }
    }

    return {
      envIntensity: hasEnv ? ENV_INTENSITY : 0,
      hasEnv: hasEnv,
      dispose() {
        scene.remove(key, rim, fill, under);
        scene.environment = null;
        if (target) target.dispose();
        bin.disposeAll();
      },
    };
  }

  Lab3D.setupLighting = setupLighting;
  Lab3D.ENV_INTENSITY = ENV_INTENSITY;
})(typeof window !== 'undefined' ? window : globalThis);
