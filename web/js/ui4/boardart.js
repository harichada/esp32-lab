/* Layered board drawings for Night Bench. Loaded only with ui=4.
   Callouts sit outside the board. Leaders stay in the margin until the pin edge. */
(function (root) {
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  const ESP = {
    id: 'esp32',
    title: 'ESP32 DevKit',
    viewBox: '0 0 640 440',
    board: { x: 108, y: 86, w: 420, h: 188 },
    fill: '#1C232E',
    span: { x0: 132, pitch: 26, topY: 86, botY: 274, topCount: 15, botCount: 15 },
    hero: ['i2c', 'spi', 'uart'],
    spots: [
      { id: 'i2c', label: 'I2C', header: 'bottom', index: 10, groups: ['i2c'] },
      { id: 'spi', label: 'SPI', header: 'bottom', index: 14, groups: ['spi'] },
      { id: 'uart', label: 'UART', header: 'bottom', index: 12, groups: ['uart'] },
      { id: 'gpio34', label: 'GPIO34', header: 'top', index: 11, groups: ['gpio', 'adc'] },
      { id: 'v33', label: '3V3', header: 'bottom', index: 0, groups: ['power'] },
      { id: 'gnd', label: 'GND', header: 'bottom', index: 1, groups: ['power'] },
      { id: 'gpio2', label: 'GPIO2', header: 'bottom', index: 3, groups: ['gpio', 'adc', 'pwm'] },
      { id: 'en', label: 'EN', edge: 'left', at: 0.28, groups: [] },
      { id: 'boot', label: 'BOOT', edge: 'left', at: 0.48, groups: ['gpio'] },
      { id: 'usb', label: 'USB', edge: 'left', at: 0.72, groups: [] },
    ],
  };

  const PICO = {
    id: 'pico',
    title: 'Raspberry Pi Pico',
    viewBox: '0 0 680 460',
    board: { x: 108, y: 86, w: 460, h: 200 },
    fill: '#1F6B45',
    chip: { x: 170, y: 62, w: 120, h: 76 },
    span: { x0: 128, pitch: 22, topY: 86, botY: 286, topCount: 20, botCount: 20 },
    hero: ['uart', 'i2c', 'spi'],
    spots: [
      { id: 'v33', label: '3V3', header: 'top', index: 4, groups: ['power'] },
      { id: 'adc', label: 'GP26', header: 'top', index: 9, groups: ['gpio', 'adc'] },
      { id: 'spi', label: 'SPI', header: 'top', index: 15, groups: ['spi'] },
      { id: 'uart', label: 'UART', header: 'bottom', index: 0, groups: ['uart'] },
      { id: 'gp0', label: 'GP0', header: 'bottom', index: 0, groups: ['gpio', 'pwm', 'uart'] },
      { id: 'gp1', label: 'GP1', header: 'bottom', index: 1, groups: ['gpio', 'uart'] },
      { id: 'gnd', label: 'GND', header: 'bottom', index: 2, groups: ['power'] },
      { id: 'i2c', label: 'I2C', header: 'bottom', index: 5, groups: ['i2c'] },
      { id: 'usb', label: 'USB', edge: 'left', at: 0.32, groups: [] },
      { id: 'bootsel', label: 'BOOTSEL', edge: 'left', at: 0.52, groups: [] },
      { id: 'led', label: 'GP25', edge: 'left', at: 0.74, groups: ['gpio', 'pwm'] },
      { id: 'rp2040', label: 'RP2040', edge: 'right', at: 0.5, chip: true, groups: [] },
    ],
  };

  const UNO = {
    id: 'uno',
    title: 'Arduino Uno',
    viewBox: '0 0 680 460',
    board: { x: 120, y: 96, w: 420, h: 176 },
    fill: '#1E6B3A',
    span: { x0: 150, pitch: 26, topY: 96, botY: 272, topCount: 14, botX0: 168, botPitch: 28, botCount: 8 },
    hero: ['d13', 'tx', 'a0'],
    spots: [
      { id: 'd13', label: 'D13', header: 'top', index: 0, groups: [] },
      { id: 'tx', label: 'TX', header: 'top', index: 12, groups: [] },
      { id: 'rx', label: 'RX', header: 'top', index: 13, groups: [] },
      { id: 'v5', label: '5V', header: 'bottom', index: 1, groups: ['power'] },
      { id: 'gnd', label: 'GND', header: 'bottom', index: 2, groups: ['power'] },
      { id: 'a0', label: 'A0', header: 'bottom', index: 6, groups: ['adc'] },
      { id: 'usb', label: 'USB', edge: 'left', at: 0.55 },
    ],
  };

  const SPECS = { esp32: ESP, pico: PICO, uno: UNO };

  function pinAt(spec, header, index) {
    const span = spec.span;
    const top = header !== 'bottom';
    const count = top ? span.topCount : span.botCount;
    const i = Math.max(0, Math.min(count - 1, index));
    const x0 = top ? span.x0 : (span.botX0 == null ? span.x0 : span.botX0);
    const pitch = top ? span.pitch : (span.botPitch == null ? span.pitch : span.botPitch);
    return { x: x0 + i * pitch, y: top ? span.topY : span.botY, side: top ? 'top' : 'bottom' };
  }

  function edgePoint(spec, edge, at) {
    const b = spec.board;
    const y = b.y + b.h * at;
    if (edge === 'right') return { x: b.x + b.w, y: y, side: 'right' };
    return { x: b.x, y: y, side: 'left' };
  }

  function chipBox(spec) {
    const b = spec.board;
    const c = spec.chip;
    if (!c) return null;
    return { x: b.x + c.x, y: b.y + c.y, w: c.w, h: c.h };
  }

  function chipAnchor(spec, edge) {
    const box = chipBox(spec);
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    if (edge === 'left') return { x: box.x, y: cy, side: 'left', interior: true };
    if (edge === 'top') return { x: cx, y: box.y, side: 'top', interior: true };
    if (edge === 'bottom') return { x: cx, y: box.y + box.h, side: 'bottom', interior: true };
    return { x: box.x + box.w, y: cy, side: 'right', interior: true };
  }

  function anchor(spec, spot) {
    if (spot.chip && spec.chip) return chipAnchor(spec, spot.edge || 'right');
    if (spot.header) return pinAt(spec, spot.header, spot.index);
    return edgePoint(spec, spot.edge || 'left', spot.at == null ? 0.5 : spot.at);
  }

  function route(pin, label, board) {
    const side = pin.side;
    if (pin.interior && board && (side === 'left' || side === 'right')) {
      const lane = side === 'left' ? board.x - 14 : board.x + board.w + 14;
      const ly = label.y + label.h / 2;
      const lx = side === 'left' ? label.x + label.w : label.x;
      return [{ x: lx, y: ly }, { x: lane, y: ly }, { x: lane, y: pin.y }, { x: pin.x, y: pin.y }];
    }
    if (side === 'left' || side === 'right') {
      const lane = side === 'left' ? pin.x - 14 : pin.x + 14;
      const ly = label.y + label.h / 2;
      const lx = side === 'left' ? label.x + label.w : label.x;
      return [{ x: lx, y: ly }, { x: lane, y: ly }, { x: lane, y: pin.y }, { x: pin.x, y: pin.y }];
    }
    const lane = side === 'top' ? pin.y - 12 : pin.y + 12;
    const lx = label.x + label.w / 2;
    const ly = side === 'top' ? label.y + label.h : label.y;
    return [{ x: lx, y: ly }, { x: lx, y: lane }, { x: pin.x, y: lane }, { x: pin.x, y: pin.y }];
  }

  function layout(spec, spots) {
    const groups = { top: [], bottom: [], left: [], right: [] };
    spots.forEach((spot) => {
      const pin = anchor(spec, spot);
      groups[pin.side].push({ spot: spot, pin: pin });
    });
    const w = 72;
    const h = 28;
    const out = [];
    ['top', 'bottom'].forEach((side) => {
      const row = groups[side].slice().sort((a, b) => a.pin.x - b.pin.x || a.spot.label.localeCompare(b.spot.label));
      let cursor = spec.board.x;
      row.forEach((item) => {
        let x = item.pin.x - w / 2;
        if (x < cursor) x = cursor;
        cursor = x + w + 8;
        const y = side === 'top' ? spec.board.y - h - 22 : spec.board.y + spec.board.h + 22;
        const label = { x: x, y: y, w: w, h: h };
        out.push({ spot: item.spot, pin: item.pin, label: label, points: route(item.pin, label, spec.board) });
      });
    });
    ['left', 'right'].forEach((side) => {
      const row = groups[side].slice().sort((a, b) => a.pin.y - b.pin.y);
      row.forEach((item, n) => {
        const y = spec.board.y + n * (h + 8);
        const x = side === 'left' ? 8 : spec.board.x + spec.board.w + 28;
        const label = { x: x, y: y, w: w, h: h };
        out.push({ spot: item.spot, pin: item.pin, label: label, points: route(item.pin, label, spec.board) });
      });
    });
    return out;
  }

  function inside(board, x, y) {
    return x > board.x + 0.6 && x < board.x + board.w - 0.6 && y > board.y + 0.6 && y < board.y + board.h - 0.6;
  }

  function crosses(points, board) {
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      if (inside(board, a.x, a.y) || inside(board, b.x, b.y)) return true;
      const steps = 8;
      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        if (inside(board, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return true;
      }
    }
    return false;
  }

  function pathD(points) {
    return points.map((p, i) => (i ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join(' ');
  }

  function dots(spec) {
    const span = spec.span;
    let s = '';
    const rows = [
      [span.topCount, span.x0, span.pitch, span.topY],
      [span.botCount, span.botX0 == null ? span.x0 : span.botX0, span.botPitch == null ? span.pitch : span.botPitch, span.botY],
    ];
    rows.forEach((row) => {
      for (let i = 0; i < row[0]; i++) {
        s += '<circle class="ba-pin" cx="' + (row[1] + i * row[2]).toFixed(1) + '" cy="' + row[3] + '" r="3.2"/>';
      }
    });
    return s;
  }

  function body(spec) {
    const b = spec.board;
    let s = '<rect class="ba-pcb" fill="' + spec.fill + '" x="' + b.x + '" y="' + b.y + '" width="' + b.w + '" height="' + b.h + '" rx="14"/>';
    if (spec.id === 'esp32') {
      s += '<rect class="ba-mod" x="' + (b.x + 150) + '" y="' + (b.y + 46) + '" width="210" height="96" rx="4"/>';
      s += '<text class="ba-silk" x="' + (b.x + 255) + '" y="' + (b.y + 100) + '" text-anchor="middle">ESP32-WROOM-32</text>';
      s += '<rect class="ba-usb" x="' + (b.x - 18) + '" y="' + (b.y + 70) + '" width="22" height="36" rx="3"/>';
    } else if (spec.id === 'pico') {
      const c = chipBox(spec);
      s += '<rect class="ba-mod" x="' + c.x + '" y="' + c.y + '" width="' + c.w + '" height="' + c.h + '" rx="6"/>';
      s += '<text class="ba-silk" x="' + (c.x + c.w / 2) + '" y="' + (c.y + c.h / 2 + 4) + '" text-anchor="middle">RP2040</text>';
      s += '<rect class="ba-usb" x="' + (b.x - 16) + '" y="' + (b.y + 78) + '" width="20" height="32" rx="3"/>';
    } else if (spec.id === 'uno') {
      s += '<rect class="ba-mod" x="' + (b.x + 150) + '" y="' + (b.y + 48) + '" width="130" height="80" rx="4"/>';
      s += '<text class="ba-silk" x="' + (b.x + 215) + '" y="' + (b.y + 94) + '" text-anchor="middle">ATmega328P</text>';
      s += '<rect class="ba-usb" x="' + (b.x - 22) + '" y="' + (b.y + 64) + '" width="26" height="40" rx="3"/>';
      s += '<circle class="ba-jack" cx="' + (b.x + 46) + '" cy="' + (b.y + 36) + '" r="14"/>';
    }
    s += dots(spec);
    return s;
  }

  function callouts(spec, placed, interactive) {
    let s = '';
    placed.forEach((item) => {
      const id = esc(item.spot.id);
      s += '<path class="learn-leader ba-leader" data-leader="' + id + '" d="' + pathD(item.points) + '" fill="none"/>';
      const box = item.label;
      if (interactive) {
        const groups = esc((item.spot.groups || []).join(' '));
        s += '<g class="learn-spot" data-spot="' + id + '" data-groups="' + groups + '" tabindex="0" role="button" aria-label="' + esc(item.spot.label) + '">';
      } else {
        s += '<g class="ba-call">';
      }
      s += '<rect x="' + box.x + '" y="' + box.y + '" width="' + box.w + '" height="' + box.h + '" rx="8"/>';
      s += '<text x="' + (box.x + box.w / 2) + '" y="' + (box.y + box.h / 2 + 4) + '" text-anchor="middle">' + esc(item.spot.label) + '</text>';
      s += '</g>';
    });
    return s;
  }

  function svgOpen(spec, cls, box) {
    return '<svg class="' + cls + '" viewBox="' + (box || spec.viewBox) + '" role="img" aria-label="' + esc(spec.title) + '">';
  }

  function legend(placed, interactive) {
    const items = placed.map((item) => {
      const label = esc(item.spot.label);
      if (!interactive) return '<li>' + label + '</li>';
      return '<li><button type="button" class="ba-legend-btn" data-legend="' + esc(item.spot.id) + '">' + label + '</button></li>';
    }).join('');
    return '<ul class="ba-legend" aria-label="Callouts">' + items + '</ul>';
  }

  function onEdge(box, x, y) {
    const eps = 0.6;
    const onV = Math.abs(x - box.x) <= eps || Math.abs(x - (box.x + box.w)) <= eps;
    const onH = Math.abs(y - box.y) <= eps || Math.abs(y - (box.y + box.h)) <= eps;
    const inX = x >= box.x - eps && x <= box.x + box.w + eps;
    const inY = y >= box.y - eps && y <= box.y + box.h + eps;
    return (onV && inY) || (onH && inX);
  }

  function render(id, mode) {
    const spec = SPECS[id];
    if (!spec) {
      const name = esc(id || 'board');
      return '<svg class="board-art ba-fallback" viewBox="0 0 168 78" role="img" aria-label="' + name + '"><rect x="8" y="10" width="152" height="58" rx="8"/><text x="84" y="44" text-anchor="middle">' + name + '</text></svg>';
    }
    if (mode === 'card') {
      const b = spec.board;
      const box = (b.x - 28) + ' ' + (b.y - 8) + ' ' + (b.w + 56) + ' ' + (b.h + 16);
      return svgOpen(spec, 'board-art ba-card', box) + body(spec) + '</svg>';
    }
    const wanted = mode === 'hero' ? spec.spots.filter((spot) => spec.hero.indexOf(spot.id) >= 0) : spec.spots;
    const placed = layout(spec, wanted);
    const cls = mode === 'hero' ? 'night-hero-svg' : 'learn-svg ba-lesson';
    const svg = svgOpen(spec, cls) + body(spec) + callouts(spec, placed, mode === 'lesson') + '</svg>';
    return '<div class="ba-fig">' + svg + legend(placed, mode === 'lesson') + '</div>';
  }

  function audit(id) {
    const spec = SPECS[id];
    if (!spec) return { ok: false, missing: true, bad: [] };
    const placed = layout(spec, spec.spots);
    const bad = placed.filter((item) => {
      const end = item.points[item.points.length - 1];
      if (Math.abs(end.x - item.pin.x) > 0.1 || Math.abs(end.y - item.pin.y) > 0.1) return true;
      if (item.pin.interior) {
        const box = chipBox(spec);
        if (!box || !onEdge(box, end.x, end.y)) return true;
        return crosses(item.points.slice(0, -1), spec.board);
      }
      return crosses(item.points, spec.board);
    });
    return { ok: bad.length === 0, bad: bad.map((item) => item.spot.id) };
  }

  const api = {
    specs: SPECS,
    render: render,
    card: (id) => render(id, 'card'),
    hero: (id) => render(id, 'hero'),
    lesson: (id) => render(id, 'lesson'),
    layout: layout,
    route: route,
    crosses: crosses,
    pinAt: pinAt,
    chipBox: chipBox,
    audit: audit,
    esc: esc,
  };
  root.BoardArt = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
