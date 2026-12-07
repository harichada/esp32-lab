/* Parts list (Bill of Materials): derives the physical parts for a project from its parts/wires
   and links each one to a stable Amazon search (no ASINs, so links never go dead). */
(function (root) {
  const AZ = (q) => 'https://www.amazon.com/s?k=' + encodeURIComponent(q);
  const fmtR = (r) => r >= 1e6 ? +(r / 1e6).toFixed(2) + 'MΩ' : r >= 1e3 ? +(r / 1e3).toFixed(2) + 'kΩ' : r + 'Ω';
  const fmtRq = (r) => r >= 1e6 ? +(r / 1e6).toFixed(2) + 'M ohm' : r >= 1e3 ? +(r / 1e3).toFixed(2) + 'k ohm' : r + ' ohm';
  const fmtC = (c) => c >= 1e-6 ? +(c * 1e6).toFixed(2) + 'µF' : c >= 1e-9 ? +(c * 1e9).toFixed(2) + 'nF' : +(c * 1e12).toFixed(0) + 'pF';
  const fmtCq = (c) => c >= 1e-6 ? +(c * 1e6).toFixed(2) + 'uF' : c >= 1e-9 ? +(c * 1e9).toFixed(2) + 'nF' : +(c * 1e12).toFixed(0) + 'pF';
  // type -> (props) => {key, name, q, note?}; null = virtual (instrument/supply/label), not a physical part
  const C = {
    esp32: () => ({ key: 'esp32', name: 'ESP32 dev board (DevKitC / DevKit V1, WROOM-32)', q: 'ESP32 DevKitC V4 WROOM-32', note: 'with USB cable' }),
    breadboard: () => ({ key: 'bb', name: 'Breadboard, 830 tie-points', q: '830 point solderless breadboard' }),
    resistor: (p) => ({ key: 'r' + p.r, name: 'Resistor ' + fmtR(p.r) + ' ¼ W', q: fmtRq(p.r) + ' resistor 1/4W' }),
    capacitor: (p) => ({ key: 'c' + p.c + p.kind, name: (p.kind === 'electrolytic' ? 'Electrolytic' : 'Ceramic') + ' capacitor ' + fmtC(p.c), q: fmtCq(p.c) + ' ' + (p.kind === 'electrolytic' ? 'electrolytic' : 'ceramic') + ' capacitor' }),
    led: (p) => ({ key: 'led' + p.color, name: 'LED 5 mm, ' + p.color, q: '5mm ' + p.color + ' LED diode' }),
    irled: () => ({ key: 'irled', name: 'IR LED 940 nm (TSAL6200)', q: 'TSAL6200 940nm IR LED' }),
    diode: () => ({ key: 'd4148', name: 'Diode 1N4148', q: '1N4148 switching diode' }),
    zener: (p) => ({ key: 'z' + p.vz, name: 'Zener diode ' + p.vz + ' V', q: p.vz + 'V zener diode' }),
    npn: () => ({ key: 'npn', name: 'NPN transistor 2N2222', q: '2N2222 NPN transistor TO-92' }),
    pnp: () => ({ key: 'pnp', name: 'PNP transistor 2N2907', q: '2N2907 PNP transistor TO-92' }),
    nmos: () => ({ key: 'nmos', name: 'N-MOSFET AO3400 (logic level)', q: 'AO3400 N-channel MOSFET' }),
    pushbutton: () => ({ key: 'btn', name: 'Tactile pushbutton 6×6 mm', q: '6x6mm tactile push button switch' }),
    key: () => ({ key: 'btn', name: 'Tactile pushbutton 6×6 mm', q: '6x6mm tactile push button switch' }),
    slideswitch: () => ({ key: 'sw', name: 'Slide switch SPDT', q: 'SPDT mini slide switch breadboard' }),
    potentiometer: (p) => ({ key: 'pot' + p.r, name: 'Potentiometer ' + fmtR(p.r) + ' linear', q: fmtRq(p.r).replace(' ohm', '') + ' linear potentiometer breadboard' }),
    ldr: () => ({ key: 'ldr', name: 'Photoresistor (LDR) GL5528', q: 'GL5528 photoresistor LDR' }),
    battery: () => ({ key: 'lipo', name: 'LiPo battery 3.7 V 1S', q: '3.7V 1S LiPo battery JST' }),
    ldo: () => ({ key: 'ldo', name: 'LDO regulator 3.3 V (MCP1700 / AP2112)', q: 'MCP1700 3.3V LDO regulator' }),
    buzzer: () => ({ key: 'buzz', name: 'Active buzzer 3.3–5 V', q: 'active buzzer module 5V' }),
    ssd1306: () => ({ key: 'oled', name: 'OLED SSD1306 128×64 I2C, 0.96"', q: 'SSD1306 0.96 inch OLED I2C 128x64' }),
    bme280: () => ({ key: 'bme', name: 'BME280 temp/pressure/humidity, I2C', q: 'BME280 sensor module I2C 3.3V' }),
    mpu6050: () => ({ key: 'mpu', name: 'MPU6050 accelerometer/gyro (GY-521)', q: 'MPU6050 GY-521 module' }),
    ili9341: () => ({ key: 'tft', name: 'TFT ILI9341 2.4"/2.8" 240×320 SPI', q: 'ILI9341 2.8 inch TFT SPI 240x320' }),
    mcp3008: () => ({ key: 'adc', name: 'MCP3008 8-ch 10-bit ADC (DIP-16)', q: 'MCP3008 ADC DIP' }),
    sdcard: () => ({ key: 'sd', name: 'microSD card module (SPI) + card', q: 'micro SD card module SPI' }),
    lcd1602: () => ({ key: 'lcd', name: 'LCD 16×2 with I2C backpack (PCF8574)', q: '16x2 LCD I2C PCF8574 module' }),
    servo: () => ({ key: 'servo', name: 'Micro servo SG90', q: 'SG90 micro servo' }),
    neopixel: (p) => ({ key: 'np' + p.n, name: 'NeoPixel strip WS2812B (' + p.n + ' LEDs)', q: 'WS2812B ' + p.n + ' LED strip' }),
    neoring: (p) => ({ key: 'nr' + p.n, name: 'NeoPixel ring WS2812B (' + p.n + ' LEDs)', q: 'WS2812B ' + p.n + ' LED ring' }),
    keypad: () => ({ key: 'keypad', name: '4x4 matrix membrane keypad', q: '4x4 matrix membrane keypad' }),
    battery9v: () => ({ key: 'b9v', name: '9 V battery + snap connector', q: '9V battery snap connector with leads' }),
    aapack: (p) => ({ key: 'aa' + p.n, name: p.n + '×AA battery holder with leads (+ ' + p.n + ' AA cells)', q: p.n + ' AA battery holder with wire leads' }),
    coincell: () => ({ key: 'cr2032', name: 'CR2032 coin cell + holder', q: 'CR2032 battery holder with leads' }),
    bench: () => ({ key: 'bench', name: 'Adjustable DC bench power supply 0–30 V', q: 'adjustable DC bench power supply 30V 5A' }),
    lamp: (p) => ({ key: 'lamp' + p.v, name: 'Miniature incandescent lamp ' + p.v + ' V + holder', q: p.v + 'V miniature incandescent bulb with holder' }),
    motor: () => ({ key: 'motor', name: 'Small DC hobby motor 3–6 V', q: 'small DC hobby motor 3V 6V' }),
    toggle: () => ({ key: 'toggle', name: 'SPST toggle switch', q: 'SPST mini toggle switch' }),
    multimeter: () => ({ key: 'dmm', name: 'Digital multimeter', q: 'digital multimeter' }),
    dht22: () => ({ key: 'dht', name: 'DHT22 / AM2302 temp/humidity', q: 'DHT22 AM2302 sensor module' }),
  };
  // Placement searches build temporary parts with these ids. They are not on the board.
  const PROBE = new Set(['_seat', '_new']);
  function list(proj) {
    const m = new Map();
    const add = (entry, type, props) => {
      const row = m.get(entry.key);
      if (row) row.qty++;
      else m.set(entry.key, { ...entry, qty: 1, type, props });
    };
    const parts = (proj && proj.parts) || [];
    const seen = new Set();
    let hasEsp = false, hasBb = false;
    for (const p of parts) {
      if (!p || PROBE.has(p.id)) continue;
      if (p.type === 'esp32' || p.type === 'pico') hasEsp = true;
      if (p.type === 'breadboard') hasBb = true;
      if (p.id && seen.has(p.id)) continue;
      if (p.id) seen.add(p.id);
      const f = C[p.type]; if (f) add(f(p.props || {}), p.type, p.props);
    }
    // Match the part type, not the catalog key. An ESP32 or breadboard entry
    // whose key is not 'esp32' / 'bb' must not add a second line of each.
    if (parts.length) {
      if (!hasEsp && proj.mode !== 'circuit') add(C.esp32(), 'esp32');
      if (!hasBb) add(C.breadboard(), 'breadboard');
      const w = ((proj && proj.wires) || []).length;
      add({ key: 'jw', name: 'Jumper wires (M-M / M-F assortment)', q: 'breadboard jumper wires dupont kit', note: w ? '~' + w + (w === 1 ? ' wire' : ' wires') + ' in this circuit' : '' }, 'jumper');
    }
    return [...m.values()].map((e) => Object.assign(e, { url: AZ(e.q) }));
  }
  function componentCount(rows) { return (rows || []).reduce((a, e) => a + (e.key === 'jw' ? 0 : e.qty), 0); }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  function text(proj) { return 'Parts list — ' + ((proj && proj.name) || 'project') + '\n' + list(proj).map((e) => `${e.qty} × ${e.name}${e.note ? ' (' + e.note + ')' : ''} — ${e.url}`).join('\n'); }
  // Re-render only while the Parts list tab is the open one. `open` is passed by tests;
  // the editor omits it and the tab panel decides.
  function sync(el, proj, open) {
    if (open === undefined && typeof document !== 'undefined') { const tab = document.getElementById('tab-bom'); open = !!(tab && tab.classList.contains('on')); }
    if (!open) return false;
    render(el, proj); return true;
  }
  function rowHtml(e) {
    const name = esc(e.name);
    const model = /^(.*?) \(([^()]+)\)$/.exec(e.name);
    const note = [model && model[2], e.note].filter(Boolean).join(' · ');
    return `<tr class="bom-row"><th scope="row"><div class="bom-part"><i class="part-sample" aria-hidden="true">${root.PartPreview.art(e.type, e.props)}</i><div>${model ? esc(model[1]) : name}${note ? `<small>${esc(note)}</small>` : ''}</div></div></th>` +
      `<td class="bom-qty">${e.qty}</td><td class="bom-source"><a href="${esc(e.url)}" target="_blank" rel="noopener noreferrer" aria-label="Find ${name} on Amazon (opens in a new tab)"><span>Amazon</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9 2.5h4.5V7m0-4.5-7 7M7 4H4a1.5 1.5 0 0 0-1.5 1.5v6.8A1.2 1.2 0 0 0 3.7 13.5h6.8A1.5 1.5 0 0 0 12 12V9"/></svg></a></td></tr>`;
  }
  function render(el, proj) {
    if (!el) return;
    const rows = list(proj), total = componentCount(rows), name = esc((proj && proj.name) || 'Project');
    const summary = `${total} component${total === 1 ? '' : 's'} · ${rows.length} line item${rows.length === 1 ? '' : 's'}`;
    el.innerHTML = `<div class="bom-h"><div><h2 class="bom-t">${name}</h2>${rows.length ? `<p>${summary}</p>` : ''}</div>` +
      (rows.length ? '<button id="bBomCopy" type="button"><svg class="ic" aria-hidden="true"><use href="#i-copy"/></svg><span aria-live="polite">Copy list</span></button>' : '') + '</div>' +
      (rows.length ? '<div class="bom-manual" hidden><label>Copy the selected list manually:<textarea readonly></textarea></label></div>' +
        '<table class="bom-table"><caption class="sr-only">Parts list for ' + name + '</caption><thead><tr><th scope="col">Component</th><th scope="col" class="bom-qty">Qty</th><th scope="col" class="bom-source"><span>Source</span><span class="bom-vendor">Amazon</span></th></tr></thead><tbody>' +
        rows.map(rowHtml).join('') + '</tbody></table><p class="bom-foot">Amazon links open matching searches. Check the pinout and 3.3 V logic compatibility before buying. Virtual supplies, meters and probes are not listed.</p>' :
        '<div class="bom-empty"><svg class="ic" aria-hidden="true"><use href="#i-chip"/></svg><div><strong>No physical parts yet</strong><p>Add a component from the Parts library to start this list.</p></div></div>');
    if (!rows.length) return;
    const b = el.querySelector('#bBomCopy');
    b.onclick = async () => {
      const value = text(proj), manual = el.querySelector('.bom-manual'), label = b.querySelector('span');
      label.textContent = 'Copy list';
      try { await navigator.clipboard.writeText(value); }
      catch {
        manual.hidden = false;
        const area = manual.querySelector('textarea'); area.value = value; area.focus(); area.select();
        try { if (!document.execCommand('copy')) return; }
        catch { return; } // The selected, labeled text remains available for manual copy.
        b.focus();
      }
      manual.hidden = true;
      label.textContent = 'Copied';
      setTimeout(() => { label.textContent = 'Copy list'; }, 1500);
    };
  }
  root.Bom = { list, text, render, sync, componentCount, CATALOG: C };
  if (typeof module !== 'undefined') module.exports = root.Bom;
})(typeof window !== 'undefined' ? window : globalThis);
