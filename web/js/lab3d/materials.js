/* Lab3D materials: one shared PBR material per surface kind, created on first use. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Lab3D = root.Lab3D || (root.Lab3D = {});

  /* A colour here is used as a linear value, so it comes out lighter on screen than it is written: the greys, blacks
   * and metals were chosen by eye that way. An entry marked `hue` is a saturated colour, which that lightening turns
   * pale, so it is converted and comes out as written. */
  /** @type {Record<string, { color: number, metalness: number, roughness: number, emissive?: number, hue?: boolean }>} */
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
    // workbench parts
    bbBody: { color: 0xe9e6dc, metalness: 0, roughness: 0.85 },       // breadboard plastic
    resBody: { color: 0xd8c39a, metalness: 0, roughness: 0.7 },       // axial resistor body
    potBase: { color: 0x1f4f8f, hue: true, metalness: 0, roughness: 0.6 },
    knob: { color: 0xd9dde2, metalness: 0.1, roughness: 0.5 },
    capRed: { color: 0xd33333, hue: true, metalness: 0, roughness: 0.55 },       // push-button cap
    oledPcb: { color: 0x1b3f8f, hue: true, metalness: 0.05, roughness: 0.75 },
    block: { color: 0x2a2f38, metalness: 0, roughness: 0.7 },         // a part with no detailed model
    tint: { color: 0xffffff, metalness: 0, roughness: 0.6 },          // coloured per instance (resistor bands)
    pcbBlue: { color: 0x1c4fa0, hue: true, metalness: 0.05, roughness: 0.75 },
    pcbGreen: { color: 0x1f6b3a, hue: true, metalness: 0.05, roughness: 0.75 },
    pcbRed: { color: 0x9b1c1c, hue: true, metalness: 0.05, roughness: 0.75 },
    pcbPurple: { color: 0x5b2a86, hue: true, metalness: 0.05, roughness: 0.75 },
    pcbBlack: { color: 0x14161a, metalness: 0.05, roughness: 0.75 },
    white: { color: 0xf2f2ee, metalness: 0, roughness: 0.6 },         // DHT22 shell, PIR lens
    dhtBlue: { color: 0x2f7fd0, hue: true, metalness: 0, roughness: 0.6 },
    cds: { color: 0xc2552d, hue: true, metalness: 0, roughness: 0.8 },           // cadmium-sulphide cell face
    brass: { color: 0xc9a13a, metalness: 1, roughness: 0.35 },
    aluminium: { color: 0xc4c8cc, metalness: 1, roughness: 0.4 },
    // assembly bench
    holder: { color: 0x161c26, metalness: 0.5, roughness: 0.42 },     // anodised board holder
    tray: { color: 0x18212e, metalness: 0, roughness: 0.82 },         // parts tray, a mid slate so dark chips and bright metal both read
    rubber: { color: 0x16181c, metalness: 0, roughness: 0.92 },       // iron handle
    benchMat: { color: 0x0d1219, metalness: 0, roughness: 0.95 },     // the body of the work mat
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
      m = new T.MeshStandardMaterial({ color: s.hue ? new T.Color(s.color).convertSRGBToLinear() : s.color, metalness: hasEnv ? s.metalness : Math.min(s.metalness, 0.35), roughness: s.roughness, envMapIntensity: envIntensity });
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
      const m = new T.MeshStandardMaterial({ color: new T.Color(hex).convertSRGBToLinear().multiplyScalar(0.6), emissive: new T.Color(hex).convertSRGBToLinear(), emissiveIntensity: 0, metalness: 0, roughness: 0.35, envMapIntensity: envIntensity });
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
