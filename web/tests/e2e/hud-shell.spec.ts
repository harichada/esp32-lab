// Glass HUD (?ui=6): the shell, the 3D board explorer, and the legacy page underneath it.
// Static files only. /api and the run socket are mocked; nothing reaches the live site.
import fs from 'fs';
import path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

// Outside Playwright's outputDir, which every run empties. Git ignores this folder.
const SHOTS = path.resolve(__dirname, '../../../hud-evidence');
const LEGACY_IDS = [
  'top', 'main', 'bRun', 'bStop', 'bSave', 'bDownload', 'fileIn', 'bExamples', 'selExample', 'bTheme', 'bCmdk', 'cmdkIn',
  'cbFlow', 'cbOrtho', 'minimap', 'selMode', 'inDefines', 'palSearch', 'serialIn', 'cbSerTs', 'cbFollow',
  'cbWifi', 'inPsk', 'cbStandby', 'cbNetLines', 'netFilter', 'irCanvas', 'cbDiodes', 'scopeCv', 'laCv', 'aboutBox', 'warnList',
];
type Hud = {
  HudExplorer: { state: () => any; sample: () => { ok: boolean; filled: number; total: number }; select: (s: unknown, o?: unknown) => void; screenOf: (w: unknown) => { x: number; y: number } | null };
  HudShell: { setBoard: (id: string) => void; board: () => string };
  LabStateBridge: { stats: () => any; telemetry: any; last: (t: string) => any };
  LabDiag: { dump: () => { level: string; msg: string }[] };
  app: any;
};
const hud = (page: Page) => page.evaluate(() => (window as unknown as Hud).HudExplorer.state());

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
  await expect.poll(() => page.evaluate(() => !!(window as unknown as Hud).app?.cmd)).toBe(true);
}
async function boardReady(page: Page) {
  await appReady(page);
  await expect.poll(async () => (await hud(page)).ready, { timeout: 30_000 }).toBe(true);
}
async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png') });
}
const ids = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll('[id]')).map((e) => e.id));

test('with the flag off, no HUD file is requested and the page has no HUD element', async ({ page }) => {
  const errors = await install(page);
  await page.goto('/?resume=0');
  await appReady(page);
  const assets = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name)
    .filter((n) => /css\/hud|js\/lab\/|js\/lab3d\/|js\/hud\//.test(n)));
  expect(assets).toEqual([]);
  expect(await page.evaluate(() => ({
    ui: document.documentElement.getAttribute('data-ui') || '',
    bar: !!document.getElementById('hudBar'),
    bridge: 'LabStateBridge' in window, adapter: 'LabAdapter' in window,
  }))).toEqual({ ui: expect.not.stringMatching(/^6$/), bar: false, bridge: false, adapter: false });
  expect(errors).toEqual([]);
});

test('SIM_UI6 (the ui6 meta tag) turns the HUD on, and ?ui=0, 2, 3, or 4 wins over it', async ({ page }) => {
  const errors = await install(page);
  await page.route('**/*', async (route) => {
    const req = route.request();
    if (req.resourceType() !== 'document' || !req.url().includes('resume=0')) return route.fallback();
    const res = await route.fetch();
    await route.fulfill({ status: 200, contentType: 'text/html', body: (await res.text()).replace('<head>', '<head><meta name="ui6" content="1">') });
  });
  await page.goto('/?resume=0');
  await appReady(page);
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-ui'))).toBe('6');
  await expect(page.locator('#hudBar')).toBeVisible();
  for (const [ui, want] of [['0', ''], ['2', '2'], ['3', '3'], ['4', '4']]) {
    await page.goto(`/?ui=${ui}&resume=0`);
    await appReady(page);
    expect(await page.evaluate(() => document.documentElement.getAttribute('data-ui') || ''), 'ui=' + ui).toBe(want);
    expect(await page.locator('#hudBar').count(), 'ui=' + ui).toBe(0);
  }
  expect(errors).toEqual([]);
});

test('?ui=6 draws the board with WebGL2, inside the draw-call budget, with no console errors', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=6&resume=0');
  await boardReady(page);
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-ui'))).toBe('6');
  expect(await page.evaluate(() => (document.getElementById('hudCanvas') as HTMLCanvasElement).getContext('webgl2') !== null)).toBe(true);
  const state = await hud(page);
  expect(state.fallback).toBe('');
  expect(state.board).toBe('esp32');
  expect(state.callouts).toBeGreaterThanOrEqual(8);
  await expect.poll(async () => (await hud(page)).stats.frames).toBeGreaterThan(5);
  const stats = (await hud(page)).stats;
  expect(stats.calls).toBeGreaterThan(5);
  expect(stats.calls).toBeLessThan(60);
  const sample = await page.evaluate(() => (window as unknown as Hud).HudExplorer.sample());
  expect(sample.ok).toBe(true);
  expect(sample.filled).toBeGreaterThan(sample.total * 0.04);   // the board covers real pixels: not a blank canvas
  expect(sample.filled).toBeLessThan(sample.total * 0.9);       // and not a solid fill either
  await expect(page.locator('#hudModes a[aria-current="page"]')).toHaveText('Boards');
  await expect(page.locator('#hudExamples')).toHaveText(/^Examples \(\d+\)$/);
  expect(await page.evaluate(() => (window as unknown as Hud).LabDiag.dump().filter((d) => d.level === 'error'))).toEqual([]);
  await shot(page, 'boards-esp32-1440x900');
  expect(errors).toEqual([]);
});

test('every legacy id on the classic page is still in the document under ?ui=6', async ({ page }) => {
  const errors = await install(page);
  await page.goto('/?ex=blink&resume=0');
  await appReady(page);
  await page.evaluate(() => { const t = document.querySelector('[data-tab="scope"]') as HTMLElement | null; if (t) t.click(); });
  const classic = new Set(await ids(page));
  await page.goto('/?ui=6&ex=blink&resume=0');
  await appReady(page);
  await expect(page.locator('#hudBar')).toBeVisible();
  await page.evaluate(() => { const t = document.querySelector('[data-tab="scope"]') as HTMLElement | null; if (t) t.click(); });
  const now = new Set(await ids(page));
  const missing = [...classic].filter((id) => id && !now.has(id));
  expect(missing).toEqual([]);
  for (const id of LEGACY_IDS) expect(now.has(id), id).toBe(true);
  expect(errors).toEqual([]);
});

test('the bar controls work: tabs route, the board selector switches boards, palette and theme open', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=6&resume=0');
  await boardReady(page);

  await page.locator('#hudBoard').selectOption('pico');
  await expect.poll(async () => (await hud(page)).board).toBe('pico');
  await expect(page.locator('#hudIndexTitle')).toHaveText('RP2040 Raspberry Pi Pico');
  await expect(page.locator('#hudExamples')).toHaveText('Examples (3)');
  expect((await hud(page)).stats.calls).toBeLessThan(60);
  await shot(page, 'boards-pico-1440x900');

  await page.locator('#hudModes a', { hasText: 'Workbench' }).click();
  await expect(page).toHaveURL(/#workbench$/);
  await expect(page.locator('#hudBoards')).toBeHidden();
  expect(await page.evaluate(() => (document.getElementById('main') as any).inert)).toBe(false);
  await page.goBack();
  await expect(page.locator('#hudBoards')).toBeVisible();
  expect(await page.evaluate(() => (document.getElementById('main') as any).inert)).toBe(true);

  // Quiz & Assemble is the HUD's own panel now; the legacy lesson panel stays shut for it.
  await page.locator('#hudModes a', { hasText: 'Quiz & Assemble' }).click();
  await expect(page.locator('#hudQuiz')).toBeVisible();
  await expect(page.locator('#learnPanel')).toBeHidden();
  // Learn and Compare are the HUD's own pages too. The lesson dialog opens only from Lesson notes, and closing it stays on Learn.
  await page.locator('#hudModes a', { hasText: 'Compare' }).click();
  await expect(page.locator('#hudCompare')).toBeVisible();
  await expect(page.locator('#learnPanel')).toBeHidden();
  await page.locator('#hudModes a', { hasText: 'Learn' }).click();
  await expect(page.locator('#hudLearn')).toBeVisible();
  await expect(page.locator('#hudCompare')).toBeHidden();
  await expect(page.locator('#learnPanel')).toBeHidden();
  await page.locator('#hudLearnNotes').click();
  await expect(page.locator('#learnPanel')).toBeVisible();
  await expect(page.locator('#learnTitle')).toHaveText(/Pico/);
  await page.locator('#learnClose').click();
  await expect(page).toHaveURL(/#learn$/);
  await page.locator('#hudLearnNotes').click();
  await expect(page.locator('#learnPanel')).toBeVisible();
  await page.locator('#hudModes a', { hasText: 'Boards' }).click();
  await expect(page.locator('#learnPanel')).toBeHidden();      // leaving the tab closes the dialog with it
  await expect(page).toHaveURL(/#boards$/);

  // A hash that is not a HUD route, such as the page's own #main skip link, does not change the mode.
  await page.evaluate(() => { location.hash = '#main'; });
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => document.body.dataset.hudMode)).toBe('boards');
  await expect(page.locator('#hudBoards')).toBeVisible();
  await page.evaluate(() => { location.hash = '#boards'; });

  await page.locator('#hudCmdk').click();
  await expect(page.locator('#cmdkIn')).toBeFocused();
  await page.keyboard.press('Escape');

  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  await page.locator('#hudTheme').click();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).not.toBe(before);
  await shot(page, 'boards-light-theme-1440x900');
  await page.locator('#hudTheme').click();
  expect(errors).toEqual([]);
});

test('camera presets, X-ray, and selection work from buttons and from the keyboard', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=6&resume=0');
  await boardReady(page);

  for (const view of ['top', 'bottom', 'front', 'hero']) {
    await page.locator(`[data-view="${view}"]`).click();
    await expect(page.locator(`[data-view="${view}"]`)).toHaveAttribute('aria-pressed', 'true');
    expect((await hud(page)).view).toBe(view);
  }
  // From below the board hides every named part, so their badges go; the underside itself is drawn.
  await page.locator('[data-view="bottom"]').click();
  await expect.poll(() => page.locator('.hud-callout').evaluateAll((els) => els.filter((e) => getComputedStyle(e).visibility !== 'hidden').length)).toBe(0);
  await page.waitForTimeout(700);
  await shot(page, 'boards-esp32-bottom-1440x900');
  expect((await hud(page)).stats.calls).toBeLessThan(60);
  await page.locator('[data-view="hero"]').click();
  await expect.poll(() => page.locator('.hud-callout').evaluateAll((els) => els.filter((e) => getComputedStyle(e).visibility !== 'hidden').length)).toBeGreaterThan(5);

  await page.locator('#hudXray').click();
  await expect(page.locator('#hudXray')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#hudXrayNote')).toBeVisible();
  await expect(page.locator('#hudXrayNote')).toContainText('not the maker');
  expect((await hud(page)).xray).toBe(true);
  await page.waitForTimeout(700);
  await shot(page, 'boards-esp32-xray-1440x900');
  await page.locator('#hudXray').click();

  // A pin from the list: the card names it and says where a live value would come from.
  await page.locator('#hudIndex [data-pin="D34"]').click();
  await expect(page.locator('#hudCardTitle')).toContainText('D34');
  await expect(page.locator('#hudCardTitle')).toContainText('GPIO34');
  await expect(page.locator('#hudCard')).toContainText('Input only');
  await expect(page.locator('#hudCardTitle')).toBeFocused();
  await expect(page.locator('#hudLiveNote')).toContainText('no ESP32');

  // The camera moved in on that pin, so most badges are off screen. Fit the board, then use a badge:
  // its card carries the capability status.
  await page.locator('#hudFit').click();
  await page.locator('.hud-callout', { hasText: 'CP2102' }).click();
  await expect(page.locator('#hudCard')).toContainText('Visual only');
  await page.locator('#hudCardClose').click();
  await expect(page.locator('#hudCard')).toBeHidden();

  // Keyboard only: focus the canvas, orbit and zoom, then reset.
  await page.locator('#hudCanvas').focus();
  const cam0 = await page.evaluate(() => (window as unknown as Hud).HudExplorer.state().stats.frames);
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('+');
  await page.keyboard.press('Home');
  await expect.poll(async () => (await hud(page)).stats.frames).toBeGreaterThan(cam0);
  await page.locator('#hudAuto').click();
  await expect(page.locator('#hudAuto')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#hudReset').click();
  await expect(page.locator('#hudAuto')).toHaveAttribute('aria-pressed', 'false');

  // Pointer picking: a click on a header pin in the 3D view selects that pin; a double-click on a part moves in on it.
  await page.locator('[data-view="top"]').click();
  await page.waitForTimeout(900);
  const pinAt = await page.evaluate(() => (window as unknown as Hud).HudExplorer.screenOf({ kind: 'pin', id: 'D23' }));
  expect(pinAt).not.toBeNull();
  await page.mouse.click(pinAt!.x, pinAt!.y);
  await expect.poll(async () => (await hud(page)).selected).toEqual({ kind: 'pin', id: 'D23' });
  await expect(page.locator('#hudCardTitle')).toContainText('D23');
  await expect(page.locator('#hudIndex [data-pin="D23"]')).toHaveAttribute('aria-pressed', 'true');
  const shield = await page.evaluate(() => (window as unknown as Hud).HudExplorer.screenOf({ kind: 'component', id: 'shield' }));
  await page.mouse.dblclick(shield!.x, shield!.y + 14);
  await expect.poll(async () => (await hud(page)).selected).toEqual({ kind: 'component', id: 'shield' });
  // A double-click on empty space fits the whole board again.
  const box = (await page.locator('#hudCanvas').boundingBox())!;
  await page.mouse.dblclick(box.x + box.width - 24, box.y + 24);
  expect(errors).toEqual([]);
});

test('Run from the bar drives a real sketch, and the solver feeds the telemetry buffers', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=6&ex=potjs&resume=0');
  await appReady(page);
  await expect(page.locator('#hudModes a[aria-current="page"]')).toHaveText('Workbench');
  await expect(page.locator('#hudBadge')).toHaveText('Idle');
  await page.locator('#hudRun').click();
  await expect(page.locator('#hudBadge')).toHaveText('Running · JS');
  await expect(page.locator('#hudBadge')).toHaveAttribute('title', /in-browser JavaScript runtime/);
  await expect(page.locator('#hudRunText')).toHaveText('Stop');
  const life = await page.evaluate(() => (window as unknown as Hud).LabStateBridge.last('lifecycle'));
  expect(life.payload).toMatchObject({ state: 'running', kind: 'js' });
  expect(life.v).toBe(1);

  // The buffers hold the solver's numbers for this circuit: the 3V3 pin reads 3.3 V.
  const t = await page.evaluate(() => {
    const w = window as unknown as Hud, tel = w.LabStateBridge.telemetry;
    const esp = w.app.proj.parts.find((p: any) => p.type === 'esp32');
    const slot = tel.pinIndexMap.get(esp.id + ':3V3');
    return {
      typed: tel.voltages instanceof Float32Array && tel.pwmDuties instanceof Float32Array && tel.wireCurrentsMa instanceof Float32Array,
      rev: tel.rev, pins: tel.pinCount, wires: tel.wireCount, v33: tel.voltages[slot],
      solver: w.app.sim.pinVoltage(esp, '3V3'), projWires: w.app.proj.wires.length,
    };
  });
  expect(t.typed).toBe(true);
  expect(t.rev).toBeGreaterThan(0);
  expect(t.pins).toBeGreaterThan(30);
  expect(t.pins).toBeLessThan(512);          // breadboard holes are not telemetry pins, so the lane does not overflow
  expect(t.wires).toBe(t.projWires);
  expect(Math.abs(t.v33 - t.solver)).toBeLessThan(1e-3);
  expect(t.v33).toBeGreaterThan(3.2);

  // The explorer shows that same solved value on the board's 3V3 pin, and lights the power LED.
  await page.locator('#hudModes a', { hasText: 'Boards' }).click();
  await boardReady(page);
  await page.locator('#hudIndex [data-pin="3V3"]').click();
  await expect(page.locator('#hudCard .hud-live')).toHaveText(/^3\.3\d V/);
  await expect(page.locator('#hudLiveNote')).toContainText('circuit solver');
  await shot(page, 'boards-live-telemetry-1440x900');

  await page.locator('#hudRun').click();
  await expect(page.locator('#hudBadge')).toHaveText('Idle');
  await expect(page.locator('#hudRunText')).toHaveText('Run');
  expect(await page.evaluate(() => (window as unknown as Hud).LabStateBridge.stats())).toMatchObject({ dropped: 0, errors: 0 });
  expect(errors).toEqual([]);
});

test('legacy workflows still work under the HUD: examples, scope, logic, network, devices', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=6&ex=blink&resume=0');
  await appReady(page);
  await expect(page.locator('#projTitle')).toContainText('Blink');
  for (const tab of ['scope', 'net', 'serial', 'code']) {
    const t = page.locator(`#tabs [data-tab="${tab}"]`).first();
    if (await t.count()) { await t.click(); await expect(t).toHaveClass(/on|active|sel/); }
  }
  await page.evaluate(() => { const t = document.querySelector('[data-tab="scope"]') as HTMLElement | null; if (t) t.click(); });
  await expect(page.locator('#scopeCv')).toBeAttached();
  await expect(page.locator('#laCv')).toBeAttached();
  await expect(page.locator('#irCanvas')).toBeAttached();
  // Examples from the bar opens the legacy list in the workbench.
  await page.locator('#hudModes a', { hasText: 'Boards' }).click();
  await page.locator('#hudExamples').click();
  await expect(page).toHaveURL(/#workbench$/);
  await expect(page.locator('#bExamples')).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await shot(page, 'workbench-1440x900');
  expect(errors).toEqual([]);
});

test('without WebGL2 the parts and pins are a plain list that still works', async ({ page }) => {
  const errors = await install(page);
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind: string, ...rest: unknown[]) {
      if (kind === 'webgl2' && (this as HTMLCanvasElement).id === 'hudCanvas') return null;
      return (real as any).call(this, kind, ...rest);
    } as any;
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=6&resume=0');
  await appReady(page);
  await expect.poll(async () => (await hud(page)).fallback).toBe('webgl2-unavailable');
  await expect(page.locator('#hudNotice')).toContainText('WebGL2 is not available');
  await expect(page.locator('#hudIndex .hud-parts button')).toHaveCount(10);
  await expect(page.locator('#hudIndex [data-pin]')).toHaveCount(30);
  await page.locator('#hudIndex .hud-parts button', { hasText: 'RF shield' }).click();
  await expect(page.locator('#hudCardTitle')).toHaveText('RF shield');
  await page.locator('#hudBoard').selectOption('pico');
  await expect(page.locator('#hudIndex [data-pin]')).toHaveCount(40);
  await page.locator('#hudIndex [data-pin="GP26"]').click();
  await expect(page.locator('#hudCard')).toContainText('ADC0');
  await shot(page, 'boards-fallback-1440x900');
  expect(errors).toEqual([]);
});

test('a lost WebGL context pauses the view and comes back drawn', async ({ page }) => {
  const errors = await install(page);
  await page.goto('/?ui=6&resume=0');
  await boardReady(page);
  await page.evaluate(() => {
    const gl = (document.getElementById('hudCanvas') as HTMLCanvasElement).getContext('webgl2')!;
    (window as any).__lose = gl.getExtension('WEBGL_lose_context');
    (window as any).__lose.loseContext();
  });
  await expect.poll(async () => (await hud(page)).stats.lost).toBe(true);
  await expect(page.locator('#hudNotice')).toContainText('paused');
  await page.evaluate(() => (window as any).__lose.restoreContext());
  await expect.poll(async () => (await hud(page)).stats.lost, { timeout: 15_000 }).toBe(false);
  await expect(page.locator('#hudNotice')).toBeHidden();
  await expect.poll(async () => (await page.evaluate(() => (window as unknown as Hud).HudExplorer.sample())).filled).toBeGreaterThan(50);
  expect(errors.filter((e) => !/context lost|CONTEXT_LOST/i.test(e))).toEqual([]);
});

test('the reflection-map path draws a board too (forced with ?gl3d=hw)', async ({ page }) => {
  const errors = await install(page);
  await page.goto('/?ui=6&resume=0&gl3d=hw');
  await boardReady(page);
  const state = await hud(page);
  expect(state.softGL).toBe(false);
  expect(state.hasEnv).toBe(true);
  const sample = await page.evaluate(() => (window as unknown as Hud).HudExplorer.sample());
  expect(sample.filled).toBeGreaterThan(sample.total * 0.04);
  expect(sample.filled).toBeLessThan(sample.total * 0.9);
  await shot(page, 'boards-esp32-pmrem-1280x720');
  expect(errors).toEqual([]);
});

test('switching boards many times does not grow GPU resources', async ({ page }) => {
  const errors = await install(page);
  await page.goto('/?ui=6&resume=0');
  await boardReady(page);
  const read = async () => { await page.waitForTimeout(250); const s = (await hud(page)).stats; return { g: s.geometries, t: s.textures }; };
  const flip = async () => { for (const id of ['pico', 'esp32']) { await page.evaluate((b) => (window as unknown as Hud).HudShell.setBoard(b), id); await page.waitForTimeout(120); } };
  const listeners = () => page.evaluate(() => (window as unknown as Hud).LabStateBridge.stats().listeners);
  await flip();
  const first = await read(), heard = await listeners();
  for (let i = 0; i < 8; i++) await flip();
  const last = await read();
  expect(last).toEqual(first);
  expect(await listeners()).toBe(heard);      // no subscription is added per switch
  expect(errors).toEqual([]);
});

test('frame rate and frame time, measured', async ({ page }, info) => {
  await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=6&resume=0');
  await boardReady(page);
  const a = (await hud(page)).stats;
  const t0 = Date.now();
  await page.waitForTimeout(3000);
  const b = (await hud(page)).stats;
  const fps = (b.frames - a.frames) / ((Date.now() - t0) / 1000);
  const long = await page.evaluate(() => new Promise<number>((res) => {
    let worst = 0;
    const po = new PerformanceObserver((list) => { for (const e of list.getEntries()) worst = Math.max(worst, e.duration); });
    try { po.observe({ entryTypes: ['longtask'] }); } catch (e) { res(-1); return; }
    setTimeout(() => { po.disconnect(); res(worst); }, 2500);
  }));
  const report = { renderer: (await hud(page)).softGL ? 'software GL (headless)' : 'GPU', fps: Math.round(fps * 10) / 10, frameMs: Math.round(b.ms * 10) / 10, drawCalls: b.calls, triangles: b.triangles, worstLongTaskMs: long };
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.writeFileSync(path.join(SHOTS, 'performance.json'), JSON.stringify(report, null, 2));
  await info.attach('performance', { body: JSON.stringify(report), contentType: 'application/json' });
  console.log('HUD performance: ' + JSON.stringify(report));
  // A shared CI runner renders in software on two cores, so there it only has to keep drawing. The number is still recorded.
  expect(fps).toBeGreaterThan(process.env.CI ? 5 : 20);
  expect(b.calls).toBeLessThan(60);
});

for (const vp of [{ name: 'desktop', w: 1440, h: 900 }, { name: 'laptop', w: 1280, h: 720 }, { name: 'wide', w: 1920, h: 1080 }, { name: 'tablet', w: 1024, h: 768 }, { name: 'phone', w: 390, h: 844 }]) {
  test(`${vp.name} ${vp.w}x${vp.h}: nothing in the HUD overlaps or leaves the screen`, async ({ page }) => {
    const errors = await install(page);
    await page.setViewportSize({ width: vp.w, height: vp.h });
    await page.goto('/?ui=6&resume=0');
    await boardReady(page);
    await page.locator('#hudIndex [data-pin]').first().click();
    await expect(page.locator('#hudCard')).toBeVisible();
    await page.locator('#hudXray').click();
    await page.waitForTimeout(700);
    const layout = await page.evaluate(() => {
      const rect = (el: Element) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
      const vis = (el: Element) => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
      const hit = (a: any, b: any) => a.l < b.r - 1 && a.r > b.l + 1 && a.t < b.b - 1 && a.b > b.t + 1;
      // The trace along the bar's lower edge is a drawn line, not a control: its strip runs under the tabs by design.
      // What it must not do is cross a tab's own box, which is checked on its own below.
      const bar = Array.from(document.querySelectorAll('#hudBar > *:not(#hudTrace)')).filter(vis).map((el) => ({ id: el.id || el.className, ...rect(el) }));
      const via = document.querySelector('#hudTrace circle')!, tab = document.querySelector('#hudModes a[aria-current="page"]')!;
      const traceOnTab = getComputedStyle(via).display !== 'none' && via.getBoundingClientRect().top < tab.getBoundingClientRect().bottom - 1;
      const panels = Array.from(document.querySelectorAll('#hudBoards .hud-panel')).filter(vis).map((el) => ({ id: el.id || el.className, ...rect(el) }));
      const overlaps: string[] = [];
      for (const set of [bar, panels]) for (let i = 0; i < set.length; i++) for (let j = i + 1; j < set.length; j++) if (hit(set[i], set[j])) overlaps.push(set[i].id + ' x ' + set[j].id);
      const barBox = rect(document.getElementById('hudBar')!);
      const offBar = bar.filter((b) => b.l < -1 || b.r > innerWidth + 1 || b.t < barBox.t - 1 || b.b > barBox.b + 1).map((b) => b.id);
      // No control is squeezed until its text is cut off.
      const clipped = Array.from(document.querySelectorAll('#hudBar button, #hudBar #hudBadge, #hudBar select')).filter(vis)
        .filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.id);
      const offPanels = panels.filter((p) => p.l < -1 || p.r > innerWidth + 1).map((p) => p.id);
      const underBar = panels.filter((p) => p.t < barBox.b - 1 && document.getElementById('hudBoards')!.scrollTop === 0).map((p) => p.id);
      const canvas = document.getElementById('hudCanvas')!.getBoundingClientRect();
      return { overlaps, offBar, clipped, offPanels, underBar, traceOnTab, scrollX: document.documentElement.scrollWidth > innerWidth + 1, canvasShare: (canvas.width * canvas.height) / (innerWidth * innerHeight) };
    });
    await shot(page, `responsive-${vp.name}-${vp.w}x${vp.h}`);
    expect(layout.overlaps).toEqual([]);
    expect(layout.traceOnTab, 'the trace stays under the tab, never across it').toBe(false);
    expect(layout.offBar).toEqual([]);
    expect(layout.clipped).toEqual([]);
    expect(layout.offPanels).toEqual([]);
    expect(layout.underBar).toEqual([]);
    expect(layout.scrollX).toBe(false);
    if (vp.name === 'desktop') expect(layout.canvasShare).toBeGreaterThanOrEqual(0.75);
    expect(errors).toEqual([]);
  });
}

for (const mode of ['boards', 'workbench']) {
  for (const theme of ['dark', 'light']) {
    test(`axe: no critical or serious violations in ${mode}, ${theme}`, async ({ page }) => {
      await install(page);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.addInitScript((t) => { try { localStorage.setItem('esp32lab.theme', t); } catch (e) { /* private mode */ } }, theme);
      await page.goto(`/?ui=6&ex=blink&resume=0#${mode}`);
      if (mode === 'boards') { await boardReady(page); await page.locator('.hud-callout').first().click(); await expect(page.locator('#hudCard')).toBeVisible(); }
      else await appReady(page);
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
      const results = await new AxeBuilder({ page }).analyze();
      const bad = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
        .map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 4).map((n) => n.target.join(' ')) }));
      expect(bad).toEqual([]);
    });
  }
}
