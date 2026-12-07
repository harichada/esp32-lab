import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

type Point = { x: number; y: number };
type Part = Point & { id: string; type: string; rot: number; props: Record<string, unknown> };
type Project = { id?: string; name: string; mode: string; code: string; parts: Part[]; wires: { id: string; a: Point; b: Point; pts: Point[]; color: string }[] };
type PhysicalWindow = Window & {
  Parts: {
    T: Record<string, { props: Record<string, unknown>; physical?: unknown; pins(p: Part): { name: string; x: number; y: number }[] }>;
    pinWorld(p: Part, pin: Point): Point;
    sensorValue(p: Part, key: string, state: Record<string, unknown>): number;
  };
  app: {
    proj: Project; readOnly: boolean; saveState: string;
    cmd: { loadExample(key: string): Promise<boolean>; view3d(): Promise<void> };
    editor: { select(selection: { part: string } | null): void; fit(): void; focusCanvas(): void };
    sim: { partState(p: Part): Record<string, unknown>; pinVoltage(p: Part, pin: string): number };
    view3d?: {
      active: boolean; fit(): void; arts: { busy: boolean }[];
      parts: Map<string, { mesh: { traverse(fn: (mesh: { geometry?: { type: string } }) => void): void } }>;
    };
    buzzerAudio: { context: AudioContext & { setSinkId(sink: { type: 'none' }): Promise<void> }; voices: Map<string, { gain: GainNode; oscillator: OscillatorNode }> };
  };
};

async function install(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'warning' && message.text().startsWith('3D part')) errors.push(message.text()); });
  await page.route('**/*', route => {
    const host = new URL(route.request().url()).hostname;
    return host === '127.0.0.1' || host === 'localhost' ? route.fallback() : route.abort();
  });
  await page.route('**/api/**', route => route.fulfill({ contentType: 'application/json', body: '{"ok":true}' }));
  await page.routeWebSocket(/\/api\//, socket => socket.onMessage(() => {}));
  return errors;
}

async function ready(page: Page) {
  await expect.poll(() => page.evaluate(() => !!(window as PhysicalWindow).app?.cmd)).toBe(true);
}

async function demo(page: Page, all = false) {
  const project = await page.evaluate(allTypes => {
    const P = (window as PhysicalWindow).Parts;
    const types = allTypes ? ['esp32', ...Object.keys(P.T).filter(type => P.T[type].physical)] : ['esp32', 'buzzer', 'hcsr04', 'pir', 'dht22', 'soil', 'bme280', 'mq2'];
    const parts: Part[] = types.map((type, i) => ({
      id: type.toUpperCase(), type, x: i === 0 ? 50 : 300 + ((i - 1) % 4) * 150,
      y: i === 0 ? 500 : 160 + Math.floor((i - 1) / 4) * 230, rot: 0, props: { ...P.T[type].props },
    }));
    const wires: Project['wires'] = [], esp = parts[0];
    const pin = (part: Part, name: string) => {
      const found = P.T[part.type].pins(part).find(p => p.name === name);
      if (!found) throw new Error('Missing fixture pin ' + part.type + '.' + name);
      return P.pinWorld(part, found);
    };
    const connect = (part: Part, name: string, source: string, color: string) => wires.push({ id: 'W' + wires.length, a: pin(part, name), b: pin(esp, source), color, pts: [] });
    for (const part of parts.slice(1)) {
      if (part.type === 'buzzer') { connect(part, '+', '3V3', 'red'); connect(part, '-', 'GND.1', 'black'); continue; }
      const pins = P.T[part.type].pins(part);
      if (pins.some(p => p.name === 'GND')) connect(part, 'GND', 'GND.1', 'black');
      const supply = pins.find(p => p.name === 'VCC' || p.name === 'VDD');
      if (supply) connect(part, supply.name, ['hcsr04', 'pir', 'mq2'].includes(part.type) ? 'VIN' : '3V3', 'red');
      if (part.type === 'soil') connect(part, 'AO', 'D34', 'yellow');
    }
    return { name: 'Physical components demo', mode: 'circuit', code: '', parts, wires };
  }, all);
  await page.locator('#fileIn').setInputFiles({ name: 'physical-components.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
  await expect.poll(() => page.evaluate(() => (window as PhysicalWindow).app.proj.name)).toBe(project.name);
  await expect.poll(() => page.evaluate(() => (window as PhysicalWindow).app.proj.parts.length)).toBe(project.parts.length);
  await page.evaluate(() => (window as PhysicalWindow).app.editor.fit());
}

async function select(page: Page, id: string) {
  await page.evaluate(part => (window as PhysicalWindow).app.editor.select({ part }), id);
}

async function slider(page: Page, key: string, value: number) {
  await page.locator(`#insp [data-k="${key}"]`).evaluate((element: HTMLInputElement, next) => {
    element.value = String(next);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

test('physical sensor controls affect real voltage and survive undo, redo, save and reload', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?ui=0&ex=blank&resume=0'); await ready(page); await demo(page);
  await select(page, 'SOIL');
  await page.locator('#insp .physical-fields summary').click();
  await slider(page, 'responseMs', 1000);
  await slider(page, 'moist', 100);
  await expect.poll(() => page.evaluate(() => {
    const w = window as PhysicalWindow, p = w.app.proj.parts.find(p => p.id === 'SOIL')!;
    return w.Parts.sensorValue(p, 'moist', w.app.sim.partState(p));
  })).toBeGreaterThan(45);
  await slider(page, 'offset_moist', 10);
  await expect.poll(() => page.evaluate(() => {
    const w = window as PhysicalWindow, p = w.app.proj.parts.find(p => p.id === 'SOIL')!;
    const measured = w.Parts.sensorValue(p, 'moist', w.app.sim.partState(p));
    return Math.abs(w.app.sim.pinVoltage(p, 'AO') / w.app.sim.pinVoltage(p, 'VCC') - (0.84 - 0.46 * measured / 100));
  })).toBeLessThan(0.002);
  await page.evaluate(() => (window as PhysicalWindow).app.editor.focusCanvas());
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => (window as PhysicalWindow).app.proj.parts.find(p => p.id === 'SOIL')!.props.offset_moist)).toBe(0);
  await page.keyboard.press('Control+Shift+z');
  expect(await page.evaluate(() => (window as PhysicalWindow).app.proj.parts.find(p => p.id === 'SOIL')!.props.offset_moist)).toBe(10);
  await page.locator('#insp .physical-fields summary').click();
  await page.locator('#bSave').click();
  await expect.poll(() => page.evaluate(() => (window as PhysicalWindow).app.saveState)).toBe('saved');
  await page.screenshot({ path: test.info().outputPath('physical-properties-desktop.png') });
  const accessibility = await new AxeBuilder({ page }).include('#insp').withRules(['color-contrast', 'label', 'button-name']).analyze();
  expect(accessibility.violations.map(v => v.id)).toEqual([]);
  await page.reload(); await ready(page);
  const saved = await page.evaluate(() => (window as PhysicalWindow).app.proj.parts.find(p => p.id === 'SOIL')!.props);
  expect(saved.responseMs).toBe(1000); expect(saved.offset_moist).toBe(10);
  expect(errors).toEqual([]);
});

test('new physical controls copy an example before editing and reject invalid supply loads on phones', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?ui=0&ex=morse&resume=0'); await ready(page);
  const id = await page.evaluate(() => (window as PhysicalWindow).app.proj.parts.find(p => p.type === 'buzzer')!.id);
  await select(page, id);
  await page.getByRole('button', { name: 'Properties', exact: true }).click();
  await slider(page, 'frequency', 3500);
  expect(await page.evaluate(() => (window as PhysicalWindow).app.readOnly)).toBe(false);
  expect(await page.evaluate(id => (window as PhysicalWindow).app.proj.parts.find(p => p.id === id)!.props.frequency, id)).toBe(3500);
  await page.getByRole('button', { name: 'Circuit', exact: true }).click();
  await demo(page);
  await select(page, 'SOIL');
  await page.getByRole('button', { name: 'Properties', exact: true }).click();
  await page.locator('#insp .physical-fields summary').click();
  const current = page.locator('#insp [data-k="currentMa"]');
  await current.fill('-1'); await current.press('Tab');
  expect(await current.evaluate((input: HTMLInputElement) => input.validity.valid)).toBe(false);
  expect(await page.evaluate(() => (window as PhysicalWindow).app.proj.parts.find(p => p.id === 'SOIL')!.props.currentMa)).toBe(5);
  await current.fill('7.5'); await current.press('Tab');
  await expect.poll(() => page.evaluate(() => (window as PhysicalWindow).app.proj.parts.find(p => p.id === 'SOIL')!.props.currentMa)).toBe(7.5);
  await page.locator('#insp .physical-fields summary').scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('physical-properties-phone.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('buzzer frequency changes the real Web Audio waveform, and Stop releases playback', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?ui=0&ex=blank&resume=0'); await ready(page); await demo(page);
  await select(page, 'BUZZER');
  await page.locator('#insp [data-k="audible"]').check();
  await slider(page, 'frequency', 2500);
  await page.locator('#bRun').click();
  await expect.poll(() => page.evaluate(() => (window as PhysicalWindow).app.buzzerAudio.voices.size)).toBe(1);
  // A real silent sink renders the graph even on hosts without a speaker device.
  await page.evaluate(() => (window as PhysicalWindow).app.buzzerAudio.context.setSinkId({ type: 'none' }));
  await expect.poll(() => page.evaluate(() => (window as PhysicalWindow).app.buzzerAudio.context.currentTime)).toBeGreaterThan(0);
  const peak = () => page.evaluate(async () => {
    const audio = (window as PhysicalWindow).app.buzzerAudio, analyser = audio.context.createAnalyser();
    analyser.fftSize = 4096; analyser.smoothingTimeConstant = 0;
    const voice = audio.voices.get('BUZZER')!;
    voice.gain.connect(analyser); analyser.connect(audio.context.destination);
    await new Promise(resolve => setTimeout(resolve, 300));
    const data = new Float32Array(analyser.frequencyBinCount); analyser.getFloatFrequencyData(data);
    let best = 1; for (let i = 2; i < data.length; i++) if (data[i] > data[best]) best = i;
    voice.gain.disconnect(analyser); analyser.disconnect();
    return { hz: best * audio.context.sampleRate / analyser.fftSize, level: data[best], clock: audio.context.currentTime, state: audio.context.state, hidden: document.hidden, frequency: voice.oscillator.frequency.value, gain: voice.gain.gain.value };
  });
  let actual = await peak(); expect(Math.abs(actual.hz - 2500), JSON.stringify(actual)).toBeLessThan(30); expect(Number.isFinite(actual.level)).toBe(true);
  await slider(page, 'frequency', 3500);
  actual = await peak(); expect(Math.abs(actual.hz - 3500), JSON.stringify(actual)).toBeLessThan(30);
  await page.screenshot({ path: test.info().outputPath('buzzer-properties-running.png') });
  await page.locator('#bStop').click();
  expect(await page.evaluate(() => (window as PhysicalWindow).app.buzzerAudio.voices.size)).toBe(0);
  expect(errors).toEqual([]);
});

test('supported sensors and buzzer render as physical 3D packages rather than image blocks', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?ui=0&ex=blank&resume=0'); await ready(page); await demo(page, true);
  await page.evaluate(() => (window as PhysicalWindow).app.cmd.view3d());
  await expect.poll(() => page.evaluate(() => {
    const view = (window as PhysicalWindow).app.view3d;
    return !!view?.active && view.arts.length >= 15 && view.arts.every(art => !art.busy);
  }), { timeout: 30000 }).toBe(true);
  const geometry = await page.evaluate(() => {
    const view = (window as PhysicalWindow).app.view3d!, result: Record<string, string[]> = {};
    for (const [id, part] of view.parts) {
      result[id] = [];
      part.mesh.traverse(mesh => { if (mesh.geometry) result[id].push(mesh.geometry.type); });
    }
    return result;
  });
  expect(geometry.BUZZER).toContain('RingGeometry');
  expect(geometry.HCSR04.filter(type => type === 'CylinderGeometry')).toHaveLength(2);
  expect(geometry.PIR).toContain('SphereGeometry');
  expect(geometry.DHT22).toContain('ExtrudeGeometry');
  expect(geometry.SOIL).toContain('ExtrudeGeometry');
  expect(Object.keys(geometry)).toHaveLength(17);
  await demo(page);
  await expect.poll(() => page.evaluate(() => (window as PhysicalWindow).app.view3d!.parts.size)).toBe(8);
  await page.locator('[data-collapse="dock"]').click();
  await page.evaluate(() => (window as PhysicalWindow).app.view3d!.fit());
  await select(page, 'BUZZER');
  await expect.poll(() => page.evaluate(() => (window as PhysicalWindow).app.view3d!.arts.every(art => !art.busy))).toBe(true);
  await page.screenshot({ path: test.info().outputPath('physical-components-3d.png') });
  expect(errors).toEqual([]);
});
