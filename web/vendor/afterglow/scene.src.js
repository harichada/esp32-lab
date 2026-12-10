/* Open Source Box, Afterglow skin: the home page scene (source of vendor/afterglow/scene.min.js). three.js r170, bundled locally with esbuild: esbuild scene.src.js --bundle --format=esm --minify --target=es2020 --legal-comments=eof. */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const ACC = new THREE.Color('#ffb24a');
const ACC_HOT = new THREE.Color('#ff7a12');
const FOG = new THREE.Color('#0a0e16');
const U = 0.254; // 2.54 mm pitch, 1 unit = 10 mm

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, srgb = true) { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }

function glowTexture(inner = 'rgba(255,255,255,1)') {
  const [c, g] = canvas(128, 128); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, inner); gr.addColorStop(0.18, 'rgba(255,255,255,.55)'); gr.addColorStop(0.5, 'rgba(255,255,255,.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return tex(c);
}
function mistTexture(seed) {
  const [c, g] = canvas(256, 256); const r = rng(seed);
  for (let i = 0; i < 26; i++) {
    const x = 50 + r() * 156, y = 70 + r() * 116, rad = 30 + r() * 70;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, 'rgba(255,255,255,' + (0.05 + r() * 0.09) + ')'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  }
  return tex(c);
}
function traceTexture() {
  const N = 1024; const [c, g] = canvas(N, N); g.fillStyle = '#000'; g.fillRect(0, 0, N, N);
  const r = rng(7); const step = 32;
  g.lineCap = 'round'; g.lineJoin = 'round';
  const seg = (pts, w) => { for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0] + ox, p[1] + oy) : g.moveTo(p[0] + ox, p[1] + oy)); g.lineWidth = w; g.stroke(); } };
  const dot = (x, y, rad) => { for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) { g.beginPath(); g.arc(x + ox, y + oy, rad, 0, 7); g.fill(); } };
  for (let i = 0; i < 70; i++) {
    let x = Math.floor(r() * N / step) * step, y = Math.floor(r() * N / step) * step; const pts = [[x, y]];
    const bus = r() < 0.25 ? 3 : 1; let dir = Math.floor(r() * 4);
    for (let k = 0; k < 3 + r() * 5; k++) {
      const L = step * (2 + Math.floor(r() * 7)); const diag = r() < 0.35;
      const dx = [1, 0, -1, 0][dir], dy = [0, 1, 0, -1][dir];
      if (diag) { x += (dx || (r() < .5 ? 1 : -1)) * L * 0.5; y += (dy || (r() < .5 ? 1 : -1)) * L * 0.5; } else { x += dx * L; y += dy * L; }
      pts.push([x, y]); dir = (dir + (r() < 0.5 ? 1 : 3)) % 4;
    }
    const v = 120 + Math.floor(r() * 135); g.strokeStyle = 'rgb(' + v + ',0,0)'; g.fillStyle = 'rgb(' + v + ',' + v + ',0)';
    for (let b = 0; b < bus; b++) seg(pts.map(p => [p[0] + b * 7, p[1] + b * 7]), 2.2);
    dot(pts[0][0], pts[0][1], 4.5); dot(x, y, 4.5);
  }
  // pad fields
  g.fillStyle = 'rgb(90,90,0)';
  for (let i = 0; i < 18; i++) { const x = r() * N, y = r() * N, n = 3 + Math.floor(r() * 10), vert = r() < .5; for (let k = 0; k < n; k++) dot(x + (vert ? 0 : k * 9), y + (vert ? k * 9 : 0), 2.2); }
  const t = tex(c, false); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
function breadboardTexture() {
  const W = 2048, H = 960; const [c, g] = canvas(W, H);
  g.fillStyle = '#c3c8d0'; g.fillRect(0, 0, W, H);
  const cols = 46, px = W / 12 * U; const x0 = (W - (cols - 1) * px) / 2;
  const zToY = z => (z / 5.6 + 0.5) * H;
  const hole = (x, y) => { g.fillStyle = '#2a2e35'; g.fillRect(x - 6, y - 6, 12, 12); g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x - 6, y + 5, 12, 2); };
  const rows = [-2.45, -2.2, -1.65, -1.4, -1.15, -0.9, -0.65, 0.65, 0.9, 1.15, 1.4, 1.65, 2.2, 2.45];
  for (const z of rows) for (let i = 0; i < cols; i++) { if ((z < -2 || z > 2) && i % 6 === 5) continue; hole(x0 + i * px, zToY(z)); }
  g.fillStyle = '#9aa0aa'; g.fillRect(0, zToY(-0.12), W, zToY(0.12) - zToY(-0.12));
  g.fillStyle = 'rgba(40,46,56,.55)'; for (const z of [-2.62, -1.98, 1.98, 2.62]) g.fillRect(x0 - 10, zToY(z) - 2, (cols - 1) * px + 20, 4);
  g.fillStyle = 'rgba(40,46,56,.6)'; g.font = '500 20px monospace'; g.textAlign = 'center';
  for (let i = 0; i < cols; i += 5) { g.fillText(String(i + 1), x0 + i * px, zToY(-1.9)); g.fillText(String(i + 1), x0 + i * px, zToY(1.98) - 8); }
  return tex(c);
}
function pcbTexture() {
  const W = 1030, H = 560; const [c, g] = canvas(W, H);
  const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, '#161b23'); gr.addColorStop(1, '#10141a'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(120,135,155,.18)'; g.lineWidth = 3;
  const r = rng(3); for (let i = 0; i < 40; i++) { const x = r() * W, y = 90 + r() * (H - 180); g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - .5) * 220, y); g.lineTo(x + (r() - .5) * 220, y + (r() - .5) * 140); g.stroke(); }
  const TOP = ['VIN', 'GND', 'D13', 'D12', 'D14', 'D27', 'D26', 'D25', 'D33', 'D32', 'D35', 'D34', 'VN', 'VP', 'EN'];
  const BOT = ['3V3', 'GND', 'D15', 'D2', 'D4', 'RX2', 'TX2', 'D5', 'D18', 'D19', 'D21', 'RX0', 'TX0', 'D22', 'D23'];
  const px = W / 5.15 * U, x0 = W / 2 - 7 * px;
  g.font = '600 15px monospace'; g.textAlign = 'center';
  for (let i = 0; i < 15; i++) {
    const x = x0 + i * px;
    for (const [y, lab, ly] of [[28, TOP[i], 64], [H - 28, BOT[i], H - 52]]) {
      g.fillStyle = '#c9a25a'; g.beginPath(); g.arc(x, y, 17, 0, 7); g.fill(); g.fillStyle = '#05070a'; g.beginPath(); g.arc(x, y, 8, 0, 7); g.fill();
      g.fillStyle = 'rgba(225,230,238,.82)'; g.fillText(lab, x, ly);
    }
  }
  g.font = '600 18px monospace'; g.fillStyle = 'rgba(225,230,238,.8)'; g.textAlign = 'left';
  g.fillText('EN', 30, 150); g.fillText('BOOT', 30, H - 135); g.fillText('DEVKIT V1', 250, H / 2 + 6);
  return tex(c);
}
function canTexture() {
  const [c, g] = canvas(512, 460); const gr = g.createLinearGradient(0, 0, 512, 460); gr.addColorStop(0, '#c5ccd6'); gr.addColorStop(.5, '#9aa3ae'); gr.addColorStop(1, '#b7bec8');
  g.fillStyle = gr; g.fillRect(0, 0, 512, 460); const r = rng(9);
  for (let i = 0; i < 900; i++) { g.fillStyle = 'rgba(255,255,255,' + r() * 0.06 + ')'; g.fillRect(0, r() * 460, 512, 1); }
  g.fillStyle = 'rgba(40,46,56,.55)'; g.font = '600 30px monospace'; g.textAlign = 'center'; g.fillText('ESP32-WROOM-32', 256, 230); g.font = '500 20px monospace'; g.fillText('WI-FI + BT', 256, 270);
  return tex(c);
}

export function start(o) {
  const mobile = !!o.mobile;
  const canvasEl = o.canvas;
  const renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: true, powerPreference: 'high-performance', alpha: false });
  const dprCap = mobile ? 1.5 : 1.75;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, o.capture ? 1 : dprCap));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(FOG, mobile ? 0.034 : 0.03);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.22;

  // sky dome: dark zenith, misty horizon band
  const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color('#020306') }, hor: { value: FOG.clone() }, glow: { value: new THREE.Color('#2a3650') } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 hor; uniform vec3 glow; varying vec3 vP; void main(){ float h = vP.y; vec3 c = mix(hor, top, smoothstep(-0.02, 0.45, h)); c += glow*exp(-abs(h)*5.)*0.9; gl_FragColor = vec4(c,1.); }'
  }));
  scene.add(sky);

  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 1100);

  // lights
  scene.add(new THREE.HemisphereLight('#7f91b0', '#030406', 0.18));
  const key = new THREE.DirectionalLight('#cfdcff', 2.4); key.position.set(-4, 7, -9); scene.add(key);
  const fill = new THREE.DirectionalLight('#5a6a86', 0.22); fill.position.set(8, 3, 9); scene.add(fill);

  // floor of traces
  const traces = traceTexture();
  const floorMat = new THREE.ShaderMaterial({
    uniforms: { uTex: { value: traces }, uTime: { value: 0 }, uRing: { value: 9 }, uFog: { value: FOG.clone().add(new THREE.Color('#2a3650').multiplyScalar(0.9)) }, uDen: { value: scene.fog.density * 0.9 }, uAcc: { value: ACC }, uLed: { value: 0 } },
    vertexShader: 'varying vec3 vW; varying float vD; void main(){ vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; vec4 mv = viewMatrix*w; vD = -mv.z; gl_Position = projectionMatrix*mv; }',
    fragmentShader: [
      'uniform sampler2D uTex; uniform float uTime, uRing, uDen, uLed; uniform vec3 uFog, uAcc; varying vec3 vW; varying float vD;',
      'void main(){',
      ' vec2 uv = vW.xz/16.; vec4 t = texture2D(uTex, uv); float tr = t.r; float via = t.g;',
      ' float d = length(vW.xz - vec2(0.5,0.));',
      ' vec3 base = vec3(0.016,0.02,0.03) + vec3(0.03,0.038,0.055)*exp(-d*0.09);',
      ' float rad = uRing*7.0; float band = exp(-pow((d-rad)/1.6,2.))*exp(-uRing*0.55);',
      ' float core = exp(-d*0.22);',
      ' vec3 c = base + tr*vec3(0.05,0.06,0.08)*(0.35+1.4*core) + via*vec3(0.06,0.07,0.09)*core;',
      ' c += tr*uAcc*(band*1.6 + core*uLed*0.12);',
      ' float f = 1.0 - exp(-uDen*uDen*vD*vD); gl_FragColor = vec4(mix(c, uFog, clamp(f,0.,1.)),1.);',
      '}'].join('\n')
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), floorMat); floor.rotation.x = -Math.PI / 2; floor.position.y = -3.2; scene.add(floor);

  // ---------- the build ----------
  const rig = new THREE.Group(); scene.add(rig);
  const mStd = (c, r = .6, m = 0, extra = {}) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: r, metalness: m }, extra));
  const plastic = mStd('#0c0e12', .55), gold = mStd('#d6b46a', .3, 1), steel = mStd('#c9d0d8', .28, 1), black = mStd('#121418', .5);
  const box = (w, h, d, mat, x, y, z, parent = rig) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); parent.add(m); return m; };

  // breadboard
  const bbTop = breadboardTexture();
  const bbSide = mStd('#3c424b', .7);
  const bb = box(12, .9, 5.6, [bbSide, bbSide, mStd('#ffffff', .78, 0, { map: bbTop }), bbSide, bbSide, bbSide], 0, -0.45, 0);
  bb.material[2].color.set('#7d8591');

  // ESP32 DevKit (51.5 x 28 mm), USB at -x
  const esp = new THREE.Group(); esp.position.set(-2.55, 0, 0); rig.add(esp);
  const pcbY = 0.5;
  const pcbM = mStd('#ffffff', .62, 0.05, { map: pcbTexture() });
  const pcbEdge = mStd('#0f1318', .6);
  box(5.15, .16, 2.8, [pcbEdge, pcbEdge, pcbM, pcbEdge, pcbEdge, pcbEdge], 0, pcbY, 0, esp);
  for (const z of [-1.27, 1.27]) {
    box(3.81, .25, .26, plastic, 0, pcbY - .205, z, esp);
    const pinGeo = new THREE.BoxGeometry(.065, .75, .065); const pins = new THREE.InstancedMesh(pinGeo, gold, 15);
    const mm = new THREE.Matrix4(); for (let i = 0; i < 15; i++) { mm.makeTranslation((i - 7) * U, pcbY - .2, z); pins.setMatrixAt(i, mm); } esp.add(pins);
  }
  // module
  box(2.55, .08, 1.8, mStd('#14181f', .6), 1.25, pcbY + .12, 0, esp);
  const can = box(1.72, .3, 1.58, [steel, steel, mStd('#ffffff', .32, 1, { map: canTexture() }), steel, steel, steel], 0.98, pcbY + .31, 0, esp);
  // antenna meander (raised copper under mask)
  const ant = new THREE.Group(); ant.position.set(2.2, pcbY + .165, 0); esp.add(ant);
  const antM = mStd('#3a3f48', .45, .6);
  for (let i = 0; i < 6; i++) { box(.04, .01, 1.3, antM, -0.28 + i * .11, 0, 0, ant); if (i < 5) box(.15, .01, .04, antM, -0.225 + i * .11, 0, (i % 2 ? -.63 : .63), ant); }
  // usb, buttons, chips
  box(.6, .3, .78, steel, -2.42, pcbY + .23, 0, esp);
  for (const z of [-.95, .95]) { box(.42, .16, .42, mStd('#d9dde3', .4, .6), -1.95, pcbY + .16, z, esp); const p = new THREE.Mesh(new THREE.CylinderGeometry(.11, .11, .12, 20), black); p.position.set(-1.95, pcbY + .28, z); esp.add(p); }
  box(.62, .16, .36, black, -1.1, pcbY + .16, -.75, esp);
  box(.5, .1, .5, black, -1.0, pcbY + .13, .35, esp);
  const smd = mStd('#7c736a', .5); const r3 = rng(11);
  for (let i = 0; i < 9; i++) box(.12, .07, .07, i % 3 ? smd : black, -1.6 + r3() * 1.3, pcbY + .11, -.6 + r3() * 1.2, esp);
  // on-board LED (cool, blinks with GPIO2)
  const obLedM = mStd('#9fb6ff', .3, 0, { emissive: new THREE.Color('#7fa2ff'), emissiveIntensity: 0 });
  box(.14, .07, .09, obLedM, -1.55, pcbY + .11, 1.02, esp);

  // resistor (220 ohm: red red brown gold) and LED
  const resPath = new THREE.CatmullRomCurve3([new THREE.Vector3(.95, 0, 1.4), new THREE.Vector3(.95, .38, 1.4), new THREE.Vector3(1.15, .5, 1.4), new THREE.Vector3(2.15, .5, 1.4), new THREE.Vector3(2.35, .38, 1.4), new THREE.Vector3(2.35, 0, 1.4)], false, 'catmullrom', 0.1);
  rig.add(new THREE.Mesh(new THREE.TubeGeometry(resPath, 40, .022, 6), steel));
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(.12, .5, 6, 16), mStd('#cdb99a', .55)); body.rotation.z = Math.PI / 2; body.position.set(1.65, .5, 1.4); rig.add(body);
  [['#b3261e', -.18], ['#b3261e', -.08], ['#5a3a22', .02], ['#c9a24a', .2]].forEach(([c, x]) => { const b = new THREE.Mesh(new THREE.CylinderGeometry(.127, .127, .045, 18), mStd(c, .5, c === '#c9a24a' ? .8 : 0)); b.rotation.z = Math.PI / 2; b.position.set(1.65 + x, .5, 1.4); rig.add(b); });

  const led = new THREE.Group(); led.position.set(3.05, 0, 1.4); rig.add(led);
  for (const [x, h] of [[-.127, 1.05], [.127, .95]]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(.02, .02, h, 6), steel); l.position.set(x, h / 2, 0); led.add(l); }
  const ledM = new THREE.MeshStandardMaterial({ color: '#ffcf8a', roughness: .15, metalness: 0, emissive: ACC_HOT.clone(), emissiveIntensity: .1, transparent: true, opacity: .92 });
  const dome = new THREE.Mesh(new THREE.CylinderGeometry(.25, .25, .42, 28), ledM); dome.position.y = 1.15; led.add(dome);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(.25, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), ledM); cap.position.y = 1.36; led.add(cap);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(.29, .29, .06, 28), ledM); rim.position.y = .96; led.add(rim);
  const glowTex = glowTexture();
  const ledGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: ACC, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0, fog: false }));
  ledGlow.position.y = 1.25; ledGlow.scale.setScalar(3.2); led.add(ledGlow);
  const ledLight = new THREE.PointLight(ACC, 0, 9, 1.6); ledLight.position.y = 1.3; led.add(ledLight);
  const obGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#8fb0ff', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0, fog: false }));
  obGlow.position.set(-1.55, pcbY + .2, 1.02); obGlow.scale.setScalar(.9); esp.add(obGlow);

  // wires: GPIO2 -> R1, LED cathode -> GND rail, ESP GND -> rail
  const v = (x, y, z) => new THREE.Vector3(x, y, z);
  const d2x = esp.position.x + (3 - 7) * U; // D2 is the 4th pin from the USB end on the bottom row
  const wires = [
    { pts: [v(d2x, 0, 1.78), v(d2x, .9, 1.95), v(-0.6, 1.5, 2.15), v(.6, .9, 1.7), v(.95, 0, 1.65)], col: '#2a2f38', sig: true },
    { pts: [v(3.18, 0, 1.65), v(3.3, .55, 2.0), v(3.5, .35, 2.35), v(3.6, 0, 2.45)], col: '#16181c', sig: false },
    { pts: [v(esp.position.x - 6 * U, 0, 1.78), v(esp.position.x - 6 * U, .6, 2.1), v(esp.position.x - 6 * U, 0, 2.45)], col: '#16181c', sig: false },
  ];
  const curves = [];
  for (const w of wires) {
    const cv = new THREE.CatmullRomCurve3(w.pts, false, 'catmullrom', 0.4); curves.push(cv);
    const m = new THREE.Mesh(new THREE.TubeGeometry(cv, 64, .045, 8), mStd(w.col, .45, 0, { emissive: ACC.clone(), emissiveIntensity: 0 })); rig.add(m); w.mesh = m;
    for (const p of [w.pts[0], w.pts[w.pts.length - 1]]) { const tip = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, .3, 6), steel); tip.position.copy(p).setY(.12); rig.add(tip); }
  }
  // current pulses along the signal path (wire -> resistor -> led)
  const pathPts = [...wires[0].pts, ...resPath.points.slice(1), v(2.85, .2, 1.45), v(2.95, .95, 1.4)];
  const signal = new THREE.CatmullRomCurve3(pathPts, false, 'catmullrom', 0.3);
  const NP = mobile ? 10 : 22;
  const pulses = new THREE.InstancedMesh(new THREE.SphereGeometry(.05, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(ACC).multiplyScalar(mobile ? 2.2 : 4), toneMapped: false }), NP);
  rig.add(pulses);
  const pulseGlows = [];
  for (let i = 0; i < (mobile ? 4 : 8); i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: ACC, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 })); s.scale.setScalar(.6); rig.add(s); pulseGlows.push(s); }

  // Raspberry Pi Pico, floating off to the side
  const pico = new THREE.Group(); pico.position.set(-3.2, 3.2, -4.5); pico.rotation.set(1.1, .9, -.1); scene.add(pico);
  const picoM = mStd('#1a2a22', .6, .05);
  box(2.1, .1, 5.1, picoM, 0, 0, 0, pico);
  box(.7, .09, .7, black, 0, .09, .3, pico);
  box(.8, .25, .55, steel, 0, .16, -2.35, pico);
  box(.5, .08, .5, black, -.35, .09, 1.35, pico);
  const padsGeo = new THREE.BoxGeometry(.12, .02, .1); const pads = new THREE.InstancedMesh(padsGeo, gold, 40); const pm = new THREE.Matrix4();
  for (let i = 0; i < 20; i++) for (const s of [0, 1]) { pm.makeTranslation(s ? .98 : -.98, .06, -2.413 + i * U); pads.setMatrixAt(i * 2 + s, pm); } pico.add(pads);

  // glass panels with real screenshots (desktop)
  const panels = [];
  if (o.panels) {
    const loader = new THREE.TextureLoader();
    const conf = [[o.panels[0], 2.3, 5.5, -2.0, -.14], [o.panels[1], 6.6, 4.3, -0.8, -.36], [o.panels[2], 3.4, 2.6, 1.4, -.22]];
    conf.forEach(([src, x, y, z, ry], i) => {
      const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; scene.add(g);
      const t = loader.load(src.url); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      const w = 4.2, h = w * src.h / src.w;
      const back = new THREE.Mesh(new THREE.PlaneGeometry(w + .24, h + .24), new THREE.MeshBasicMaterial({ color: '#0a0e15', transparent: true, opacity: 0, depthWrite: false })); back.position.z = -.01; g.add(back);
      const img = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, color: '#c9cfd8', transparent: true, opacity: 0, toneMapped: false, fog: false, depthWrite: false })); g.add(img);
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(w + .24, h + .24)), new THREE.LineBasicMaterial({ color: '#c8d3e4', transparent: true, opacity: 0 })); g.add(edge);
      const tick = new THREE.Mesh(new THREE.PlaneGeometry(.5, .025), new THREE.MeshBasicMaterial({ color: ACC, transparent: true, opacity: 0, toneMapped: false })); tick.position.set(-w / 2 + .13, h / 2 + .24, 0); g.add(tick);
      panels.push({ g, mats: [back.material, img.material, edge.material, tick.material], base: [.55, .96, .35, 1], y });
    });
  }

  // atmosphere: halo, mist cards, dust
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#22314b', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: .5, fog: false }));
  halo.position.set(0, 1.2, -9); halo.scale.set(34, 20, 1); scene.add(halo);
  const mists = []; const rm = rng(5);
  const nM = mobile ? 7 : 14;
  for (let i = 0; i < nM; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTexture(i + 1), color: '#6f7e98', transparent: true, opacity: .16 + rm() * .16, depthWrite: false, fog: true }));
    const a = rm() * Math.PI * 2, rad = 6 + rm() * 22;
    s.position.set(Math.cos(a) * rad, -2.4 + rm() * 3.2, Math.sin(a) * rad - 4); const sc = 10 + rm() * 16; s.scale.set(sc * 1.8, sc * .7, 1);
    s.userData = { sp: (rm() - .5) * .25, x0: s.position.x }; scene.add(s); mists.push(s);
  }
  const nC = mobile ? 10 : 22;
  for (let i = 0; i < nC; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTexture(40 + i), color: '#7a89a3', transparent: true, opacity: .22 + rm() * .2, depthWrite: false, fog: true }));
    const a = rm() * Math.PI * 2, rad = 3 + rm() * 24;
    s.position.set(Math.cos(a) * rad, -2.9 + rm() * 1.3, Math.sin(a) * rad - 2); const sc = 9 + rm() * 12; s.scale.set(sc * 2.2, sc * .55, 1);
    s.userData = { sp: (rm() - .5) * .25, x0: s.position.x }; scene.add(s); mists.push(s);
  }
  const shaft = new THREE.Mesh(new THREE.ConeGeometry(6.5, 16, 48, 1, true), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { c: { value: new THREE.Color('#5d6f90') } },
    vertexShader: 'varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = uv.y; vN = normalize(normalMatrix*normal); vec4 mv = modelViewMatrix*vec4(position,1.); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
    fragmentShader: 'uniform vec3 c; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float e = pow(abs(dot(vN, vV)), 2.0); float a = e * smoothstep(0.0, 0.35, vY) * smoothstep(1.0, 0.55, vY) * 0.16; gl_FragColor = vec4(c*a, 1.0); }'
  }));
  shaft.position.set(0.2, 5.5, -0.5); scene.add(shaft);
  const ND = mobile ? 420 : 1600; const dp = new Float32Array(ND * 3); const rd = rng(21);
  for (let i = 0; i < ND; i++) { dp[i * 3] = (rd() - .5) * 46; dp[i * 3 + 1] = -3 + rd() * 13; dp[i * 3 + 2] = (rd() - .5) * 40 - 4; }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
  const dust = new THREE.Points(dg, new THREE.PointsMaterial({ map: glowTex, size: mobile ? .09 : .075, color: '#b9c4d6', transparent: true, opacity: .7, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
  scene.add(dust);

  // ---------- camera journey ----------
  // [position, target] per stage: hero, views, firmware, examples, boards, finale
  const K = [
    [v(7.0, 4.4, 17.5), v(-4.0, 1.1, 0)],
    [v(-3.9, 4.8, 19.5), v(-0.2, 3.2, 0)],
    [v(7.0, 3.6, 9.5), v(-0.6, 0.4, 0.6)],
    [v(-10, 3.4, 10), v(3.4, 1.0, -0.5)],
    [v(-8, 5.5, 17), v(3.2, 1.6, -1.5)],
    [v(12, 10.5, 30), v(-7.5, 1.2, 0)],
  ];
  const KM = [ // portrait framing
    [v(15, 8.0, 25), v(-0.2, 4.4, 0)],
    [v(0.3, 5.0, 23), v(0.2, 1.2, 0)],
    [v(4.6, 3.2, 7.5), v(2.3, -0.4, 0.8)],
    [v(0.4, 17, 4.5), v(0.4, 0, 0.6)],
    [v(-3.5, 4.4, 15), v(-6.5, -0.6, -1.5)],
    [v(11, 9.5, 30), v(0, -1, 0)],
  ];
  const posC = new THREE.Vector3(), tgtC = new THREE.Vector3(), posT = new THREE.Vector3(), tgtT = new THREE.Vector3();
  const ease = t => t * t * (3 - 2 * t);
  function targetFor(s, portrait) {
    const k = portrait ? KM : K; const n = k.length - 1; s = Math.max(0, Math.min(n, s));
    const i = Math.min(n - 1, Math.floor(s)), f = ease(s - i);
    posT.lerpVectors(k[i][0], k[i + 1][0], f); tgtT.lerpVectors(k[i][1], k[i + 1][1], f);
    // gentle arc lift between keys
    posT.y += Math.sin(f * Math.PI) * 1.2;
  }

  let composer = null, bloom = null;
  if (!mobile) {
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: o.capture ? 0 : 4 });
    composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), .7, .6, .95); composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }

  function resize() {
    const w = canvasEl.clientWidth || window.innerWidth, h = canvasEl.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w / h < 0.8 ? 42 : 32; camera.updateProjectionMatrix();
    if (composer) { composer.setSize(w, h); }
  }
  resize(); window.addEventListener('resize', resize);

  let mx = 0, my = 0; if (!mobile) window.addEventListener('pointermove', e => { mx = e.clientX / window.innerWidth - .5; my = e.clientY / window.innerHeight - .5; }, { passive: true });

  let lastOn = null, ringT = 9, first = true, ledLevel = 0;
  const tmpM = new THREE.Matrix4(), tmpV = new THREE.Vector3();
  function frame(t, dt) {
    const s = o.getStage();
    const portrait = camera.aspect < 0.8;
    targetFor(s, portrait);
    if (!portrait) { posT.x += mx * 0.8; posT.y -= my * 0.5; }
    const k = first || o.capture ? 1 : 1 - Math.pow(0.0015, dt);
    posC.lerp(posT, k); tgtC.lerp(tgtT, k); first = false;
    camera.position.copy(posC); camera.lookAt(tgtC);

    rig.position.y = Math.sin(t * .6) * .08; rig.rotation.y = Math.sin(t * .23) * .06 - .05; rig.rotation.x = Math.sin(t * .31) * .015;
    pico.position.y = 3.2 + Math.sin(t * .5 + 1) * .12; pico.rotation.y = .9 + Math.sin(t * .2) * .08; pico.visible = s > 3.4 && s < 4.7;

    const on = o.ledOn(t);
    if (on !== lastOn) { if (on) ringT = 0; lastOn = on; }
    ringT += dt;
    ledLevel += ((on ? 1 : 0) - ledLevel) * Math.min(1, dt * 18);
    ledM.emissiveIntensity = .06 + ledLevel * (mobile ? 3.2 : 2.0);
    ledGlow.material.opacity = ledLevel * (mobile ? .75 : .55); ledGlow.scale.setScalar(mobile ? 2.6 + ledLevel * 2.2 : 2.2 + ledLevel * 1.6);
    ledLight.intensity = ledLevel * 7;
    obLedM.emissiveIntensity = ledLevel * 4; obGlow.material.opacity = ledLevel * .7;
    wires[0].mesh.material.emissiveIntensity = ledLevel * .22;
    floorMat.uniforms.uRing.value = ringT; floorMat.uniforms.uLed.value = ledLevel; floorMat.uniforms.uTime.value = t;
    for (let i = 0; i < NP; i++) {
      const u = ((t * .32 + i / NP) % 1); signal.getPointAt(u, tmpV);
      const sc = ledLevel * (0.6 + 0.4 * Math.sin(u * Math.PI));
      tmpM.makeScale(sc, sc, sc).setPosition(tmpV); pulses.setMatrixAt(i, tmpM);
      if (i < pulseGlows.length * (NP / pulseGlows.length) && i % Math.round(NP / pulseGlows.length) === 0) { const gI = i / Math.round(NP / pulseGlows.length) | 0; if (pulseGlows[gI]) { pulseGlows[gI].position.copy(tmpV); pulseGlows[gI].material.opacity = ledLevel * .55; } }
    }
    pulses.instanceMatrix.needsUpdate = true;

    // panels fade in around stage 1
    const pv = Math.max(0, 1 - Math.abs(s - 1) * 1.6);
    panels.forEach((p, i) => { const a = ease(Math.min(1, pv * 1.4)); p.mats.forEach((m, j) => m.opacity = p.base[j] * a); p.g.position.y = p.y + (1 - a) * -0.8 + Math.sin(t * .5 + i) * .05; p.g.visible = a > 0.001; });

    mists.forEach(m => { m.position.x = m.userData.x0 + Math.sin(t * .05 + m.userData.sp * 10) * 2; });
    dust.rotation.y = t * .006; dust.position.y = Math.sin(t * .1) * .3;

    if (composer) composer.render(); else renderer.render(scene, camera);
    o.onFrame && o.onFrame({ cam: camera.position, on });
  }

  // loop with pause on hidden / off-screen
  let raf = 0, running = false, last = performance.now(), acc = 0, clockT = 0;
  const minDt = mobile ? 1 / 30 : 0;
  // watchdog: if the device cannot hold ~20 fps over the first frames, hand back to the poster
  const samples = []; let slowDone = false;
  function loop(now) {
    raf = requestAnimationFrame(loop);
    const raw = (now - last) / 1000;
    if (!slowDone && running && raw > 0 && document.visibilityState === 'visible') { samples.push(raw); if (samples.length >= 60) { slowDone = true; const sorted = samples.slice(1).sort((a, b) => a - b); if (sorted[sorted.length >> 1] > 0.05 && o.onSlow) o.onSlow(); } }
    const dt = Math.min(.1, raw); last = now; acc += dt;
    if (acc < minDt) return; const step = acc; acc = 0; clockT += step;
    frame(clockT, step);
  }
  function play() { if (running || o.capture) return; running = true; last = performance.now(); raf = requestAnimationFrame(loop); }
  function pause() { running = false; cancelAnimationFrame(raf); }
  document.addEventListener('visibilitychange', () => document.hidden ? pause() : (o.isVisible() && play()));
  const api = { play, pause, renderAt(t) { clockT = t; frame(t, 1 / 30); }, renderer };
  frame(0, 1 / 60);
  if (!o.capture) play();
  return api;
}
