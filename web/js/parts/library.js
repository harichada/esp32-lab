/* The Parts library's rows as plain functions: what a part's second line says, what search looks at, and
 * the markup of the drawers. app.js wires the events (drag, click, guest locks) exactly as before. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);

  /** @param {any} s */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
  /** 220 -> "220 Ω", 10000 -> "10 kΩ". @param {number} r */
  const ohms = (r) => (r >= 1e6 ? +(r / 1e6).toFixed(2) + ' MΩ' : r >= 1e3 ? +(r / 1e3).toFixed(2) + ' kΩ' : r + ' Ω');
  /** 0.000001 -> "1 µF". @param {number} c */
  const farads = (c) => (c >= 1e-6 ? +(c * 1e6).toFixed(2) + ' µF' : c >= 1e-9 ? +(c * 1e9).toFixed(2) + ' nF' : +(c * 1e12).toFixed(0) + ' pF');
  /** "100n" + "F" -> "100 nF"; "16M" + "Hz" -> "16 MHz". @param {any} text @param {string} unit */
  function scaled(text, unit) {
    const m = /^([\d.]+)\s*([pnumkM]?)$/.exec(String(text == null ? '' : text));
    if (!m) return '';
    return m[1] + ' ' + (m[2] === 'u' ? 'µ' : m[2]) + unit;
  }
  /** @param {number} n @param {string} word */
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  const INSTRUMENT = 'Virtual instrument', SUPPLY = 'Virtual supply', MOMENTARY = 'Momentary switch';

  /** Parts whose second line is their default value or what they do. Every value comes from the part's own
   * default props or its label; a part not listed here falls back to its bus address or pin count.
   * @type {Record<string, (p: Record<string, any>) => string>} */
  const LINES = {
    breadboard: () => '830 tie points',
    esp32: () => 'ESP-WROOM-32',
    pico: () => 'RP2040',
    resistor: (p) => ohms(p.r) + ' · Axial',
    capacitor: (p) => farads(p.c) + ' · ' + p.kind,
    ccap: (p) => scaled(p.c, 'F') + ' · ' + p.v + ' V',
    ecap: (p) => scaled(p.c, 'F') + ' · ' + p.v + ' V',
    inductor: (p) => scaled(p.l, 'H'),
    crystal: (p) => scaled(p.f, 'Hz'),
    rnet: (p) => ohms(p.r) + ' each',
    led: (p) => '5 mm · ' + p.color,
    rgbled: (p) => 'Common ' + p.common,
    seg7: (p) => 'Common ' + p.common + ' · ' + p.color,
    irled: () => '940 nm infrared',
    diode: () => 'Switching diode',
    zener: (p) => p.vz + ' V',
    nmos: () => 'Logic-level MOSFET',
    pushbutton: () => MOMENTARY,
    key: () => MOMENTARY,
    tact12: () => MOMENTARY,
    latchbtn: () => 'Latching switch',
    toggle: () => 'On-off switch',
    potentiometer: (p) => ohms(p.r) + ' · linear',
    trimmer: (p) => ohms(p.r),
    ldr: () => 'Light-dependent resistor',
    ntc: (p) => ohms(p.r25) + ' at 25 °C',
    keypad: (p) => plural(String(p.keys || '').length, 'key'),
    dipsw4: () => '4 switches',
    dipsw8: () => '8 switches',
    battery: (p) => p.v + ' V · ' + p.label,
    battery9v: (p) => p.v + ' V',
    coincell: (p) => p.v + ' V',
    aapack: (p) => p.n + ' × AA',
    cell18650: (p) => p.mah + ' mAh',
    bench: (p) => '0–' + p.vmax + ' V adjustable',
    acsource: (p) => p.amp + ' V peak · ' + p.freq + ' Hz sine',
    vcc33: () => SUPPLY,
    vcc5: () => SUPPLY,
    ground: () => 'Virtual ground',
    ldo: (p) => p.vreg + ' V regulator',
    fuse: (p) => p.rating + ' A · fast',
    lamp: (p) => p.v + ' V · ' + p.w + ' W',
    motor: (p) => p.v + ' V',
    solenoid: (p) => p.v + ' V',
    buzzer: () => 'Sounds when powered',
    neopixel: (p) => plural(p.n, 'LED'),
    neoring: (p) => plural(p.n, 'LED'),
    voltmeter: () => INSTRUMENT,
    ammeter: () => INSTRUMENT,
    scope: () => INSTRUMENT,
    multimeter: () => INSTRUMENT,
    label: () => 'Text on the canvas',
  };

  /** The second line of a part's row. @param {string} type @param {any} def the part's catalogue entry */
  function detail(type, def) {
    if (!def) return '';
    const props = def.props || {};
    try {
      const line = Object.prototype.hasOwnProperty.call(LINES, type) ? LINES[type](props) : '';
      if (line && !/undefined|NaN/.test(line)) return line;
    } catch (e) { /* fall through to what every part can say */ }
    if (typeof props.addr === 'string' && props.addr) return 'I2C · ' + props.addr;
    let pins = -1;
    try { pins = def.pins({ id: 'T', type: type, x: 0, y: 0, rot: 0, props: JSON.parse(JSON.stringify(props)) }).length; } catch (e) { pins = -1; }
    if (pins < 0) return '';
    return (/^SPI\b/.test(String(def.cat || '')) ? 'SPI · ' : '') + plural(pins, 'connection');
  }
  /** What the search box matches: name, type, category, detail line and keywords.
   * @param {string} type @param {any} def */
  function hay(type, def) {
    return [def.label, type, def.cat || 'Misc', detail(type, def), def.keywords || ''].join(' ').toLowerCase();
  }
  /** The catalogue as [category, [[type, def], ...]] in registration order. @param {Record<string, any>} T
   * @returns {[string, [string, any][]][]} */
  function groups(T) {
    /** @type {Map<string, [string, any][]>} */ const by = new Map();
    for (const [type, def] of Object.entries(T || {})) {
      const cat = (def && def.cat) || 'Misc';
      if (!by.has(cat)) by.set(cat, []);
      /** @type {[string, any][]} */ (by.get(cat)).push([type, def]);
    }
    return Array.from(by.entries());
  }
  const CHEVRON = '<svg class="pcat-chev" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  /** @param {string} type @param {any} def @param {string} cat */
  function rowHtml(type, def, cat) {
    const line = detail(type, def);
    return '<div class="pitem" role="button" tabindex="0" draggable="true" data-type="' + esc(type) + '" data-cat="' + esc(cat) + '" data-q="' + esc(hay(type, def)) +
      '" title="' + esc(def.label) + ' — drag onto the canvas or click to add">' +
      '<span class="spec" aria-hidden="true"></span>' +
      '<span class="pitem-text"><span class="pitem-name">' + esc(def.label) + '</span>' + (line ? '<span class="pitem-detail">' + esc(line) + '</span>' : '') + '</span>' +
      '<span class="pitem-add" aria-hidden="true">+</span></div>';
  }
  /** The whole list: a drawer per category, then the empty state. @param {[string, [string, any][]][]} cats */
  function html(cats) {
    let out = '';
    cats.forEach(([cat, list], i) => {
      out += '<button type="button" class="pcat" data-cat="' + esc(cat) + '" aria-expanded="true" aria-controls="palGroup' + i + '">' +
        '<span class="pcat-name">' + esc(cat) + '</span><span class="pcat-rule" aria-hidden="true"></span><span class="pcat-n">' + list.length + '</span>' + CHEVRON + '</button>' +
        '<div class="pgrid" id="palGroup' + i + '" data-cat="' + esc(cat) + '">' + list.map(([type, def]) => rowHtml(type, def, cat)).join('') + '</div>';
    });
    return out + '<div class="pal-empty" role="status" hidden><strong>No matching parts</strong><span>Try another search or category.</span></div>';
  }

  /** Show the parts that match, open any drawer that holds a match, hide drawers left empty and recount.
   * Works on the whole document because a phone moves the rows out of their drawers into its carousel.
   * @param {Document} doc @param {string} query */
  function applySearch(doc, query) {
    const q = String(query || '').trim().toLowerCase();
    let shown = 0;
    /** @type {Record<string, number>} */ const per = {};
    doc.querySelectorAll('.pitem').forEach((node) => {
      const it = /** @type {HTMLElement} */ (node);
      const match = !q || String(it.dataset.q || '').includes(q);
      it.hidden = !match;
      if (match) { shown++; const c = String(it.dataset.cat || ''); per[c] = (per[c] || 0) + 1; }
    });
    doc.querySelectorAll('.pgrid').forEach((node) => {
      const grid = /** @type {HTMLElement} */ (node), head = /** @type {HTMLElement | null} */ (grid.previousElementSibling);
      const n = per[String(grid.dataset.cat || '')] || 0;
      grid.hidden = !n;
      if (head) {
        head.hidden = !n;
        const count = head.querySelector('.pcat-n');
        if (count) count.textContent = String(n);
        if (q && n) { grid.classList.remove('closed'); head.classList.remove('closed'); head.setAttribute('aria-expanded', 'true'); }
      }
    });
    const empty = /** @type {HTMLElement | null} */ (doc.querySelector('.pal-empty'));
    if (empty) empty.hidden = shown > 0;
    return shown;
  }
  /** Open or close one drawer. @param {HTMLElement} head */
  function toggle(head) {
    const grid = head.nextElementSibling;
    const closed = !head.classList.contains('closed');
    head.classList.toggle('closed', closed);
    if (grid) grid.classList.toggle('closed', closed);
    head.setAttribute('aria-expanded', String(!closed));
  }
  /** Classic and Glass HUD show the new library; the older looks keep theirs. @param {Document} doc */
  function fresh(doc) {
    const ui = doc && doc.documentElement && doc.documentElement.getAttribute ? doc.documentElement.getAttribute('data-ui') : 'x';
    return !ui || ui === '6';
  }

  const api = { detail: detail, hay: hay, groups: groups, html: html, applySearch: applySearch, toggle: toggle, fresh: fresh };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PartsLibrary = api;
})(typeof window !== 'undefined' ? window : globalThis);
