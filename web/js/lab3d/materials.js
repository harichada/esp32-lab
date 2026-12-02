/* Lab3D materials: one shared PBR material per surface kind, created on first use. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Lab3D = root.Lab3D || (root.Lab3D = {});

  /** @type {Record<string, { color: number, metalness: number, roughness: number, emissive?: number }>} */
  const SPEC = {
    gold: { color: 0xd9b24a, metalness: 1, roughness: 0.28 },         // ENIG contacts
    tin: { color: 0xc9ced3, metalness: 1, roughness: 0.34 },          // solder, tinned leads
    shield: { color: 0xb9bec4, metalness: 1, roughness: 0.42 },       // brushed RF can
    steel: { color: 0xa9afb6, metalness: 1, roughness: 0.3 },         // USB shell, crystal can
    ic: { color: 0x17191d, metalness: 0.05, roughness: 0.62 },        // moulded package
    plastic: { color: 0x101114, metalness: 0, roughness: 0.7 },       // header plastic, plungers
    ceramic: { color: 0xb59a6a, metalness: 0, roughness: 0.75 },      // MLCC body
    resistor: { color: 0x1b1c20, metalness: 0, roughness: 0.6 },      // chip resistor
    modulePcb: { color: 0x14181c, metalness: 0.1, roughness: 0.7 },
  };

  /** @param {{ THREE: any }} engine @param {number} envIntensity */
  function createMaterials(engine, envIntensity) {
    const T = engine.THREE, hasEnv = envIntensity > 0;
    /** @type {Map<string, any>} */
    const cache = new Map();
    /** @type {Set<any>} */
    const textures = new Set();

    /** @param {string} name */
    function get(name) {
      let m = cache.get(name);
      if (m) return m;
      const s = SPEC[name];
      if (!s) throw new Error('lab3d: unknown material ' + name);
      // A full metal reflects only its surroundings. With no reflection map it would render black, so it is drawn as a part-metal instead.
      m = new T.MeshStandardMaterial({ color: s.color, metalness: hasEnv ? s.metalness : Math.min(s.metalness, 0.35), roughness: s.roughness, envMapIntensity: envIntensity });
      cache.set(name, m);
      return m;
    }
    /** FR4 body in the board's solder-mask colour. @param {string} hex */
    function fr4(hex) {
      const key = 'fr4:' + hex;
      let m = cache.get(key);
      if (!m) { m = new T.MeshStandardMaterial({ color: new T.Color(hex), metalness: 0.05, roughness: 0.82, envMapIntensity: envIntensity * 0.6 }); cache.set(key, m); }
      return m;
    }
    /** A textured, optionally transparent sheet (solder mask, copper, markings). @param {string} key @param {any} texture @param {{ transparent?: boolean, roughness?: number, metalness?: number }} [o] */
    function sheet(key, texture, o) {
      const opt = o || {};
      textures.add(texture);
      const m = new T.MeshStandardMaterial({
        map: texture, transparent: !!opt.transparent, metalness: opt.metalness == null ? 0.05 : (hasEnv ? opt.metalness : Math.min(opt.metalness, 0.3)),
        roughness: opt.roughness == null ? 0.8 : opt.roughness, envMapIntensity: envIntensity * 0.6,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      });
      cache.set('sheet:' + key, m);
      return m;
    }
    /** An LED die. Emission is set per frame from solved state. @param {string} id @param {string} hex */
    function led(id, hex) {
      const m = new T.MeshStandardMaterial({ color: new T.Color(hex).multiplyScalar(0.35), emissive: new T.Color(hex), emissiveIntensity: 0, metalness: 0, roughness: 0.35, envMapIntensity: envIntensity });
      cache.set('led:' + id, m);
      return m;
    }

    return {
      get: get, fr4: fr4, sheet: sheet, led: led,
      count: () => cache.size,
      dispose() {
        for (const m of cache.values()) m.dispose();
        for (const t of textures) t.dispose();
        cache.clear(); textures.clear();
      },
    };
  }

  Lab3D.createMaterials = createMaterials;
  Lab3D.MATERIAL_NAMES = Object.keys(SPEC);
})(typeof window !== 'undefined' ? window : globalThis);
