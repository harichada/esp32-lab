/* Presentation shared by the component drawer and the bill of materials. */
(function (root) {
  const shots = ['breadboard', 'resistor', 'capacitor', 'ccap', 'ecap', 'led', 'irled', 'pushbutton', 'potentiometer', 'buzzer'];
  const boards = ['esp32', 'pico', 'picow'];
  const jumper = '<svg viewBox="0 0 64 42" aria-hidden="true"><g fill="none" stroke-linecap="round" stroke-width="2.8"><path d="M10 28C20 27 16 6 29 8S42 26 52 15" stroke="#358b85"/><path d="M14 33C30 33 25 12 38 16S45 30 55 21" stroke="#bc6247"/></g><g stroke="#343a36" stroke-width="4"><path d="m7 29 7-2m-3 7 7-2m32-16 5-6m-2 13 5-6"/></g><g stroke="#969b94" stroke-width="1.5"><path d="m3 30 4-1m0 6 4-1m44-24 3-4m0 11 3-4"/></g></svg>';

  function detail(type, d) {
    const p = d.props || {}, P = root.Parts;
    switch (type) {
      case 'breadboard': return 'Solderless board';
      case 'esp32': return 'ESP-WROOM-32';
      case 'pico': return 'RP2040';
      case 'resistor': return P.fmt(P.parseVal(p.r), 'Ω') + ' · Axial';
      case 'potentiometer': case 'trimmer': case 'rnet': return P.fmt(P.parseVal(p.r), 'Ω');
      case 'capacitor': case 'ccap': case 'ecap': return P.fmt(P.parseVal(p.c), 'F');
      case 'inductor': return P.fmt(P.parseVal(p.l), 'H');
      case 'crystal': return P.fmt(P.parseVal(p.f), 'Hz');
      case 'led': return '5 mm · ' + p.color;
      case 'irled': return '940 nm · Infrared';
      case 'pushbutton': case 'key': return 'Momentary switch';
      case 'buzzer': return P.fmt(p.frequency, 'Hz');
      case 'vcc33': case 'vcc5': return 'Supply symbol';
      case 'ground': return 'Circuit reference';
      case 'voltmeter': case 'ammeter': case 'scope': return 'Virtual instrument';
      case 'label': return 'Canvas annotation';
    }
    const n = d.pins({ type, id: 'preview', x: 0, y: 0, rot: 0, props: p }).length;
    return n === 1 ? '1 connection' : n + ' connections';
  }

  function drawing(type, props) {
    const P = root.Parts, d = P.T[type];
    // Only catalog defaults and normalized appearance values enter an SVG renderer.
    const p = { type, id: 'preview', x: 0, y: 0, rot: 0, props: { ...d.props, ...props } };
    const svg = d.svg(p, null).replace(/\sdata-pin="[^"]*"/g, '');
    const b = P.svgLocalBox(svg);
    if (!b) throw new Error('No drawing bounds for ' + type);
    const pad = Math.max(b.w, b.h) * .035;
    return `<svg viewBox="${b.x - pad} ${b.y - pad} ${b.w + pad * 2} ${b.h + pad * 2}" aria-hidden="true" focusable="false">${svg}</svg>`;
  }
  function vector(type, props) {
    try { return drawing(type, props); }
    catch (error) {
      console.warn('Part preview unavailable:', type, error);
      return '<small class="part-no-art">No preview</small>';
    }
  }
  function art(type, props = {}) {
    if (type === 'jumper') return jumper;
    const P = root.Parts, d = P.T[type];
    if (!d) return vector(type);
    if (type === 'led' && props.color && props.color !== d.props.color && Object.hasOwn(P.LEDCOL, props.color)) return vector(type, { color: props.color });
    if (type === 'resistor' && props.r != null) {
      const r = P.parseVal(props.r);
      if (Number.isFinite(r) && r !== P.parseVal(d.props.r)) return vector(type, { r });
    }
    if (type === 'capacitor' && props.kind === 'electrolytic') type = 'ecap';
    const id = type === 'pico' && props.variant === 'picow' ? 'picow' : type;
    const src = boards.includes(id) ? `boards/${id}.webp?v=2` : shots.includes(id) ? `parts/${id}.webp` : '';
    return src ? `<img data-sample="${id}" src="assets/${src}" width="200" height="128" alt="" loading="lazy" decoding="async" draggable="false">` : vector(type);
  }
  if (typeof document !== 'undefined') document.addEventListener('error', event => {
    const img = event.target;
    if (!img.matches || !img.matches('.part-sample img[data-sample]')) return;
    const id = img.dataset.sample;
    console.warn('Part image unavailable; using catalog drawing:', id);
    img.parentNode.innerHTML = id === 'picow' ? vector('pico', { variant: 'picow' }) : vector(id);
  }, true);
  root.PartPreview = { art, detail, shots };
})(typeof window !== 'undefined' ? window : globalThis);
