// Glass HUD Phase 5: hardening. The Pico's on-board LED from live telemetry, the mission start race,
// project-file import limits, the top bar between phone and laptop widths, context loss in every 3D view,
// resource release across a full tour of the HUD, and a sustained frame-rate and memory measurement.
// Static files only. /api and the run socket are mocked.
import fs from 'fs';
import path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

const SHOTS = path.resolve(__dirname, '../../../hud-evidence');
type W = {
  app: any; Parts: any; Projects: any; Boards: any;
  LabStateBridge: { telemetry: { boardLeds: Float32Array; boardLedIndexMap: Map<string, number>; boardLedCount: number } };
  LabDiag: { dump: () => { level: string; msg: string }[] };
  HudExplorer: { state: () => any; sample: () => { filled: number; total: number } };
  HudBench3D: { state: () => any };
  HudAssemble: { state: () => any; sample: () => { filled: number; total: number } };
  HudCompare: { act: (a: string, b: string) => boolean; state: () => any };
  HudShell: { board: () => string; router: { go: (m: string) => void } };
};
const w = (page: Page) => page;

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
async function appReady(page: Page) {
  await expect.poll(() => page.evaluate(() => !!(window as unknown as W).app?.cmd && !!(window as unknown as W).HudShell)).toBe(true);
}
async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png') });
}
const errorLog = (page: Page) => page.evaluate(() => (window as unknown as W).LabDiag.dump().filter((d) => d.level === 'error'));
const toast = (page: Page) => page.locator('#toast, .toast').first();

test('the Pico on-board LED (GP25) in 3D follows the running sketch through telemetry', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=6&pico=1&ex=pico-blink&resume=0#boards');
  await appReady(page);
  await page.locator('#hudBoard').selectOption('pico');
  await expect.poll(() => page.evaluate(() => { const s = (window as unknown as W).HudExplorer.state(); return s.ready && s.board; }), { timeout: 30_000 }).toBe('pico');
  // Stopped: the LED is dark, and the card no longer says there is no live value.
  expect((await page.evaluate(() => (window as unknown as W).HudExplorer.state())).leds.led).toBe(0);
  await page.locator('.hud-callout', { hasText: 'On-board LED' }).click();
  await expect(page.locator('#hudCard')).toContainText('follows what the sketch writes to GP25');
  await expect(page.locator('#hudCard')).not.toContainText('no live value');

  await page.locator('#hudRun').click();
  await expect(page.locator('#hudBadge')).toContainText('Running', { timeout: 20_000 });
  const read = () => page.evaluate(() => {
    const t = (window as unknown as W).LabStateBridge.telemetry, a = (window as unknown as W).app;
    const part = a.proj.parts.find((p: any) => p.type === 'pico');
    const slot = t.boardLedIndexMap.get(part.id);
    return { slot, count: t.boardLedCount, tel: slot === undefined ? -1 : t.boardLeds[slot], model: a.sim.partState(part).ledBright || 0, drawn: (window as unknown as W).HudExplorer.state().leds.led };
  });
  expect((await read()).slot).toBe(0);
  // Blink: both levels are seen, and what is drawn is always what the part's own model says.
  const seen = new Set<number>();
  for (let i = 0; i < 60 && seen.size < 2; i++) {
    const r = await read();
    expect(r.tel === 0 || r.tel === 1).toBe(true);
    seen.add(r.tel);
    await page.waitForTimeout(120);
  }
  expect([...seen].sort()).toEqual([0, 1]);
  await expect.poll(async () => { const r = await read(); return r.drawn === r.tel && r.tel === (r.model > 0 ? 1 : 0); }).toBe(true);
  await expect.poll(async () => (await read()).drawn).toBe(1);
  await shot(page, 'p5-pico-led-live-1440x900');
  // Stop while the LED is on: it goes dark, in the model and in 3D.
  await expect.poll(async () => (await read()).drawn).toBe(1);
  await page.locator('#hudRun').click();
  await expect(page.locator('#hudBadge')).toContainText('Idle');
  await expect.poll(async () => { const r = await read(); return [r.tel, r.drawn]; }).toEqual([0, 0]);
  expect(errors).toEqual([]);
});

test('starting a mission whose project opens late tags nothing until that project is open', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=6&ex=potjs&resume=0#compare');
  await appReady(page);
  await expect(page.locator('#hudCompare')).toBeVisible();
  // The Pico part can still be loading when a Pico mission starts; importProject then answers with a promise.
  // Hold that promise open here, exactly as a slow download would.
  await page.evaluate(() => {
    const a = (window as unknown as W).app, real = a.importProject;
    (window as any).__held = { calls: 0, release: null as null | (() => void) };
    a.importProject = (raw: unknown) => { (window as any).__held.calls++; return new Promise((resolve) => { (window as any).__held.release = () => { a.importProject = real; resolve(real(raw)); }; }); };
  });
  const before = await page.evaluate(() => { const a = (window as unknown as W).app; return { id: a.proj.id, mission: a.proj.mission || '' }; });
  expect(before.mission).toBe('');

  await page.locator('[data-act="mission"][data-board="pico"]').click();
  await expect.poll(() => page.evaluate(() => (window as any).__held.calls)).toBe(1);
  await page.waitForTimeout(400);
  // Asking again while it loads does not start a second import.
  const again = await page.evaluate(() => { const m = (window as any).Missions; const id = m.forBoard('pico')[0].id; m.open(id); m.open(id); return (window as any).__held.calls; });
  expect(again).toBe(1);
  // Still loading: the visitor's own project is on screen and has not been called a mission.
  const during = await page.evaluate(() => { const a = (window as unknown as W).app; return { id: a.proj.id, mission: a.proj.mission || '' }; });
  expect(during).toEqual({ id: before.id, mission: '' });
  await expect(page.locator('#missionsPanel')).toBeHidden();

  await page.evaluate(() => (window as any).__held.release());
  await expect.poll(() => page.evaluate(() => String((window as unknown as W).app.proj.mission || '')), { timeout: 15_000 }).toMatch(/^pico-/);
  const after = await page.evaluate(() => { const a = (window as unknown as W).app; return { id: a.proj.id, board: (window as unknown as W).Boards.boardKind(a.proj) }; });
  expect(after.id).not.toBe(before.id);
  expect(after.board).toBe('pico');
  await expect(page.locator('#missionsPanel')).toBeVisible();
  expect(await page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('#missionsPanel'))).toBe(true);
  // The project that was open before was never tagged. (An untouched example is not kept in My Projects, so it may not be there at all.)
  const old = await page.evaluate((id) => { const p = (window as unknown as W).app.store.get(id); return p ? { found: true, mission: p.mission || '' } : { found: false, mission: '' }; }, before.id);
  expect(old.mission).toBe('');

  // A project that fails to open leaves no tag and no panel.
  await page.evaluate(() => { location.hash = '#compare'; });
  const failId = await page.evaluate(() => {
    const a = (window as unknown as W).app, real = a.importProject;
    a.importProject = () => { a.importProject = real; return Promise.resolve(false); };
    const panel = document.getElementById('missionsPanel') as HTMLElement; if (!panel.hidden) (document.getElementById('missionsClose') as HTMLElement).click();
    return a.proj.id;
  });
  const tagged = await page.evaluate(() => String((window as unknown as W).app.proj.mission));
  await page.locator('[data-act="mission"][data-board="esp32"]').click();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => { const a = (window as unknown as W).app; return { id: a.proj.id, mission: String(a.proj.mission) }; })).toEqual({ id: failId, mission: tagged });
  await expect(page.locator('#missionsPanel')).toBeHidden();
  expect(errors).toEqual([]);
});

test('project file import refuses oversized or damaged files with a reason, and still loads a good one', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=6&ex=potjs&resume=0#workbench');
  await appReady(page);
  const limits = await page.evaluate(() => (window as unknown as W).Projects.IMPORT_LIMITS);
  const current = () => page.evaluate(() => { const a = (window as unknown as W).app; return { id: a.proj.id, parts: a.proj.parts.length, wires: a.proj.wires.length }; });
  const start = await current();
  const good = await page.evaluate(() => JSON.parse(JSON.stringify((window as unknown as W).app.proj)));
  expect(await page.evaluate((p) => (window as unknown as W).Projects.checkImport(p), good)).toBe('');
  const give = async (name: string, body: string) => page.locator('#fileIn').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(body) });
  const said = async (re: RegExp) => { await expect(page.locator('body')).toContainText(re); expect(await current()).toEqual(start); };

  const wire = { id: 'w', a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, pts: [], color: 'green' };
  await give('many-wires.json', JSON.stringify({ parts: good.parts, wires: Array.from({ length: limits.wires + 1 }, (_, i) => ({ ...wire, id: 'w' + i })) }));
  await said(new RegExp('Could not load: This project has ' + (limits.wires + 1) + ' wires\\. The most that can be imported is ' + limits.wires));
  await give('many-parts.json', JSON.stringify({ parts: Array.from({ length: limits.parts + 1 }, (_, i) => ({ id: 'r' + i, type: 'resistor', x: 0, y: 0, rot: 0, props: {} })), wires: [] }));
  await said(new RegExp('This project has ' + (limits.parts + 1) + ' parts'));
  await give('bad-wire.json', JSON.stringify({ parts: good.parts, wires: [{ id: 'w1', a: { x: 'NaN', y: 0 }, b: { x: 1, y: 1 } }] }));
  await said(/Wire 1 in this file is damaged/);
  await give('bends.json', JSON.stringify({ parts: good.parts, wires: [{ ...wire, pts: Array.from({ length: limits.bends + 1 }, () => ({ x: 1, y: 1 })) }] }));
  await said(/Wire 1 in this file has too many bends/);
  await give('twins.json', JSON.stringify({ parts: [{ id: 'a', type: 'led', x: 0, y: 0 }, { id: 'a', type: 'led', x: 9, y: 9 }], wires: [] }));
  await said(/Two parts in this file share the name a/);
  await give('not-a-project.json', '[1,2,3]');
  await said(/This file is not a project/);
  await give('broken.json', '{"parts": [');
  await said(/Could not load/);
  // A third-party diagram with too many connections is refused before it is converted.
  await give('diagram.json', JSON.stringify({ parts: [], connections: Array.from({ length: limits.wires + 1 }, () => ['a:1', 'b:1']) }));
  await said(new RegExp(String(limits.wires + 1) + ' wires'));

  // The project that was open, saved to a file and imported again, loads as a new project with the same circuit.
  await give('good.json', JSON.stringify(good));
  await expect.poll(async () => (await current()).id).not.toBe(start.id);
  const loaded = await current();
  expect({ parts: loaded.parts, wires: loaded.wires }).toEqual({ parts: start.parts, wires: start.wires });
  await expect(page.locator('body')).toContainText('Loaded good.json');
  expect(await errorLog(page)).toEqual([]);
  expect(errors.filter((e) => !/JSON|Unexpected/i.test(e))).toEqual([]);
});

test('the Projects dialog import uses the same limits as the toolbar import', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=6&ex=potjs&resume=0#workbench');
  await appReady(page);
  const limits = await page.evaluate(() => (window as unknown as W).Projects.IMPORT_LIMITS);
  const before = await page.evaluate(() => (window as unknown as W).app.proj.id);
  await page.evaluate(() => (document.getElementById('bProjects') as HTMLElement).click());
  await expect(page.locator('#projImp')).toBeAttached();
  await page.locator('#projImp').setInputFiles({ name: 'huge.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ parts: Array.from({ length: limits.parts + 1 }, (_, i) => ({ id: 'r' + i, type: 'resistor' })), wires: [] })) });
  await expect(page.locator('body')).toContainText('Could not load: This project has ' + (limits.parts + 1) + ' parts');
  expect(await page.evaluate(() => (window as unknown as W).app.proj.id)).toBe(before);
  expect(errors).toEqual([]);
});

for (const state of ['idle', 'running with Sign in shown']) {
  test(`the top bar keeps every control on screen and whole from 320 to 1920 px, ${state}`, async ({ page }) => {
    const errors = await install(page);
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.goto('/?ui=6&ex=potjs&resume=0#boards');
    await appReady(page);
    if (state !== 'idle') {
      await page.locator('#hudRun').click();
      await expect(page.locator('#hudBadge')).toContainText('Running', { timeout: 20_000 });
      // The widest the row gets: a sign-in button as auth.js would add it.
      // The longest status the badge shows, as during a real firmware run.
      await page.evaluate(() => { const b = document.getElementById('hudSignIn') as HTMLElement; b.hidden = false; b.textContent = 'Sign in'; (document.getElementById('hudBadge') as HTMLElement).textContent = 'Running · QEMU'; });
    }
    const bad: string[] = [];
    for (const width of [320, 360, 390, 480, 600, 720, 721, 740, 768, 800, 820, 860, 900, 960, 1000, 1024, 1040, 1041, 1100, 1200, 1280, 1380, 1381, 1400, 1440, 1536, 1640, 1641, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(60);
      const found = await page.evaluate(() => {
        const bar = document.getElementById('hudBar')!, r = bar.getBoundingClientRect(), out: string[] = [];
        const boxes: { id: string; l: number; t: number; r: number; b: number }[] = [];
        bar.querySelectorAll('.hud-brand, .hud-board select, #hudModes, #hudRun, #hudBadge, #hudExamples, #hudCmdk, #hudTheme, #hudHelp, #hudSignIn').forEach((el) => {
          const e = el as HTMLElement, q = e.getBoundingClientRect();
          if (e.hidden || !q.width) return;
          const id = e.id || e.className || e.tagName;
          if (q.top < r.top - 0.5 || q.bottom > r.bottom + 0.5 || q.left < -0.5 || q.right > innerWidth + 0.5) out.push(id + ' is outside the bar (' + Math.round(q.top) + '..' + Math.round(q.bottom) + ' of ' + Math.round(r.height) + ')');
          // Above phone width nothing is cut short, the status badge included (it once shrank to "Id…").
          if (e.id !== 'hudModes' && (e.id !== 'hudBadge' || innerWidth > 720) && e.scrollWidth > e.clientWidth + 1) out.push(id + ' is cut short');
          if (e.id === 'hudModes' && e.scrollWidth > e.clientWidth + 1) out.push('the tabs do not all fit: ' + e.scrollWidth + ' in ' + e.clientWidth);
          boxes.push({ id, l: q.left, t: q.top, r: q.right, b: q.bottom });
        });
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i], b = boxes[j];
          if (a.l < b.r - 1 && a.r > b.l + 1 && a.t < b.b - 1 && a.b > b.t + 1) out.push(a.id + ' overlaps ' + b.id);
        }
        const sel = bar.querySelector('.hud-board select') as HTMLElement;
        if (sel.getBoundingClientRect().width < 118) out.push('the board picker is too narrow to read');
        return out;
      });
      for (const f of found) bad.push(width + ': ' + f);
      if (width === 768) await shot(page, 'p5-bar-768-' + state.replace(/\s+/g, '-'));
    }
    expect(bad).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('a lost graphics context in the workbench 3D view and in the assembly view pauses, keeps the page usable, and comes back', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=6&ex=potjs&resume=0#workbench');
  await appReady(page);
  await page.locator('#hudViewSwitch [data-hview="3d"]').click();
  const b3 = () => page.evaluate(() => (window as unknown as W).HudBench3D.state());
  await expect.poll(async () => (await b3()).ready, { timeout: 30_000 }).toBe(true);
  const lose = (id: string) => page.evaluate((cid) => { const gl = (document.getElementById(cid) as HTMLCanvasElement).getContext('webgl2')!; (window as any).__lose = gl.getExtension('WEBGL_lose_context'); (window as any).__lose.loseContext(); }, id);
  const benchCanvas = await page.evaluate(() => { const c = document.querySelector('#hudBench3d canvas, canvas#hudBenchCanvas') as HTMLCanvasElement | null; if (c && !c.id) c.id = 'p5BenchCanvas'; return c ? c.id : ''; });
  expect(benchCanvas).not.toBe('');
  await lose(benchCanvas);
  await expect.poll(async () => (await b3()).stats.lost).toBe(true);
  // The DOM route still works while the picture is gone: the other views switch, and the circuit is intact.
  await page.locator('#hudViewSwitch [data-hview="2d"]').click();
  await expect(page.locator('#hudViewSwitch [data-hview="2d"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#hudViewSwitch [data-hview="3d"]').click();
  await page.evaluate(() => (window as any).__lose.restoreContext());
  await expect.poll(async () => (await b3()).stats.lost, { timeout: 15_000 }).toBe(false);
  await expect.poll(async () => (await b3()).stats.frames).toBeGreaterThan(4);
  expect((await b3()).fallback).toBe('');

  // The assembly view: progress survives the loss.
  await page.evaluate(() => { location.hash = '#quiz'; });
  await page.locator('#hudQuiz [data-qmode="build"]').click();
  const asm = () => page.evaluate(() => (window as unknown as W).HudAssemble.state());
  await expect.poll(async () => (await asm()).ready, { timeout: 30_000 }).toBe(true);
  await page.locator('#hudAsmKit [data-item="usb"]').click();
  for (let i = 0; i < 4 && !(await asm()).placedIds.includes('usb'); i++) { await page.locator('#hudAsmPlace').click(); if (!(await asm()).placedIds.includes('usb')) await page.locator('#hudAsmRotate').click(); }
  await page.locator('#hudAsmAuto').click();                 // one whole step done for the learner: the first part in the kit
  const kept = (await asm()).progress;
  expect(kept.placed).toBe(2);
  await lose('hudAsmCanvas');
  await expect.poll(async () => (await asm()).stats.lost).toBe(true);
  await expect(page.locator('#hudAsmSay')).toContainText('Your progress is kept');
  await page.locator('#hudAsmKit [data-item="en"]').focus();   // the buttons still work with no picture
  await page.keyboard.press('Enter');
  expect((await asm()).picked).toBe('en');
  await page.keyboard.press('Escape');
  await page.evaluate(() => (window as any).__lose.restoreContext());
  await expect.poll(async () => (await asm()).stats.lost, { timeout: 15_000 }).toBe(false);
  await expect.poll(async () => (await page.evaluate(() => (window as unknown as W).HudAssemble.sample())).filled).toBeGreaterThan(50);
  expect((await asm()).progress).toMatchObject({ placed: kept.placed, soldered: kept.soldered });
  expect((await asm()).placedIds).toContain('usb');
  expect((await asm()).where.usb).toBe('board');
  expect(errors.filter((e) => !/context lost|CONTEXT_LOST/i.test(e))).toEqual([]);
});

test('a full tour of the HUD, repeated, releases what it made: contexts, GPU resources, and memory stay level', async ({ page }, info) => {
  test.setTimeout(240_000);
  const errors = await install(page);
  await page.addInitScript(() => {
    // Count the WebGL contexts that are alive, as the browser sees them.
    const live = new Set<WebGL2RenderingContext>();
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind: string, ...rest: unknown[]) {
      const ctx = (real as any).call(this, kind, ...rest);
      if (kind === 'webgl2' && ctx) live.add(ctx);
      return ctx;
    } as any;
    (window as any).__liveGl = () => { let n = 0; live.forEach((c) => { if (!c.isContextLost()) n++; }); return n; };
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=6&ex=potjs&resume=0#boards');
  await appReady(page);
  const client = await page.context().newCDPSession(page);
  const heap = async () => { await client.send('HeapProfiler.collectGarbage'); await client.send('HeapProfiler.collectGarbage'); return (await client.send('Runtime.getHeapUsage')).usedSize; };
  const gpu = () => page.evaluate(() => {
    const x = (window as unknown as W).HudExplorer.state().stats, b = (window as unknown as W).HudBench3D.state().stats;
    return { live: (window as any).__liveGl(), explorer: x ? { g: x.geometries, t: x.textures } : null, bench: b ? { g: b.geometries, t: b.textures } : null, nodes: document.getElementsByTagName('*').length };
  });
  const go = async (hash: string) => { await page.evaluate((h) => { location.hash = '#' + h; }, hash); await page.waitForTimeout(180); };
  const tour = async () => {
    await go('boards');
    await expect.poll(() => page.evaluate(() => (window as unknown as W).HudExplorer.state().ready), { timeout: 30_000 }).toBe(true);
    await page.locator('#hudBoard').selectOption('pico'); await page.waitForTimeout(150);
    await page.locator('#hudBoard').selectOption('esp32'); await page.waitForTimeout(150);
    await go('learn'); await page.locator('[data-lfilter="adc"]').click(); await page.locator('[data-lpin="D34"]').click();
    await page.locator('#hudLearnTab-power').click(); await page.locator('#hudLearnTab-emulated').click(); await page.locator('#hudLearnTab-pinout').click(); await page.locator('[data-lfilter="all"]').click();
    await go('compare'); await page.locator('[data-cchip="pio"]').click(); await page.locator('#hudCompareClear').click();
    await go('quiz'); await page.locator('#hudQuiz [data-qmode="build"]').click();
    await expect.poll(() => page.evaluate(() => (window as unknown as W).HudAssemble.state().ready), { timeout: 30_000 }).toBe(true);
    await page.locator('#hudQuiz [data-qmode="find"]').click();
    await go('workbench'); await page.locator('#hudViewSwitch [data-hview="3d"]').click();
    await expect.poll(() => page.evaluate(() => (window as unknown as W).HudBench3D.state().ready), { timeout: 30_000 }).toBe(true);
    await page.waitForTimeout(250);
    await page.locator('#hudViewSwitch [data-hview="2d"]').click();
    await go('boards'); await page.waitForTimeout(250);
  };
  // Two warm-up tours: scripts load, shaders compile, and caches fill once.
  await tour(); await tour();
  const base = { gpu: await gpu(), heap: await heap() };
  const rounds = 6;
  for (let i = 0; i < rounds; i++) await tour();
  const end = { gpu: await gpu(), heap: await heap() };
  const report = {
    rounds, liveContexts: { start: base.gpu.live, end: end.gpu.live }, explorer: { start: base.gpu.explorer, end: end.gpu.explorer }, bench: { start: base.gpu.bench, end: end.gpu.bench },
    domNodes: { start: base.gpu.nodes, end: end.gpu.nodes }, heapMB: { start: +(base.heap / 1048576).toFixed(2), end: +(end.heap / 1048576).toFixed(2), growthPerRound: +((end.heap - base.heap) / rounds / 1048576).toFixed(3) },
  };
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.writeFileSync(path.join(SHOTS, 'resources-tour.json'), JSON.stringify(report, null, 2));
  await info.attach('resources', { body: JSON.stringify(report), contentType: 'application/json' });
  console.log('HUD resource tour: ' + JSON.stringify(report));
  // The explorer keeps one context for the session; the workbench 3D view and the assembly view release theirs on leaving.
  expect(end.gpu.live).toBeLessThanOrEqual(base.gpu.live);
  expect(end.gpu.live).toBeLessThanOrEqual(2);
  expect(end.gpu.explorer).toEqual(base.gpu.explorer);
  expect(end.gpu.bench).toEqual(base.gpu.bench);
  expect(end.gpu.nodes).toBeLessThanOrEqual(base.gpu.nodes + 20);
  expect((end.heap - base.heap) / rounds).toBeLessThan(1.5 * 1048576);
  expect(await errorLog(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('sustained run: thirty seconds of the workbench 3D view with a sketch running, frame rate and memory measured', async ({ page }, info) => {
  test.setTimeout(180_000);
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=6&ex=potjs&resume=0#workbench');
  await appReady(page);
  await page.locator('#hudViewSwitch [data-hview="3d"]').click();
  const b3 = () => page.evaluate(() => (window as unknown as W).HudBench3D.state());
  await expect.poll(async () => (await b3()).ready, { timeout: 30_000 }).toBe(true);
  await page.locator('#hudRun').click();
  await expect(page.locator('#hudBadge')).toContainText('Running', { timeout: 20_000 });
  const client = await page.context().newCDPSession(page);
  const heap = async () => { await client.send('HeapProfiler.collectGarbage'); return (await client.send('Runtime.getHeapUsage')).usedSize; };
  await page.waitForTimeout(3000);                              // settle
  const windows: number[] = [], heaps: number[] = [await heap()];
  let last = (await b3()).stats.frames, t = Date.now(), worstMs = 0;
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(3000);
    const s = (await b3()).stats, now = Date.now();
    windows.push((s.frames - last) / ((now - t) / 1000));
    worstMs = Math.max(worstMs, s.ms);
    last = s.frames; t = now;
    heaps.push(await heap());
  }
  const s = (await b3()).stats;
  const mb = (n: number) => +(n / 1048576).toFixed(2);
  const report = {
    view: 'workbench 3D, potjs example, sketch running', renderer: (await b3()).softGL ? 'software GL (headless)' : 'GPU', seconds: 30,
    fps: { avg: +(windows.reduce((a, b) => a + b, 0) / windows.length).toFixed(1), min: +Math.min(...windows).toFixed(1), max: +Math.max(...windows).toFixed(1) },
    worstFrameMs: +worstMs.toFixed(1), drawCalls: s.calls, triangles: s.triangles,
    heapMB: { start: mb(heaps[0]), end: mb(heaps[heaps.length - 1]), max: mb(Math.max(...heaps)), growth: mb(heaps[heaps.length - 1] - heaps[0]) },
    gpu: { geometries: s.geometries, textures: s.textures },
  };
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.writeFileSync(path.join(SHOTS, 'performance-sustained.json'), JSON.stringify(report, null, 2));
  await info.attach('performance', { body: JSON.stringify(report), contentType: 'application/json' });
  console.log('HUD sustained performance: ' + JSON.stringify(report));
  expect(report.fps.min).toBeGreaterThan(process.env.CI ? 5 : 20);
  expect(s.calls).toBeLessThan(60);
  expect(report.heapMB.growth).toBeLessThan(8);                 // level, not climbing, over the run
  expect(errors).toEqual([]);
});

test('phone: all five tabs are on screen, the legacy header keeps its own height, and Examples opens the picker', async ({ page }) => {
  const errors = await install(page);
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/?ui=6&resume=0#workbench');
    await appReady(page);
    await expect(page.locator('body')).toHaveClass(/\bm\b/);
    const m = await page.evaluate(() => {
      const tabs = [...document.querySelectorAll('#hudModes a')].map((a) => { const r = a.getBoundingClientRect(); return { text: (a as HTMLElement).innerText.trim(), l: r.left, r: r.right, cut: a.scrollWidth > a.clientWidth + 1 }; });
      const bar = document.getElementById('hudBar')!.getBoundingClientRect(), top = document.getElementById('top')!.getBoundingClientRect();
      const title = document.querySelector('#boardHomeTitle')?.getBoundingClientRect();
      return { tabs, bar: bar.bottom, top: [top.top, top.bottom], title: title ? title.top : null, w: innerWidth };
    });
    expect(m.tabs.map((t) => t.text)).toEqual(['Boards', 'Workbench', 'Learn', 'Quiz', 'Compare']);
    for (const t of m.tabs) { expect(t.l, width + ' ' + t.text).toBeGreaterThanOrEqual(0); expect(t.r, width + ' ' + t.text).toBeLessThanOrEqual(m.w + 0.5); expect(t.cut, width + ' ' + t.text + ' is cut short').toBe(false); }
    // The legacy header starts under the HUD bar and is its own 54 px, so it does not cover the page below it.
    expect(m.top[0]).toBeCloseTo(m.bar, 0);
    expect(m.top[1] - m.top[0]).toBeLessThanOrEqual(60);
    if (m.title !== null) expect(m.title).toBeGreaterThanOrEqual(m.top[1]);
  }
  // The full name is still what assistive technology and wider screens get.
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('#hudModes a[data-mode="quiz"]')).toHaveText('Quiz & Assemble');
  expect(await page.locator('#hudModes a[data-mode="quiz"]').evaluate((a) => (a as HTMLElement).innerText.trim())).toBe('Quiz & Assemble');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?ui=6&resume=0#boards');
  await appReady(page);
  await page.locator('#hudExamples').click();
  await expect(page).toHaveURL(/#workbench$/);
  await expect.poll(() => page.evaluate(() => document.body.dataset.msheet)).toBe('more');
  await expect(page.locator('#mSelExample')).toBeFocused();
  await expect(page.locator('#mSelExample')).toBeInViewport();
  expect(await page.locator('#mSelExample option').count()).toBeGreaterThan(3);
  await shot(page, 'p5-phone-examples-390x844');
  expect(errors).toEqual([]);
});

test('the compile strip does not cover the floating tools while a build is running', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=6&ex=potjs&resume=0#workbench');
  await appReady(page);
  await expect(page.locator('#hudPartsBtn')).toBeVisible();
  const before = (await page.locator('#hudPartsBtn').boundingBox())!;
  // Show the strip the way the page does during a build: a fixed bar across the top of the canvas.
  const strip = await page.evaluate(() => {
    let el = document.getElementById('compileStrip');
    if (!el) { el = document.createElement('div'); el.id = 'compileStrip'; el.className = 'compile-strip'; document.body.appendChild(el); }
    el.hidden = false; el.textContent = 'Building your code\u2026 the first build takes longer.';
    const top = document.getElementById('top')!.getBoundingClientRect().bottom;
    el.style.setProperty('position', 'fixed'); el.style.setProperty('top', top + 'px'); el.style.setProperty('left', '0'); el.style.setProperty('right', '0');
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom };
  });
  for (const sel of ['#hudPartsBtn', '#hudViewSwitch']) {
    const box = (await page.locator(sel).boundingBox())!;
    expect(box.y, sel + ' is under the strip').toBeGreaterThanOrEqual(strip.bottom);
  }
  await page.evaluate(() => { (document.getElementById('compileStrip') as HTMLElement).hidden = true; });
  await expect.poll(async () => (await page.locator('#hudPartsBtn').boundingBox())!.y).toBeCloseTo(before.y, 0);
  expect(errors).toEqual([]);
});

// WCAG 2.2 AA, every rule axe has for it (2.0 A and AA, 2.1 AA, and the 2.2 additions such as target size),
// at every impact level, on each HUD page.
const PAGES: [string, string, (page: Page) => Promise<void>][] = [
  ['boards', '/?ui=6&resume=0#boards', async (page) => { await expect.poll(() => page.evaluate(() => (window as unknown as W).HudExplorer.state().ready), { timeout: 30_000 }).toBe(true); await page.locator('.hud-callout').first().click(); }],
  ['workbench', '/?ui=6&ex=potjs&resume=0#workbench', async (page) => { await expect(page.locator('#hudViewSwitch')).toBeVisible(); }],
  ['learn', '/?ui=6&resume=0#learn', async (page) => { await page.locator('[data-lfilter="adc"]').click(); await page.locator('[data-lpin="D34"]').click(); }],
  ['quiz', '/?ui=6&resume=0#quiz', async (page) => { await expect(page.locator('#hudQuiz')).toBeVisible(); await page.locator('#hudQuizHintBtn').click(); }],
  ['assemble', '/?ui=6&resume=0#quiz', async (page) => { await page.locator('#hudQuiz [data-qmode="build"]').click(); await expect.poll(() => page.evaluate(() => (window as unknown as W).HudAssemble.state().ready), { timeout: 30_000 }).toBe(true); await page.locator('#hudAsmAuto').click(); await page.locator('#hudAsmKit [data-item="usb"]').click(); }],
  ['compare', '/?ui=6&resume=0#compare', async (page) => { await page.locator('[data-cchip="wifi"]').click(); }],
];
for (const [name, url, prepare] of PAGES) {
  for (const theme of ['dark', 'light']) {
    test(`WCAG 2.2 AA: no axe violation of any impact in the HUD on ${name}, ${theme}`, async ({ page }) => {
      await install(page);
      await page.addInitScript((t) => { try { localStorage.setItem('esp32lab.theme', t); } catch (e) { /* private mode */ } }, theme);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(url);
      await appReady(page);
      await prepare(page);
      // The HUD's own regions. The legacy page under them is covered (inert) and has its own axe spec.
      let axe = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).include('#hudBar');
      if (name !== 'workbench') axe = axe.include('#hudBoards');
      const results = await axe.analyze();
      const bad = results.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) }));
      expect(bad).toEqual([]);
    });
  }
}
