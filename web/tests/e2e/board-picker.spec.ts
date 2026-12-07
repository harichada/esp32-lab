// All boards remain on Home; the selection narrows the examples.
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

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
}

test('classic welcome: pick each board and see only its examples', async ({ page }) => {
  const errors = await install(page);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
    await page.goto('/?resume=0');
    await ready(page);
    const home = page.locator('#boardHome');
    await expect(home.locator('[data-board="esp32"]')).toBeVisible();
    await expect(home.locator('[data-board="pico"]')).toBeVisible();
    await expect(home.locator('[data-board="esp32"]')).toContainText('42');
    await expect(home.locator('[data-board="pico"]')).toContainText('3 examples');
    const card = await home.locator('[data-board="esp32"]').boundingBox();
    expect(card!.height).toBeGreaterThanOrEqual(44);
    await noOverflow(page);
    await home.locator('[data-board="esp32"]').click();
    await expect(home.locator('#boardGallery [data-ex="blink"]')).toBeVisible();
    await expect(home.locator('[data-ex="pico-blink"]')).toHaveCount(0);
    await home.locator('[data-change]').click();
    await home.locator('[data-board="pico"]').click();
    await expect(home.locator('#boardGallery [data-ex="pico-blink"]')).toBeVisible();
    await expect(home.locator('#boardGallery [data-ex="pico-button"]')).toBeVisible();
    await expect(home.locator('#boardGallery [data-ex="pico-pot"]')).toBeVisible();
    await expect(home.locator('[data-ex="blink"]')).toHaveCount(0);
    await noOverflow(page);
    await page.evaluate(() => localStorage.removeItem('esp32lab.board'));
  }
  expect(errors).toEqual([]);
});

test('Studio Dark welcome: pick each board, including at 390 and 360', async ({ page }) => {
  const errors = await install(page);
  for (const width of [1280, 390, 360]) {
    await page.setViewportSize({ width, height: width === 1280 ? 800 : width === 360 ? 740 : 844 });
    await page.goto('/?ui=3&resume=0');
    await ready(page);
    const home = page.locator('#ui3home');
    await expect(home).toBeVisible();
    if (width <= 390) {
      const classic = home.locator('#ui3Classic');
      await expect(classic).toBeVisible();
      expect((await classic.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.getElementById('ui3home')!.firstElementChild!.id)).toBe('ui3Classic');
    }
    await expect(home.locator('#ui3Pick [data-board="esp32"]')).toBeVisible();
    await expect(home.locator('#ui3Pick [data-board="pico"]')).toBeVisible();
    await expect(home.locator('#ui3Pick [data-board="esp32"]')).toContainText('42');
    await expect(home.locator('#ui3Pick [data-board="pico"]')).toContainText('3 examples');
    await noOverflow(page);
    await home.locator('#ui3Pick [data-board="esp32"]').click();
    await expect(home.locator('#ui3StartTour')).toBeVisible();
    await expect(home.locator('#ui3Gallery [data-ex="blink"]')).toBeVisible();
    await expect(home.locator('#ui3Gallery [data-ex="pico-blink"]')).toHaveCount(0);
    await expect(home.locator('#ui3Legal')).toContainText('Simulator for ESP32');
    if (width < 800) {
      const vh = await page.evaluate(() => window.innerHeight);
      await expect.poll(() => home.locator('#ui3Gallery [data-ex="blink"]').evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThan(0);
      await expect.poll(() => home.locator('#ui3Gallery [data-ex="blink"]').evaluate((el) => el.getBoundingClientRect().top)).toBeLessThan(vh);
    }
    await home.locator('#ui3Change').click();
    await home.locator('#ui3Pick [data-board="pico"]').click();
    await expect(home.locator('#ui3StartPico')).toBeVisible();
    await expect(home.locator('#ui3Legal')).toContainText('Raspberry Pi Pico');
    await expect(home.locator('#ui3Legal')).not.toContainText('Simulator for ESP32');
    await expect(page.locator('#ui3MoreLegal')).toContainText('Raspberry Pi Pico');
    await expect(home.locator('#ui3StartTour')).toBeHidden();
    await expect(home.locator('#ui3Gallery [data-ex="pico-blink"]')).toBeVisible();
    await expect(home.locator('#ui3Gallery [data-ex="pico-button"]')).toBeVisible();
    await expect(home.locator('#ui3Gallery [data-ex="pico-pot"]')).toBeVisible();
    await expect(home.locator('#ui3Gallery [data-ex="blink"]')).toHaveCount(0);
    await noOverflow(page);
    await page.evaluate(() => localStorage.removeItem('esp32lab.board'));
  }
  expect(errors).toEqual([]);
});

test('the workbench start cards count examples after the registries load', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?ui=2&resume=0');
  await ready(page);
  const start = page.locator('#ui2Start');
  await expect(start.locator('[data-board="esp32"]')).toContainText('42');
  await expect(start.locator('[data-board="pico"]')).toContainText('3 examples');
  expect(errors).toEqual([]);
});

for (const ui of [0, 2, 3]) {
  test(`Home retains the full catalog and starts the actual Pico W variant in interface ${ui}`, async ({ page }) => {
    const errors = await install(page);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`/?ui=${ui}&board=esp32&resume=0`);
    await ready(page);
    const home = page.locator(ui === 2 ? '#ui2Start' : ui === 3 ? '#ui3Pick' : '#boardHome');
    await expect(home).toBeVisible();
    await expect(home.locator('[data-catalog-id]')).toHaveCount(3);
    await expect(home.locator('[data-board="esp32"]')).toBeVisible();
    await expect(home.locator('[data-board="pico"]')).toBeVisible();
    await expect(home.locator('[data-blank="picow"]')).toContainText('radio is not emulated');
    await home.locator('[data-blank="picow"]').click();
    await expect(home).toBeHidden();
    await expect.poll(() => page.evaluate(() => {
      const app = (window as Window & {
        app: { proj: { mode: string; parts: { type: string; props: { variant?: string } }[] } };
      }).app;
      return {
        mode: app.proj.mode,
        boards: app.proj.parts.filter(p => p.type === 'pico').map(p => p.props.variant),
        esp32: app.proj.parts.some(p => p.type === 'esp32'),
      };
    })).toEqual({ mode: 'js', boards: ['picow'], esp32: false });
    await noOverflow(page);
    expect(errors).toEqual([]);
  });
}

test('the run-as label names the open board and switches back', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?ui=3&resume=0');
  await ready(page);
  await page.locator('#ui3Pick [data-board="pico"]').click();
  await page.locator('#ui3Gallery [data-ex="pico-blink"]').click();
  await expect(page.locator('#ui3Mode')).toHaveValue('js');
  await expect(page.locator('#ui3Mode option[value="qemu"]')).toHaveText('Arduino C++ (Pico)');
  await expect(page.locator('#selMode option[value="qemu"]')).toHaveText('Arduino C++ (Pico)');
  await page.evaluate(() => (window as unknown as { app: { cmd: { loadExample: (k: string) => Promise<unknown> } } }).app.cmd.loadExample('blink'));
  await expect(page.locator('#ui3Mode')).toHaveValue('qemu');
  await expect(page.locator('#ui3Mode option[value="qemu"]')).toHaveText('Arduino C++ (ESP32)');
  await expect(page.locator('#selMode option[value="qemu"]')).toHaveText('Arduino C++ (ESP32)');
  await page.goto('/?resume=0');
  await ready(page);
  await page.evaluate(() => localStorage.removeItem('esp32lab.board'));
  await page.goto('/?resume=0');
  await ready(page);
  await page.locator('#boardHome [data-board="pico"]').click();
  await page.locator('#boardGallery [data-ex="pico-blink"]').click();
  await expect(page.locator('#selMode')).toHaveValue('js');
  await expect(page.locator('#selMode option[value="qemu"]')).toHaveText('Arduino C++ (Pico)');
  expect(errors).toEqual([]);
});

test('?board=pico opens the Pico examples and the choice is remembered', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?board=pico&resume=0');
  await ready(page);
  await expect(page.locator('#boardHome [data-board="pico"]')).toBeVisible();
  await expect(page.locator('#boardHome [data-blank="picow"]')).toBeVisible();
  await expect(page.locator('#boardGallery [data-ex="pico-blink"]')).toBeVisible();
  await expect(page.locator('#boardGallery [data-ex="blink"]')).toHaveCount(0);
  await page.evaluate(() => localStorage.setItem('esp32lab.board', 'esp32'));
  await page.goto('/?resume=0');
  await ready(page);
  await expect(page.locator('#boardGallery [data-ex="blink"]')).toBeVisible();
  await expect(page.locator('#boardGallery [data-ex="pico-blink"]')).toHaveCount(0);
  await page.locator('#boardHome [data-change]').click();
  await page.locator('#boardHome [data-board="pico"]').click();
  await page.goto('/?resume=0');
  await ready(page);
  await expect(page.locator('#boardGallery [data-ex="pico-blink"]')).toBeVisible();
  await expect(page.locator('#boardHome [data-board="esp32"]')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Change board drops ?board= so the next card is the one that stays', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?board=esp32&resume=0');
  await ready(page);
  await expect(page.locator('#boardGallery [data-ex="blink"]')).toBeVisible();
  await page.locator('#boardHome [data-change]').click();
  expect(new URL(page.url()).searchParams.has('board')).toBe(false);
  await page.locator('#boardHome [data-board="pico"]').click();
  expect(new URL(page.url()).searchParams.has('board')).toBe(false);
  await expect(page.locator('#boardGallery [data-ex="pico-blink"]')).toBeVisible();
  await expect(page.locator('#boardGallery [data-ex="blink"]')).toHaveCount(0);

  await page.goto('/?ui=3&board=pico&resume=0');
  await ready(page);
  await expect(page.locator('#ui3Gallery [data-ex="pico-blink"]')).toBeVisible();
  await page.locator('#ui3Change').click();
  expect(new URL(page.url()).searchParams.has('board')).toBe(false);
  await page.locator('#ui3Pick [data-board="esp32"]').click();
  expect(new URL(page.url()).searchParams.has('board')).toBe(false);
  await expect(page.locator('#ui3Gallery [data-ex="blink"]')).toBeVisible();
  await expect(page.locator('#ui3Gallery [data-ex="pico-blink"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the Pico kill switch hides the Pico card and keeps the ESP32 start', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?pico=0&resume=0');
  await ready(page);
  await expect(page.locator('#boardHome [data-board="esp32"]')).toBeVisible();
  await expect(page.locator('[data-board="pico"]')).toHaveCount(0);
  await expect(page.locator('[data-blank="picow"]')).toHaveCount(0);
  await page.locator('#boardHome [data-ex="blink"]').first().click();
  await expect.poll(() => page.evaluate(() => {
    const app = (window as unknown as { app?: { proj?: { example?: string } } }).app;
    return app && app.proj ? app.proj.example : '';
  })).toBe('blink');
  await expect(page.locator('.pitem[data-type="pico"]')).toHaveCount(0);
  const loaded = await page.evaluate(() => (window as unknown as { PicoBoards?: unknown }).PicoBoards == null);
  expect(loaded).toBe(true);
  await page.goto('/?pico=0&ui=3&resume=0');
  await ready(page);
  await expect(page.locator('#ui3StartTour')).toBeVisible();
  await expect(page.locator('#ui3Pick')).toBeVisible();
  await expect(page.locator('[data-board="pico"]')).toHaveCount(0);
  await expect(page.locator('#ui3Gallery')).toContainText('Blink');
  await noOverflow(page);
  expect(errors).toEqual([]);
});
