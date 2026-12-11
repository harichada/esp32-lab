/* Afterglow round 5: dot grid on the floor plane under the 3D board (Learn, Quiz, Boards explorer).
   Loaded only by js/afterglow/skin.js, which the server adds only when SIM_THEME=afterglow.
   A flat plane just under the header pins, with a dot shader:
   - the dots are crisp near the board and fade into the fog with distance (on the floor, and with depth),
   - dots near the board pick up a very faint amber tint, as if lit by the LED,
   - the material itself is never lit and never writes depth, so the board and pins are untouched. */
(function (root) {
  'use strict';
  var doc = root.document;
  var FLOOR_Y = -10.6;           // mm: header pins end near -9.1, the board underside is at 0
  var VERT = [
    'varying vec3 vWorld;',
    'void main() {',
    '  vec4 w = modelMatrix * vec4(position, 1.0);',
    '  vWorld = w.xyz;',
    '  gl_Position = projectionMatrix * viewMatrix * w;',
    '}'
  ].join('\n');
  var FRAG = [
    'precision highp float;',
    'varying vec3 vWorld;',
    'uniform vec3 uCenter;',
    'uniform float uSpacing;',
    'uniform vec3 uDot;',
    'uniform vec3 uAmber;',
    'void main() {',
    '  vec2 p = vWorld.xz;',
    '  vec2 cell = (fract(p / uSpacing + 0.5) - 0.5) * uSpacing;',
    '  float d = length(cell);',
    '  float aa = max(fwidth(d), 0.0001);',
    '  float dot = 1.0 - smoothstep(0.30 - aa, 0.30 + aa, d);',
    '  vec2 rel = p - uCenter.xz;',
    '  float r = length(rel);',
    '  float floorFade = 1.0 - smoothstep(55.0, 330.0, r);',
    '  float depthFade = 1.0 - smoothstep(260.0, 900.0, length(cameraPosition - vWorld));',
    '  float amber = 1.0 - smoothstep(30.0, 150.0, r);',
    '  vec3 col = mix(uDot, uAmber, 0.55 * amber);',
    '  float a = dot * floorFade * depthFade * (0.34 + 0.10 * amber);',
    '  if (a < 0.004) discard;',
    '  gl_FragColor = vec4(col, a);',
    '}'
  ].join('\n');

  function skinOn() { return doc.documentElement.getAttribute('data-skin') === 'afterglow'; }

  function attach(engine) {
    var T = engine && engine.THREE;
    if (!T || !engine.scene || engine.scene.__agFloor) return;
    engine.scene.__agFloor = true;
    var geo = new T.PlaneGeometry(4000, 4000, 1, 1);
    var mat = new T.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: {
        uCenter: { value: new T.Vector3(0, 0, 0) },
        uSpacing: { value: 2.54 * 2 },
        uDot: { value: new T.Color(0xa9bcd6) },
        uAmber: { value: new T.Color(0xffb24a) },
      },
      transparent: true, depthWrite: false, fog: false,
    });
    var mesh = new T.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = FLOOR_Y;
    mesh.renderOrder = -10;
    mesh.frustumCulled = false;
    mesh.name = 'agFloorDots';
    engine.scene.add(mesh);
    var box = new T.Box3(), size = new T.Vector3(), center = new T.Vector3();
    engine.onFrame(function () {
      // centre the amber tint and the crisp zone on the board, whatever its placement
      box.makeEmpty();
      for (var i = 0; i < engine.scene.children.length; i++) {
        var c = engine.scene.children[i];
        if (c === mesh || !c.visible) continue;
        if (c.isLight || c.isCamera) continue;
        box.expandByObject(c);
      }
      if (box.isEmpty()) return;
      box.getSize(size);
      if (size.x > 1500 || size.z > 1500) return;
      box.getCenter(center);
      mat.uniforms.uCenter.value.set(center.x, 0, center.z);
    });
  }

  function hook() {
    if (!skinOn()) return;
    var L = root.Lab3D;
    if (!L || typeof L.createEngine !== 'function' || L.__agFloorHook) return;
    L.__agFloorHook = true;
    var orig = L.createEngine;
    L.createEngine = function (canvas, opts) {
      var eng = orig.apply(this, arguments);
      try { if (canvas && canvas.id === 'hudCanvas') attach(eng); } catch (e) { /* decoration only */ }
      return eng;
    };
  }
  hook();
  if (typeof root.setInterval === 'function') {
    var n = 0;
    var t = root.setInterval(function () { n += 1; hook(); if ((root.Lab3D && root.Lab3D.__agFloorHook) || n > 60) root.clearInterval(t); }, 250);
    if (t && typeof t.unref === 'function') t.unref();
  }
  root.AfterglowFloor = { attach: attach };
})(typeof window !== 'undefined' ? window : globalThis);
