// Glass HUD Phase 2 (?ui=6#workbench): four views of one circuit, the 3D bench, jumper wires and
// current markers, probes, environment stimulus, the mission stepper, and the instrument dock.
// Static files only. /api and the run socket are mocked.
import fs from 'fs';
import path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

const SHOTS = path.resolve(__dirname, '../../../hud-evidence');
type W = {
  HudWorkbench: { state: () => any; setView: (v: string) => void; openTab: (t: string, how?: string) => void; setDock: (s: string) => void };
  HudBench3D: { state: () => any; sample: () => { ok: boolean; filled: number; total: number }; screenOf: (t: unknown) => { x: number; y: number } | null; screenOfPart: (id: string) => { x: number; y: number } | null };
  HudStimulus: { state: () => any };
  LabStateBridge: { last: (t: string) => any; stats: () => any; telemetry: any; command: (n: string, p: unknown) => boolean };
  LabAdapter: { warnings: (l: unknown[]) => void; serial: (t: string) => void };
  LabDiag: { dump: () => { level: string; msg: string }[] };
  Instruments: any; Missions: any; Parts: any; app: any;
};
const w = (page: Page) => page.evaluate(() => (window as unknown as W).HudWorkbench.state());
const b3 = (page: Page) => page.evaluate(() => (window as unknown as W).HudBench3D.state());

async function install(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push('pageerror: ' + String(err)));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push('console: ' + msg.text()); });
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    if (host === '127.0.0.1' || host === 'localhost') return route.fallback();
    return route.abort();
  });
  await page.route('**/auth/session', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ signed_in: false, providers: { google: true, github: true }, csrf: '', display_name: '' }),
  }));
  await page.route('**/api/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  await page.routeWebSocket(/\/api\//, (ws) => { ws.onMessage(() => {}); });
  return errors;
}
async function open(page: Page, ex: string, size = { width: 1440, height: 900 }) {
  await page.setViewportSize(size);
  await page.goto(`/?ui=6&ex=${ex}&resume=0`);
  await expect.poll(() => page.evaluate(() => !!(window as unknown as W).app?.cmd && !!(window as unknown as W).HudWorkbench)).toBe(true);
  await expect(page.locator('#hudViewSwitch')).toBeVisible();
}
async function to3d(page: Page) {
  await page.locator('#hudViewSwitch [data-hview="3d"]').click();
  await expect.poll(async () => (await b3(page)).ready, { timeout: 30_000 }).toBe(true);
  await expect.poll(async () => (await b3(page)).stats.frames).toBeGreaterThan(4);
}
async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png') });
}
const errorLog = (page: Page) => page.evaluate(() => (window as unknown as W).LabDiag.dump().filter((d) => d.level === 'error'));

test('four views show one circuit: 2D, Sch, 3D, and Breadboard switch without changing the project', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'blink');
  const before = await page.evaluate(() => JSON.stringify((window as unknown as W).app.proj.parts) + JSON.stringify((window as unknown as W).app.proj.wires));
  await expect(page.locator('#hudViewSwitch button')).toHaveText(['2D', 'Sch', '3D', 'Breadboard']);
  await expect(page.locator('#hudViewSwitch [data-hview="2d"]')).toHaveAttribute('aria-pressed', 'true');

  await page.locator('#hudViewSwitch [data-hview="sch"]').click();
  await expect(page.locator('body')).toHaveClass(/viewsch/);
  await expect(page.locator('#schLayTidy')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#schLayTidy')).toBeVisible();       // "Tidy" stays on the toolbar
  await shot(page, 'p2-view-sch-1440x900');

  await page.locator('#hudViewSwitch [data-hview="bb"]').click();
  await expect(page.locator('#schLayBoard')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#hudViewSwitch [data-hview="bb"]')).toHaveAttribute('aria-pressed', 'true');
  await shot(page, 'p2-view-breadboard-1440x900');

  await to3d(page);
  await expect(page.locator('body')).not.toHaveClass(/viewsch/);
  const s = await b3(page);
  const proj = await page.evaluate(() => ({ parts: (window as unknown as W).app.proj.parts.filter((p: any) => p.type !== 'label').length, wires: (window as unknown as W).app.proj.wires.length }));
  expect(s.bench.parts).toBe(proj.parts);       // every part of the netlist is in the 3D scene (a text label is not a part)
  expect(s.bench.wires).toBe(proj.wires);       // and every wire, no more and no fewer
  expect(s.bench.blocks).toBe(0);
  expect(s.stats.calls).toBeLessThan(60);
  const sample = await page.evaluate(() => (window as unknown as W).HudBench3D.sample());
  expect(sample.filled).toBeGreaterThan(sample.total * 0.03);
  expect(sample.filled).toBeLessThan(sample.total * 0.9);
  await shot(page, 'p2-view-3d-1440x900');

  await page.locator('#hudViewSwitch [data-hview="2d"]').click();
  await expect(page.locator('#hudBench')).toBeHidden();
  await expect(page.locator('#stage')).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify((window as unknown as W).app.proj.parts) + JSON.stringify((window as unknown as W).app.proj.wires))).toBe(before);
  // The command palette's "3D view" opens this 3D view, not the legacy one.
  await page.evaluate(() => (window as unknown as W).app.cmd.view3d());
  await expect.poll(async () => (await w(page)).view).toBe('3d');
  expect(await page.evaluate(() => !!(window as unknown as W).app.view3d)).toBe(false);
  expect(await errorLog(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('the floating toolbar keeps the legacy controls: search parts, wire colour, Tidy, Fit all, 90 degrees, flow, minimap', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'blink');
  for (const id of ['selWireColor', 'cbOrtho', 'cbFlow', 'bFit', 'bUndo', 'bRedo']) await expect(page.locator('#' + id), id).toBeVisible();
  await expect(page.locator('#minimap')).toBeAttached();
  // Search parts opens the parts flyout with the legacy search box focused.
  await page.locator('#hudPartsBtn').click();
  await expect(page.locator('#hudPartsBtn')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#palSearch')).toBeFocused();
  await page.keyboard.type('ultrasonic');
  await expect(page.locator('#palList')).toContainText('HC-SR04');
  await shot(page, 'p2-parts-flyout-1440x900');
  await page.keyboard.press('Escape');
  await expect(page.locator('#palette')).toBeHidden();
  await expect(page.locator('#hudPartsBtn')).toBeFocused();
  // Selecting a part opens the Inspector flyout; clearing the selection closes it.
  await page.evaluate(() => { const a = (window as unknown as W).app; a.editor.select({ part: a.proj.parts.find((p: any) => p.type === 'led').id }); });
  await expect(page.locator('#side')).toBeVisible();
  await expect(page.locator('#insp')).toContainText('LED');
  await page.evaluate(() => (window as unknown as W).app.editor.select(null));
  await expect(page.locator('#side')).toBeHidden();
  // The legacy collapse state is not written, so the other interfaces keep their own layout.
  expect(await page.evaluate(() => document.body.className)).not.toMatch(/c-palette|c-side|c-dock/);
  // Fit: the legacy fit control stays on screen in the schematic too, and the schematic keeps its own Fit all.
  await page.locator('#hudViewSwitch [data-hview="sch"]').click();
  await expect(page.locator('#bFit')).toBeVisible();
  await expect(page.locator('#schFitAll')).toBeAttached();
  expect(errors).toEqual([]);
});

test('the instrument dock is a drawer: closed by default, opens per tab, resizes, and holds eight instruments', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'blink');
  expect((await w(page)).dock).toBe('closed');
  const share = await page.evaluate(() => {
    const s = document.getElementById('stageWrap')!.getBoundingClientRect(), d = document.getElementById('dock')!.getBoundingClientRect();
    return { canvas: (s.width * (s.height - d.height)) / (innerWidth * innerHeight), dock: d.height };
  });
  expect(share.dock).toBeLessThanOrEqual(44);
  expect(share.canvas).toBeGreaterThanOrEqual(0.75);
  // The remote-control example has virtual devices, so it shows all eight instruments.
  await open(page, 'remote');
  await page.evaluate(() => (window as unknown as W).HudWorkbench.setDock('closed'));
  const tabs = await page.locator('#tabs > button:visible').evaluateAll((els) => els.map((e) => (e.textContent || '').trim()).filter(Boolean));
  expect(tabs.slice(0, 8)).toEqual(['Code', 'Serial', 'Scope', 'Logic', 'Network', 'Devices', 'Parts list', 'Build log']);

  await page.locator('#tabs [data-tab="serial"]').click();
  expect((await w(page)).dock).toBe('open');
  await expect(page.locator('#serialIn')).toBeVisible();
  await expect(page.locator('#hudDockToggle')).toHaveAttribute('aria-expanded', 'true');
  await page.locator('#tabs [data-tab="serial"]').click();      // the showing tab again closes the drawer
  expect((await w(page)).dock).toBe('closed');
  await expect(page.locator('#serialIn')).toBeHidden();

  await page.locator('#hudTabLogic').click();
  expect((await w(page)).logic).toBe(true);
  await expect(page.locator('#laCv')).toBeVisible();
  await expect(page.locator('#scopeCv')).toBeVisible();
  await expect(page.locator('#laSel select').first()).toHaveAttribute('aria-label', 'Logic D0 GPIO');
  await shot(page, 'p2-dock-logic-1440x900');
  await page.locator('#tabs [data-tab="dev"]').click();
  await expect(page.locator('#irCanvas')).toBeVisible();
  await expect(page.locator('#bTvPower')).toBeVisible();
  await page.locator('#tabs [data-tab="net"]').click();
  await expect(page.locator('#netFilter')).toBeVisible();

  const h0 = await page.locator('#dock').evaluate((e) => e.getBoundingClientRect().height);
  await page.locator('#dockResizer').focus();
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp');
  const h1 = await page.locator('#dock').evaluate((e) => e.getBoundingClientRect().height);
  expect(h1).toBeGreaterThan(h0 + 40);
  const grip = (await page.locator('#dockResizer').boundingBox())!;
  await page.mouse.move(grip.x + 300, grip.y + 3); await page.mouse.down(); await page.mouse.move(grip.x + 300, grip.y + 120, { steps: 4 }); await page.mouse.up();
  expect(await page.locator('#dock').evaluate((e) => e.getBoundingClientRect().height)).toBeLessThan(h1 - 60);
  await page.locator('#hudDockToggle').click();
  expect((await w(page)).dock).toBe('closed');
  expect(errors).toEqual([]);
});

test('the drawer peeks on serial output and on solver warnings, and never over an open drawer', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'blink');
  expect((await w(page)).dock).toBe('closed');
  await page.evaluate(() => (window as unknown as W).LabAdapter.serial('hello from the sketch\n'));
  expect((await w(page)).dock).toBe('peek');
  await expect(page.locator('#tabs [data-tab="serial"]')).toHaveClass(/on/);
  const peek = await page.locator('#dock').evaluate((e) => e.getBoundingClientRect().height);
  expect(peek).toBeGreaterThan(120); expect(peek).toBeLessThan(220);
  // Closing it is respected: more serial in the same run does not reopen it.
  await page.locator('#hudDockToggle').click();
  await page.evaluate(() => (window as unknown as W).LabAdapter.serial('more\n'));
  expect((await w(page)).dock).toBe('closed');
  // The same holds when it is closed by clicking its showing tab a second time.
  await page.locator('#tabs [data-tab="serial"]').click();
  expect((await w(page)).dock).toBe('open');
  await page.locator('#tabs [data-tab="serial"]').click();
  expect((await w(page)).dock).toBe('closed');
  await page.evaluate(() => (window as unknown as W).LabAdapter.serial('again\n'));
  expect((await w(page)).dock).toBe('closed');

  // A real solver warning: an LED straight across a 5 V supply with no resistor.
  const led = await page.evaluate(() => {
    const x = window as unknown as W, ed = x.app.editor, P = x.Parts;
    const v = ed.addPart('vcc5', 300, 620), l = ed.addPart('led', 420, 620);
    const at = (p: any, n: string) => { const q = P.pinWorld(p, P.T[p.type].pins(p).find((k: any) => k.name === n)); return { x: q.x, y: q.y }; };
    x.app.proj.wires.push({ id: 'tw1', a: at(v, '+'), b: at(l, 'A'), pts: [], color: 'red' }, { id: 'tw2', a: at(l, 'C'), b: at(v, 'GND'), pts: [], color: 'black' });
    ed.render(); ed.hooks.changed(true); ed.select(null);
    return l.id as string;
  });
  await expect.poll(async () => (await w(page)).dock, { timeout: 10_000 }).toBe('peek');
  await expect(page.locator('#hudTabWarn')).toHaveText(/^Warnings \([1-9]\)$/);
  await expect(page.locator('#tabs [data-tab="warn"]')).toHaveClass(/on/);
  await expect(page.locator('#hudWarnList')).toContainText(led);
  expect(await page.locator('#warnList').innerText()).toContain(led);      // the same warning the Inspector lists
  await shot(page, 'p2-dock-peek-warning-1440x900');
  // With the drawer open on another tab, a changed warning list updates the count and takes nothing away.
  await page.locator('#tabs [data-tab="code"]').click();
  expect((await w(page)).dock).toBe('open');
  // Remove the faulty LED and its supply. (Only removing a wire would leave the LED marked as burned.)
  await page.evaluate(() => { const x = window as unknown as W; x.app.proj.wires = x.app.proj.wires.filter((q: any) => q.id !== 'tw1' && q.id !== 'tw2'); x.app.proj.parts = x.app.proj.parts.filter((q: any) => q.type !== 'vcc5' && !(q.type === 'led' && q.y >= 600)); x.app.sim.topoDirty = true; x.app.editor.render(); x.app.editor.hooks.changed(true); });
  await expect(page.locator('#hudTabWarn')).toBeHidden({ timeout: 10_000 });
  expect((await w(page)).dock).toBe('open');
  await expect(page.locator('#tabs [data-tab="code"]')).toHaveClass(/on/);
  expect(errors).toEqual([]);
});

test('a real run: the drawer peeks on real serial, markers follow the telemetry currents, and the flow switch stops them', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'potjs');
  await to3d(page);
  expect((await b3(page)).pulses).toBe(0);                 // nothing moves before a run
  await page.locator('#hudRun').click();
  await expect(page.locator('#hudBadge')).toHaveText(/Running/);
  await expect.poll(async () => (await b3(page)).pulses, { timeout: 15_000 }).toBeGreaterThan(0);
  const live = await page.evaluate(() => {
    const x = window as unknown as W, t = x.LabStateBridge.telemetry;
    const mA = Array.from(t.wireCurrentsMa.slice(0, t.wireCount) as Float32Array);
    return { wires: t.wireCount, carrying: mA.filter((v) => Math.abs(v) >= 0.02).length, power: x.HudBench3D.state().bench.powerWires, solver: Object.values(x.app.sim._wireFlow).filter((f: any) => Math.abs(f.i) * 1000 >= 0.02).length };
  });
  expect(live.carrying).toBeGreaterThan(0);
  expect(live.carrying).toBe(live.solver);                 // the buffer holds what the solver computed
  expect(live.power).toBeGreaterThan(0);                   // at least one wire is on a supply net
  await page.waitForTimeout(400);
  await shot(page, 'p2-3d-current-flow-1440x900');
  // The legacy flow switch governs the 3D markers too.
  await page.locator('#cbFlow').uncheck();
  await expect.poll(async () => (await b3(page)).pulses).toBe(0);
  await page.locator('#cbFlow').check();
  await expect.poll(async () => (await b3(page)).pulses).toBeGreaterThan(0);
  await page.locator('#hudRun').click();
  await expect(page.locator('#hudBadge')).toHaveText('Idle');
  await expect.poll(async () => (await b3(page)).pulses).toBe(0);
  expect(await errorLog(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('3D interaction uses the editor\'s own hooks: click selects, a pot turns by dragging', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'potjs');
  await to3d(page);
  await page.locator('[data-bview="top"]').click();
  await page.waitForTimeout(900);
  const ids = await page.evaluate(() => { const p = (window as unknown as W).app.proj.parts; return { pot: p.find((q: any) => q.type === 'potentiometer').id, led: p.find((q: any) => q.type === 'led').id }; });
  const led = (await page.evaluate((id) => (window as unknown as W).HudBench3D.screenOfPart(id), ids.led))!;
  await page.mouse.click(led.x, led.y);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).app.editor.sel?.part)).toBe(ids.led);
  await expect(page.locator('#side')).toBeVisible();        // the Inspector follows the 3D selection

  const pos0 = await page.evaluate((id) => (window as unknown as W).app.proj.parts.find((q: any) => q.id === id).props.pos, ids.pot);
  const pot = (await page.evaluate((id) => (window as unknown as W).HudBench3D.screenOfPart(id), ids.pot))!;
  await page.mouse.move(pot.x, pot.y); await page.mouse.down(); await page.mouse.move(pot.x + 45, pot.y, { steps: 5 }); await page.mouse.up();
  const pos1 = await page.evaluate((id) => (window as unknown as W).app.proj.parts.find((q: any) => q.id === id).props.pos, ids.pot);
  expect(pos1).toBeGreaterThan(pos0 + 0.2);
  expect(pos1).toBeLessThanOrEqual(1);
  // Keyboard orbit on the canvas does not leak to the app's own shortcuts.
  await page.locator('#hudBenchCanvas').focus();
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('+'); await page.keyboard.press('Home');
  expect(await page.evaluate(() => (window as unknown as W).app.proj.parts.length)).toBeGreaterThan(2);
  expect(errors).toEqual([]);
});

test('probes attach in 3D: CH1 to CH4 on a wire, D0 to D7 only where there is an ESP32 GPIO', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'blink');
  await to3d(page);
  await page.locator('[data-bview="top"]').click();
  await page.waitForTimeout(900);
  const info = await page.evaluate(() => {
    const x = window as unknown as W, P = x.Parts, sim = x.app.sim;
    const esp = x.app.proj.parts.find((q: any) => q.type === 'esp32');
    const d2 = sim.pinNet.get(esp.id + ':D2'), gnd = sim.pinNet.get(esp.id + ':GND.1');
    const signal = x.app.proj.wires.find((q: any) => sim.netAt(q.a.x, q.a.y) === d2), ground = x.app.proj.wires.find((q: any) => sim.netAt(q.a.x, q.a.y) === gnd);
    return { signal: signal && String(signal.id), ground: ground && String(ground.id), gpio: P.espGpio('D2') };
  });
  expect(info.signal).toBeTruthy();
  await page.locator('#hudBenchProbe').click();
  await expect(page.locator('#hudBenchProbe')).toHaveAttribute('aria-pressed', 'true');
  const at = (await page.evaluate((id) => (window as unknown as W).HudBench3D.screenOf({ kind: 'wire', wire: id }), info.signal))!;
  await page.mouse.click(at.x, at.y);
  await expect(page.locator('#hudProbeMenu')).toBeVisible();
  await expect(page.locator('#hudProbeTitle')).toHaveText('Probe wire ' + info.signal);
  await expect(page.locator('#hudProbeMenu [data-ch]')).toHaveCount(4);
  await expect(page.locator('#hudProbeMenu [data-lane]')).toHaveCount(8);
  await expect(page.locator('#hudProbeMenu')).toContainText('GPIO' + info.gpio);
  await expect(page.locator('#hudProbeMenu [data-ch="1"]')).toBeFocused();
  await shot(page, 'p2-3d-probe-menu-1440x900');
  await page.locator('#hudProbeMenu [data-ch="2"]').click();
  const ch = await page.evaluate(() => { const c = (window as unknown as W).Instruments.ch[1]; return { on: c.on, kind: c.probe?.kind, wire: String(c.probe?.wire) }; });
  expect(ch).toEqual({ on: true, kind: 'wire', wire: info.signal });
  expect((await page.evaluate(() => (window as unknown as W).LabStateBridge.last('probe'))).payload).toEqual({ channel: 'CH2', target: 'wire ' + info.signal });
  await expect.poll(async () => (await b3(page)).badges).toBeGreaterThanOrEqual(1);
  await expect(page.locator('.hud-probe-badge', { hasText: 'CH2' })).toBeVisible();
  expect((await w(page)).dock).toBe('open');               // the scope came up for the new channel

  // The scope drawer is now over the lower part of the view; close it and aim again.
  await page.evaluate(() => (window as unknown as W).HudWorkbench.setDock('closed'));
  await page.locator('#hudBenchProbe').click();
  const at2 = (await page.evaluate((id) => (window as unknown as W).HudBench3D.screenOf({ kind: 'wire', wire: id }), info.signal))!;
  await page.mouse.click(at2.x, at2.y);
  await page.locator('#hudProbeMenu [data-lane="3"]').click();
  expect(await page.evaluate(() => { const I = (window as unknown as W).Instruments; return { gpio: I.lanes[3].gpio, la: I.la }; })).toEqual({ gpio: info.gpio, la: true });
  expect((await page.evaluate(() => (window as unknown as W).LabStateBridge.last('probe'))).payload.channel).toBe('D3');

  // A ground wire is not on a GPIO, so only the scope is offered. Escape closes the menu and disarms.
  if (info.ground) {
    await page.evaluate(() => (window as unknown as W).HudWorkbench.setDock('closed'));
    await page.locator('#hudBenchProbe').click();
    const g = (await page.evaluate((id) => (window as unknown as W).HudBench3D.screenOf({ kind: 'wire', wire: id }), info.ground))!;
    await page.mouse.click(g.x, g.y);
    await expect(page.locator('#hudProbeMenu')).toBeVisible();
    await expect(page.locator('#hudProbeMenu [data-lane]')).toHaveCount(0);
    await expect(page.locator('#hudProbeMenu')).toContainText('not on one');
    await page.keyboard.press('Escape');
    await expect(page.locator('#hudProbeMenu')).toBeHidden();
  }
  expect(errors).toEqual([]);
});

test('environment stimulus: sliders, switch, and buttons change what the emulator reads, from the keyboard too', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'blink');
  const ids = await page.evaluate(() => {
    const ed = (window as unknown as W).app.editor, out: Record<string, string> = {};
    let x = 260;
    for (const t of ['hcsr04', 'pir', 'mpu6050', 'ldr', 'soil', 'dht22', 'sound', 'tilt', 'reed']) { out[t] = ed.addPart(t, x, 330).id; x += 90; }
    ed.select(null);
    return out;
  });
  const prop = (id: string, key: string) => page.evaluate(([i, k]) => (window as unknown as W).app.proj.parts.find((q: any) => q.id === i).props[k], [id, key]);
  const select = (id: string) => page.evaluate((i) => (window as unknown as W).app.editor.select({ part: i }), id);
  await expect(page.locator('#hudStim')).toBeHidden();

  await select(ids.hcsr04);
  await expect(page.locator('#hudStim')).toBeVisible();
  await expect(page.locator('#hudStimTitle')).toContainText(ids.hcsr04);
  const cm = page.locator('#hudStim_cm');
  await expect(cm).toHaveAttribute('aria-valuetext', '50 cm');
  await cm.focus();
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowRight');
  const cm1 = await prop(ids.hcsr04, 'cm');
  expect(cm1).toBeGreaterThan(50);
  await expect(cm).toHaveAttribute('aria-valuetext', cm1 + ' cm');
  expect((await page.evaluate(() => (window as unknown as W).LabStateBridge.last('stimulus'))).payload).toEqual({ partId: ids.hcsr04, key: 'cm', value: cm1 });
  await page.keyboard.press('End');
  expect(await prop(ids.hcsr04, 'cm')).toBe(400);
  await page.keyboard.press('Home');
  expect(await prop(ids.hcsr04, 'cm')).toBe(2);
  // The Inspector's own slider is the same value: change it there and the panel follows.
  await page.evaluate((id) => (window as unknown as W).LabStateBridge.command('setProp', { partId: id, key: 'cm', value: 123 }), ids.hcsr04);
  await page.locator('#hudStimTitle').click();
  await expect(cm).toHaveAttribute('aria-valuetext', '123 cm');
  await shot(page, 'p2-stimulus-hcsr04-1440x900');

  await select(ids.pir);
  await expect(page.locator('#hudStimToggle')).not.toBeChecked();
  await page.locator('#hudStimToggle').focus();
  await page.keyboard.press('Space');
  expect(await prop(ids.pir, 'motion')).toBe(true);
  await page.keyboard.press('Space');
  expect(await prop(ids.pir, 'motion')).toBe(false);
  // No run is live, so the Trigger motion button is refused, as a press on the part is in 2D.
  await page.locator('#hudStimPulse').focus();
  await page.keyboard.press('Enter');
  expect(await page.evaluate((id) => { const x = window as unknown as W; return !!x.app.sim.partState(x.app.proj.parts.find((q: any) => q.id === id)).pressed; }, ids.pir)).toBe(false);
  await expect(page.locator('#hudStim')).toContainText('The button acts while a run is live');

  await select(ids.mpu6050);
  await page.locator('#hudStimPitch').focus();
  for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowRight');
  const g = { ax: await prop(ids.mpu6050, 'ax'), ay: await prop(ids.mpu6050, 'ay'), az: await prop(ids.mpu6050, 'az') };
  expect(g.ax).toBeCloseTo(-0.5, 1);                        // 30 degrees of pitch
  expect(Math.hypot(g.ax, g.ay, g.az)).toBeCloseTo(1, 1);   // gravity is still 1 g
  await page.locator('#hudStimShake').click();
  await expect.poll(() => prop(ids.mpu6050, 'gx')).not.toBe(0);
  await expect.poll(() => prop(ids.mpu6050, 'gx'), { timeout: 4000 }).toBe(0);   // and it settles back
  await page.locator('#hudStimLevel').click();
  expect([await prop(ids.mpu6050, 'ax'), await prop(ids.mpu6050, 'az')]).toEqual([0, 1]);
  // Selecting something else in the middle of a shake must not leave the sensor stuck on a jolt.
  await page.locator('#hudStimShake').click();
  await expect.poll(() => prop(ids.mpu6050, 'gx')).not.toBe(0);
  await select(ids.soil);
  expect([await prop(ids.mpu6050, 'gx'), await prop(ids.mpu6050, 'gy'), await prop(ids.mpu6050, 'gz'), await prop(ids.mpu6050, 'ax')]).toEqual([0, 0, 0, 0]);

  await select(ids.reed);
  await page.locator('#hudStimToggle').check();
  expect(await prop(ids.reed, 'magnet')).toBe(true);
  await select(ids.tilt);
  await page.locator('#hudStim_tilt').focus();
  await page.keyboard.press('End');
  expect(await prop(ids.tilt, 'tilt')).toBe(180);

  // A part that is not a sensor has no environment panel. Closing the panel keeps it closed for that part.
  await page.evaluate(() => { const a = (window as unknown as W).app; a.editor.select({ part: a.proj.parts.find((p: any) => p.type === 'led').id }); });
  await expect(page.locator('#hudStim')).toBeHidden();
  await select(ids.soil);
  await page.locator('#hudStimClose').click();
  await expect(page.locator('#hudStim')).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as W).LabStateBridge.stats())).toMatchObject({ errors: 0 });
  expect(errors).toEqual([]);
});

test('sensors in 3D: each has a model, and dragging its surroundings changes the same value', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'blink');
  const ids = await page.evaluate(() => {
    const ed = (window as unknown as W).app.editor, out: Record<string, string> = {};
    let x = 260;
    for (const t of ['hcsr04', 'pir', 'ldr', 'soil', 'dht22', 'mpu6050', 'sound', 'mq2']) { out[t] = ed.addPart(t, x, 330).id; x += 110; }
    ed.select(null);
    return out;
  });
  await to3d(page);
  const s = await b3(page);
  expect(s.bench.blocks).toBe(0);                           // none of them is a plain block
  expect(s.bench.modelled).toBe(s.bench.parts - 1);         // everything but the breadboard
  await expect(page.locator('#hudBenchNote')).toBeHidden();
  await shot(page, 'p2-3d-sensors-1440x900');
  await page.locator('[data-bview="top"]').click();
  await page.waitForTimeout(900);
  // Drag the MPU6050 board: pitch and roll change and gravity stays one g.
  const mpu = (await page.evaluate((id) => (window as unknown as W).HudBench3D.screenOfPart(id), ids.mpu6050))!;
  await page.mouse.move(mpu.x, mpu.y); await page.mouse.down(); await page.mouse.move(mpu.x + 60, mpu.y + 10, { steps: 6 }); await page.mouse.up();
  const g = await page.evaluate((id) => { const p = (window as unknown as W).app.proj.parts.find((q: any) => q.id === id).props; return [p.ax, p.ay, p.az]; }, ids.mpu6050);
  expect(Math.abs(g[0])).toBeGreaterThan(0.2);
  expect(Math.hypot(g[0], g[1], g[2])).toBeCloseTo(1, 1);
  await expect(page.locator('#hudStim')).toBeVisible();     // the panel opened for the part being dragged
  await expect(page.locator('#hudStimTitle')).toContainText(ids.mpu6050);
  expect((await page.evaluate(() => (window as unknown as W).LabStateBridge.last('stimulus'))).payload.partId).toBe(ids.mpu6050);
  expect(await errorLog(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('a part with no detailed model is drawn as a labelled block and the view says so', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'blink');
  await page.evaluate(() => { const ed = (window as unknown as W).app.editor; ed.addPart('ne555', 300, 330); ed.select(null); });
  await to3d(page);
  expect((await b3(page)).bench.blocks).toBe(1);
  await expect(page.locator('#hudBenchNote')).toContainText('1 part is shown as a plain labelled block');
  expect(errors).toEqual([]);
});

test('guided missions run from a floating stepper with every action, and the bridge reports the step', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'blink');
  await expect(page.locator('#bMissions')).toBeVisible();
  await page.locator('#bMissions').click();
  await expect(page.locator('#missionsPanel')).toBeVisible();
  for (const name of ['Blink an external LED', 'Button', 'Pot dimmer', 'Serial hello', 'Buzzer beep']) await expect(page.locator('#missionsList')).toContainText(name);
  const id = await page.evaluate(() => (window as unknown as W).Missions.list().find((m: any) => /Blink/.test(m.title)).id);
  await page.evaluate((m) => (window as unknown as W).Missions.open(m), id);
  await expect(page.locator('#missionsBody')).toBeVisible();
  for (const b of ['missionWire', 'missionRun', 'missionCode', 'missionBack', 'missionRestart']) await expect(page.locator('#' + b), b).toBeVisible();
  await expect(page.locator('#missionsPanel')).toContainText('What the code does');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).LabStateBridge.last('mission')?.payload?.id)).toBe(id);
  const step0 = (await page.evaluate(() => (window as unknown as W).LabStateBridge.last('mission'))).payload.step;
  await page.locator('#missionWire').click();
  await expect.poll(async () => (await page.evaluate(() => (window as unknown as W).LabStateBridge.last('mission'))).payload.step, { timeout: 8000 }).not.toBe(step0);
  // The stepper floats over the canvas and does not cover the HUD bar or the drawer strip.
  const box = await page.evaluate(() => { const r = document.getElementById('missionsPanel')!.getBoundingClientRect(), bar = document.getElementById('hudBar')!.getBoundingClientRect(), dock = document.getElementById('dock')!.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, bar: bar.bottom, dock: dock.top }; });
  expect(box.top).toBeGreaterThanOrEqual(box.bar);
  expect(box.bottom).toBeLessThanOrEqual(box.dock + 1);
  await shot(page, 'p2-mission-stepper-1440x900');
  await page.locator('#missionRestart').click();
  await page.locator('#missionBack').click();
  await expect(page.locator('#missionsList')).toBeVisible();
  expect(errors).toEqual([]);
});

test('during a run, Trigger motion presses the sensor, and changing the selection releases it', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'potjs');
  const ids = await page.evaluate(() => { const ed = (window as unknown as W).app.editor; const a = ed.addPart('pir', 300, 620).id, b = ed.addPart('sound', 420, 620).id; ed.select(null); return { pir: a, sound: b }; });
  const pressed = (id: string) => page.evaluate((i) => { const x = window as unknown as W; return !!x.app.sim.partState(x.app.proj.parts.find((q: any) => q.id === i)).pressed; }, id);
  await page.locator('#hudRun').click();
  await expect(page.locator('#hudBadge')).toHaveText(/Running/);
  await page.evaluate((i) => (window as unknown as W).app.editor.select({ part: i }), ids.pir);
  await page.locator('#hudStimPulse').focus();
  await page.keyboard.press('Enter');                       // from the keyboard: one timed pulse
  expect(await pressed(ids.pir)).toBe(true);
  await expect.poll(() => pressed(ids.pir)).toBe(false);
  // With the pointer: held while down, and let go if the selection moves to another part first.
  const btn = (await page.locator('#hudStimPulse').boundingBox())!;
  await page.mouse.move(btn.x + 10, btn.y + 10); await page.mouse.down();
  expect(await pressed(ids.pir)).toBe(true);
  await page.evaluate((i) => (window as unknown as W).app.editor.select({ part: i }), ids.sound);
  expect(await pressed(ids.pir)).toBe(false);
  expect(await pressed(ids.sound)).toBe(false);
  await page.mouse.up();
  await page.locator('#hudRun').click();
  expect(errors).toEqual([]);
});

test('a part flipped in 2D is still drawn solid in 3D', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'blink');
  await page.evaluate(() => { const a = (window as unknown as W).app; const ed = a.editor; const r = a.proj.parts.find((p: any) => p.type === 'resistor'); ed.select({ part: r.id }); ed.flipSel('x'); const s = ed.addPart('hcsr04', 300, 620); ed.select({ part: s.id }); ed.flipSel('x'); ed.select(null); });
  await to3d(page);
  const st = await b3(page);
  const flipped = await page.evaluate(() => (window as unknown as W).app.proj.parts.filter((p: any) => p.flipX || p.flipY).length);
  expect(flipped).toBeGreaterThan(0);
  expect(st.bench.mirrored).toBe(flipped);                  // each one took the un-mirroring path
  await shot(page, 'p2-3d-flipped-parts-1440x900');
  expect(await errorLog(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('without WebGL2 the 3D view says so and returns to 2D; the other three views still work', async ({ page }) => {
  const errors = await install(page);
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind: string, ...rest: unknown[]) {
      if (kind === 'webgl2') return null;
      return (real as any).call(this, kind, ...rest);
    } as any;
  });
  await open(page, 'blink');
  await page.locator('#hudViewSwitch [data-hview="3d"]').click();
  await expect.poll(async () => (await w(page)).view, { timeout: 15_000 }).toBe('2d');
  expect((await b3(page)).fallback).toBe('webgl2-unavailable');
  await expect(page.locator('#stage')).toBeVisible();
  await page.locator('#hudViewSwitch [data-hview="sch"]').click();
  await expect(page.locator('body')).toHaveClass(/viewsch/);
  expect(errors).toEqual([]);
});

test('rebuilding the 3D scene many times does not grow GPU resources, and frame rate is measured', async ({ page }, info) => {
  const errors = await install(page);
  await open(page, 'potjs');
  await to3d(page);
  const read = async () => { await page.waitForTimeout(450); const s = (await b3(page)).stats; return { g: s.geometries, t: s.textures }; };
  const nudge = async (dx: number) => { await page.evaluate((d) => { const a = (window as unknown as W).app; const p = a.proj.parts.find((q: any) => q.type === 'led'); p.x += d; a.sim.topoDirty = true; a.sim.dirty = true; }, dx); };
  await nudge(10); await nudge(-10);
  const first = await read();
  for (let i = 0; i < 6; i++) { await nudge(10); await page.waitForTimeout(320); await nudge(-10); await page.waitForTimeout(320); }
  expect(await read()).toEqual(first);
  const a = (await b3(page)).stats, t0 = Date.now();
  await page.waitForTimeout(3000);
  const b = (await b3(page)).stats;
  const fps = (b.frames - a.frames) / ((Date.now() - t0) / 1000);
  const report = { view: 'workbench 3D, potjs example', renderer: (await b3(page)).softGL ? 'software GL (headless)' : 'GPU', fps: Math.round(fps * 10) / 10, frameMs: Math.round(b.ms * 10) / 10, drawCalls: b.calls, triangles: b.triangles };
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.writeFileSync(path.join(SHOTS, 'performance-workbench.json'), JSON.stringify(report, null, 2));
  await info.attach('performance', { body: JSON.stringify(report), contentType: 'application/json' });
  console.log('HUD workbench performance: ' + JSON.stringify(report));
  expect(fps).toBeGreaterThan(process.env.CI ? 5 : 20);
  expect(b.calls).toBeLessThan(60);
  expect(errors).toEqual([]);
});

for (const vp of [{ name: 'desktop', w: 1440, h: 900 }, { name: 'laptop', w: 1280, h: 720 }, { name: 'tablet', w: 1024, h: 768 }]) {
  test(`${vp.name} ${vp.w}x${vp.h}: workbench panels do not overlap and stay on screen`, async ({ page }) => {
    const errors = await install(page);
    await open(page, 'blink', { width: vp.w, height: vp.h });
    const id = await page.evaluate(() => { const ed = (window as unknown as W).app.editor; const p = ed.addPart('hcsr04', 300, 330); ed.select({ part: p.id }); return p.id; });
    await expect(page.locator('#hudStim')).toBeVisible();
    await to3d(page);
    await page.locator('#hudPartsBtn').click();
    // With the drawer open: the flyouts and the environment panel must move up out of its way.
    await page.locator('#tabs [data-tab="serial"]').click();
    await page.waitForTimeout(400);
    const layout = await page.evaluate(() => {
      const vis = (el: Element | null) => { if (!el) return false; const s = getComputedStyle(el), r = el.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
      const rect = (sel: string) => { const el = document.querySelector(sel); if (!vis(el)) return null; const r = el!.getBoundingClientRect(); return { id: sel, l: r.left, t: r.top, r: r.right, b: r.bottom }; };
      const boxes = ['#hudBar', '.canvas-tools', '.hud-bench-tools', '#palette', '#side', '#hudStim', '#dock'].map(rect).filter(Boolean) as { id: string; l: number; t: number; r: number; b: number }[];
      const hit = (a: any, b: any) => a.l < b.r - 1 && a.r > b.l + 1 && a.t < b.b - 1 && a.b > b.t + 1;
      const overlaps: string[] = [];
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (hit(boxes[i], boxes[j])) overlaps.push(boxes[i].id + ' x ' + boxes[j].id);
      const off = boxes.filter((b) => b.l < -1 || b.r > innerWidth + 1 || b.b > innerHeight + 1).map((b) => b.id);
      return { seen: boxes.map((b) => b.id), overlaps, off, scrollX: document.documentElement.scrollWidth > innerWidth + 1 };
    });
    await shot(page, `p2-responsive-${vp.name}-${vp.w}x${vp.h}`);
    expect(layout.seen).toEqual(expect.arrayContaining(['#hudBar', '.canvas-tools', '.hud-bench-tools', '#palette', '#side', '#hudStim', '#dock']));
    expect(layout.overlaps).toEqual([]);
    expect(layout.off).toEqual([]);
    expect(layout.scrollX).toBe(false);
    expect(id).toBeTruthy();
    expect(errors).toEqual([]);
  });
}

test('a phone keeps the legacy phone layout: legacy tab order, no HUD 3D view, no environment panel', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?ex=blink&resume=0');
  await expect.poll(() => page.evaluate(() => !!(window as unknown as W).app?.cmd)).toBe(true);
  const classicTabs = await page.locator('#tabs [data-tab]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tab')));
  await page.goto('/?ui=6&ex=blink&resume=0');
  await expect.poll(() => page.evaluate(() => !!(window as unknown as W).app?.cmd && !!(window as unknown as W).HudWorkbench)).toBe(true);
  expect(await page.evaluate(() => document.body.classList.contains('m'))).toBe(true);
  expect(await page.locator('#tabs [data-tab]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tab')))).toEqual(classicTabs);
  expect(await page.locator('#tabs #hudTabLogic, #tabs #hudTabWarn').count()).toBe(0);
  await expect(page.locator('#hudDockToggle')).toBeHidden();
  await expect(page.locator('#hudViewSwitch')).toBeHidden();
  await expect(page.locator('#benchPhone')).toBeVisible();
  // A sensor selected on a phone uses the legacy Inspector, not the HUD panel.
  await page.evaluate(() => { const ed = (window as unknown as W).app.editor; const p = ed.addPart('ldr', 300, 330); ed.select({ part: p.id }); });
  await expect(page.locator('#hudStim')).toBeHidden();
  // "3D view" from the command list is the legacy command there, never the HUD's 3D view.
  await page.evaluate(() => { (window as unknown as W).HudWorkbench.setView('3d'); (window as unknown as W).app.cmd.view3d(); });
  await page.waitForTimeout(400);
  expect((await w(page)).view).toBe('2d');
  expect((await b3(page)).visible).toBe(false);
  await expect(page.locator('#hudBench')).toBeHidden();
  // Widening the window brings the drawer's order back; narrowing restores the legacy order.
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(() => page.evaluate(() => document.body.classList.contains('m'))).toBe(false);
  await expect.poll(() => page.locator('#tabs #hudTabLogic').count()).toBe(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.locator('#tabs #hudTabLogic').count()).toBe(0);
  expect(await page.locator('#tabs [data-tab]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tab')))).toEqual(classicTabs);
  expect(errors).toEqual([]);
});

for (const state of ['2d', '3d']) {
  for (const theme of ['dark', 'light']) {
    test(`axe: no critical or serious violations in the workbench, ${state} view, ${theme}`, async ({ page }) => {
      await install(page);
      await page.addInitScript((t) => { try { localStorage.setItem('esp32lab.theme', t); } catch (e) { /* private mode */ } }, theme);
      await open(page, 'blink');
      await page.evaluate(() => { const ed = (window as unknown as W).app.editor; const p = ed.addPart('pir', 300, 330); ed.select({ part: p.id }); });
      await expect(page.locator('#hudStim')).toBeVisible();
      await page.locator('#tabs [data-tab="serial"]').click();
      await page.locator('#hudPartsBtn').click();
      if (state === '3d') { await to3d(page); await page.locator('#hudBenchProbe').click(); }
      const results = await new AxeBuilder({ page }).analyze();
      const bad = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
        .map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 4).map((n) => n.target.join(' ')) }));
      expect(bad).toEqual([]);
    });
  }
}
