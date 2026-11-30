// Missions panel. The static server adds no meta tag, so ?missions=1 is the switch.
// Wire it for me must build a circuit the mission accepts, and Run must pass.
import { test, expect, type Page } from '@playwright/test';

async function install(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    return host === '127.0.0.1' || host === 'localhost' ? route.fallback() : route.abort();
  });
  await page.route('**/api/**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '{"ok":true}',
  }));
  await page.routeWebSocket(/\/api\//, (ws) => { ws.onMessage(() => {}); });
  return errors;
}

async function ready(page: Page) {
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { app?: { cmd?: unknown } }).app?.cmd)).toBe(true);
}

async function openPanel(page: Page) {
  const button = page.locator('#bMissions:visible, #bMissionsFloat:visible, #ui3Mission:visible').first();
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.locator('#missionsPanel')).toBeVisible();
}

test('the panel stays out when the flag is off', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?ex=blink&resume=0');
  await ready(page);
  await expect(page.locator('#bMissions, #bMissionsFloat, #ui3Mission, #missionsPanel')).toHaveCount(0);
  const loaded = await page.evaluate(() => (window as unknown as { Missions?: unknown }).Missions != null);
  expect(loaded).toBe(false);
  expect(errors).toEqual([]);
});

test('each mission wires itself and Run passes', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = await install(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?missions=1&ex=blank&resume=0');
  await ready(page);
  await openPanel(page);
  const ids = await page.locator('#missionsList [data-mission]').evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-mission')));
  expect(ids).toEqual(['esp-blink', 'esp-button', 'esp-pot', 'esp-serial', 'esp-buzzer']);
  await page.locator('[data-missions-board="pico"]').click();
  const pico = await page.locator('#missionsList [data-mission]').evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-mission')));
  expect(pico).toEqual(['pico-blink', 'pico-button', 'pico-ldr']);
  const all = ['esp-blink', 'esp-button', 'esp-pot', 'esp-serial', 'esp-buzzer', ...pico];
  for (const id of all) {
    const board = String(id).startsWith('pico-') ? 'pico' : 'esp32';
    await page.locator(`[data-missions-board="${board}"]`).click();
    await page.locator(`[data-mission="${id}"]`).click();
    const codeBefore = await page.locator('#code').inputValue();
    await page.locator('#code').fill(codeBefore + '\n// still editable\n');
    for (let n = 0; n < 8; n++) {
      const wire = page.locator('#missionWire');
      if (await wire.isDisabled()) break;
      await wire.click();
    }
    await expect(page.locator('#missionWire')).toBeDisabled();
    const kept = await page.locator('#code').inputValue();
    expect(kept).toContain('// still editable');
    const seated = await page.evaluate(() => {
      const M = (window as unknown as { Missions: { holeProblems: (p: unknown) => string[]; assess: (p: unknown, id: string) => { done: boolean } } }).Missions;
      const app = (window as unknown as { app: { proj: { mission?: string } } }).app;
      return { holes: M.holeProblems(app.proj), done: M.assess(app.proj, app.proj.mission || '').done };
    });
    expect(seated.holes, id || '').toEqual([]);
    expect(seated.done, id || '').toBe(true);
    await page.locator('#missionRun').click();
    await expect(page.locator('#missionResult')).toHaveAttribute('data-state', 'pass', { timeout: 20_000 });
    await page.locator('#missionBack').click();
  }
  await expect(page.locator('#schLayTidy')).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

async function openClassic(page: Page) {
  const launch = page.locator('#bMissions');
  await expect(launch).toBeVisible();
  await expect(page.locator('#bMissionsFloat')).toBeHidden();
  const box = await launch.boundingBox();
  const viewport = page.viewportSize();
  expect(box && viewport).toBeTruthy();
  if (!box || !viewport) return launch;
  expect(box.height).toBeGreaterThanOrEqual(viewport.width <= 820 ? 44 : 28);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
  const header = await page.locator('header#top').boundingBox();
  if (header && header.height > 0) {
    const overlaps = box.y < header.y + header.height - 1 && box.y + box.height > header.y + 1;
    expect(overlaps).toBe(false);
  }
  await launch.click();
  await expect(page.locator('#missionsPanel')).toBeVisible();
  return launch;
}

function overlaps(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

async function openWorkbenchPhone(page: Page) {
  await expect(page.locator('html')).toHaveAttribute('data-ui', '2');
  await expect(page.locator('body')).toHaveClass(/\bm\b/);
  const coarse = await page.evaluate(() => navigator.maxTouchPoints > 0 && window.matchMedia('(pointer: coarse)').matches);
  expect(coarse).toBe(true);
  const tools = page.locator('.canvas-tools');
  await expect(tools).toBeHidden();
  expect(await tools.evaluate((el) => getComputedStyle(el).display)).toBe('none');
  const launch = page.locator('#bMissionsFloat');
  await expect(launch).toBeVisible();
  const box = await launch.boundingBox();
  const viewport = page.viewportSize();
  expect(box && viewport && viewport.width === 390 && viewport.height === 844).toBeTruthy();
  if (!box || !viewport) return;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
  for (const sel of ['#ui2top', '#ui2Phone', '#ui2Phone [data-a="run"]', '#ui2Fit']) {
    const other = await page.locator(sel).boundingBox();
    expect(other, sel).toBeTruthy();
    if (other) expect(overlaps(box, other), sel).toBe(false);
  }
  await launch.tap();
  await expect(page.locator('#missionsPanel')).toBeVisible();
}

async function resumeKeepsStepAndCode(page: Page, open: () => Promise<void> = () => openClassic(page)) {
  await open();
  await page.locator('[data-mission="esp-blink"]').click();
  await page.locator('#missionWire').click();
  await expect(page.locator('#missionsSteps [aria-current="step"]')).toBeVisible();
  const step = await page.locator('#missionsSteps [aria-current="step"]').getAttribute('data-step');
  const before = await page.evaluate(() => {
    const app = (window as unknown as { app: { proj: { parts: unknown[]; wires: unknown[] } } }).app;
    return { parts: app.proj.parts.length, wires: app.proj.wires.length };
  });
  expect(Number(step)).toBeGreaterThan(0);
  await page.locator('#missionsClose').click();
  await expect(page.locator('#missionsPanel')).toBeHidden();
  const marker = '// qa-edit';
  const phone = (page.viewportSize() || { width: 1440 }).width <= 820;
  if (phone) {
    const phoneCode = page.locator('#ui2Phone [data-a="code"]');
    if (await phoneCode.isVisible()) await phoneCode.tap();
    else {
      await page.locator('#mMenu').click();
      await page.locator('#mMore [data-d="code"]').click();
    }
  }
  const code = page.locator('#code');
  await expect(code).toBeVisible();
  const written = (await code.inputValue()) + '\n' + marker + '\n';
  await code.fill(written);
  if (phone) await page.locator('#dock .m-x').tap();
  await open();
  await expect(page.locator('#missionsBody')).toBeVisible();
  await expect(page.locator('#missionsList')).toBeHidden();
  await expect(page.locator('#missionsSteps [aria-current="step"]')).toHaveAttribute('data-step', step || '');
  await expect(page.locator('#code')).toHaveValue(written);
  const after = await page.evaluate(() => {
    const app = (window as unknown as { app: { proj: { parts: unknown[]; wires: unknown[]; code: string } } }).app;
    return { parts: app.proj.parts.length, wires: app.proj.wires.length, code: app.proj.code };
  });
  expect(after.parts).toBe(before.parts);
  expect(after.wires).toBe(before.wires);
  expect(after.code).toContain(marker);
  await page.locator('#missionBack').click();
  await page.locator('[data-mission="esp-blink"]').click();
  await expect(page.locator('#missionsSteps [aria-current="step"]')).toHaveAttribute('data-step', step || '');
  await expect(page.locator('#code')).toHaveValue(written);
}

test('classic at 1440 opens Missions from the canvas toolbar and keeps the step', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?missions=1&ex=blank&resume=0');
  await ready(page);
  await resumeKeepsStepAndCode(page);
  expect(errors).toEqual([]);
});

test.describe('classic workbench at phone width', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('toolbar is hidden and a tap opens Missions', async ({ page }) => {
    const errors = await install(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?ui=2&missions=1&ex=blank&resume=0');
    await ready(page);
    await resumeKeepsStepAndCode(page, () => openWorkbenchPhone(page));
    await page.locator('#missionsClose').tap();
    await expect(page.locator('#missionsPanel')).toBeHidden();
    await page.locator('#ui2Phone [data-a="more"]').tap();
    const item = page.locator('#ui2Pop [data-go="bMissionsFloat"]');
    await expect(item).toBeVisible();
    await item.tap();
    await expect(page.locator('#missionsPanel')).toBeVisible();
    await expect(page.locator('#missionsBody')).toBeVisible();
    const box = await page.locator('#missionsPanel').boundingBox();
    expect(box && box.width).toBeLessThanOrEqual(390);
    expect(errors).toEqual([]);
  });
});

test.describe('phone code close stays clear of More', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('a tap on the close X closes the sheet and More still opens', async ({ page }) => {
    const errors = await install(page);
    await page.setViewportSize({ width: 390, height: 844 });

    async function showStaging() {
      await page.evaluate(() => { document.documentElement.dataset.clEnv = 'staging'; });
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.getElementById('stageBanner')!).display)).toBe('flex');
    }
    async function boxesClear() {
      await expect.poll(() => page.locator('#dock').evaluate((el) => getComputedStyle(el).transform)).toBe('none');
      const hit = await page.evaluate(() => {
        const close = document.querySelector('#dock .m-x') as HTMLElement;
        const menu = document.getElementById('mMenu') as HTMLElement;
        const a = close.getBoundingClientRect();
        const b = menu.getBoundingClientRect();
        const overlaps = a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        const at = (x: number, y: number) => {
          const el = document.elementFromPoint(x, y);
          const button = el && el.closest ? el.closest('button') : null;
          return button ? (button.id || button.getAttribute('aria-label') || '') : '';
        };
        return {
          overlaps,
          close: at(a.left + a.width / 2, a.top + a.height / 2),
          menu: at(b.left + b.width / 2, b.top + b.height / 2),
        };
      });
      expect(hit.overlaps).toBe(false);
      expect(hit.close).toBe('Close');
      expect(hit.menu).toBe('mMenu');
    }

    await page.goto('/?ui=2&ex=blank&resume=0');
    await ready(page);
    await showStaging();
    await expect(page.locator('html')).toHaveAttribute('data-ui', '2');
    await expect(page.locator('body')).toHaveClass(/\bm\b/);
    await page.locator('#ui2Phone [data-a="code"]').tap();
    await expect(page.locator('body')).toHaveAttribute('data-msheet', 'dock');
    await expect(page.locator('.canvas-tools')).toBeHidden();
    await boxesClear();
    await page.locator('#dock .m-x').tap();
    await expect(page.locator('body')).toHaveAttribute('data-msheet', '');
    await page.locator('#mMenu').tap();
    await expect(page.locator('body')).toHaveAttribute('data-msheet', 'more');

    await page.goto('/?ex=blank&resume=0');
    await ready(page);
    await showStaging();
    await expect(page.locator('body')).toHaveClass(/\bm\b/);
    await page.locator('#mMenu').tap();
    await page.locator('#mMore [data-d="code"]').tap();
    await expect(page.locator('body')).toHaveAttribute('data-msheet', 'code');
    await boxesClear();
    await page.locator('#dock .m-x').tap();
    await expect(page.locator('body')).toHaveAttribute('data-msheet', '');
    await page.locator('#mMenu').tap();
    await expect(page.locator('#mMore')).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test('Studio Dark shows the panel at 390px and a guest cannot open the sensor', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?ui=3&missions=1&board=pico&resume=0&ex=pico-blink');
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-ui', '3');
  await openPanel(page);
  const box = await page.locator('#missionsPanel').boundingBox();
  expect(box && box.width).toBeLessThanOrEqual(390);
  const item = page.locator('#missionsList button').first();
  const itemBox = await item.boundingBox();
  expect(itemBox && itemBox.height).toBeGreaterThanOrEqual(44);
  const overflow = await page.evaluate(() => {
    const el = document.getElementById('missionsPanel');
    return el ? el.scrollWidth <= el.clientWidth + 1 : false;
  });
  expect(overflow).toBe(true);
  await page.locator('[data-mission="pico-blink"]').click();
  for (let n = 0; n < 8; n++) {
    const wire = page.locator('#missionWire');
    if (await wire.isDisabled()) break;
    await wire.click();
  }
  await expect(page.locator('#missionWire')).toBeDisabled();
  const action = await page.locator('#missionRun').boundingBox();
  expect(action && action.height).toBeGreaterThanOrEqual(44);
  await page.locator('#missionRun').click();
  await expect(page.locator('#missionResult')).toHaveAttribute('data-state', 'pass', { timeout: 20_000 });
  await page.locator('#missionBack').click();
  await page.evaluate(() => {
    const meta = document.createElement('meta');
    meta.name = 'guestparts';
    meta.content = 'esp32,breadboard,led,resistor,pushbutton,potentiometer,buzzer,ground,vcc33,vcc5,label,pico,key';
    document.head.appendChild(meta);
  });
  await page.addScriptTag({ url: '/js/guestparts.js?v=5' });
  await page.locator('#missionsClose').click();
  await openPanel(page);
  await expect(page.locator('#missionsBody')).toBeVisible();
  await page.locator('#missionBack').click();
  const locked = page.locator('[data-mission="pico-ldr"]');
  await expect(locked).toHaveAttribute('data-locked', '1');
  const before = await page.evaluate(() => ((window as unknown as { app: { proj: { parts: { type: string }[] } } }).app.proj.parts).map((p) => p.type));
  await locked.click();
  const after = await page.evaluate(() => ((window as unknown as { app: { proj: { parts: { type: string }[] } } }).app.proj.parts).map((p) => p.type));
  expect(after).toEqual(before);
  expect(after).not.toContain('ldr');
  await expect(page.locator('#schLayTidy')).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});
