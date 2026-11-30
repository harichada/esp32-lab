// Places a Raspberry Pi Pico, runs Pico Blink, and watches the onboard LED.
// The static server has no SIM_PICO meta, so the flag is the query string.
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

test('the Pico board stays out of the page when the flag is off', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?ex=blink&resume=0');
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { app?: { cmd?: unknown } }).app?.cmd)).toBe(true);
  const off = await page.evaluate(() => {
    const w = window as unknown as { PicoBoards?: unknown; Examples?: { LIST?: string[][] } };
    const keys = (w.Examples && w.Examples.LIST || []).map((row) => row[0]);
    return { loaded: w.PicoBoards != null, keys };
  });
  expect(off.loaded).toBe(false);
  expect(off.keys).not.toContain('pico-blink');
  await expect(page.locator('.pitem[data-type="pico"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Pico Blink places a Pico and the GP25 LED turns on and off', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?pico=1&ex=pico-blink&resume=0');
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { app?: { cmd?: unknown } }).app?.cmd)).toBe(true);
  await expect.poll(() => page.evaluate(() => {
    const app = (window as unknown as { app?: { proj?: { board?: string; mode?: string; parts?: { type: string }[] } } }).app;
    const types = (app && app.proj && app.proj.parts || []).map((p) => p.type);
    return !!(app && app.proj && app.proj.board === 'pico' && app.proj.mode === 'js' && types.includes('pico') && types.includes('breadboard'));
  })).toBe(true);
  const tile = page.locator('.pitem[data-type="pico"]');
  await tile.scrollIntoViewIfNeeded();
  await expect(tile).toBeVisible();
  const led = page.locator('#stage g[data-id="pico"] .pico-led');
  await expect(led).toHaveAttribute('data-on', '0');
  await page.locator('#bRun').click();
  await expect.poll(() => page.evaluate(() => {
    const app = (window as unknown as { app?: { run?: { kind?: string } } }).app;
    return app && app.run ? app.run.kind : '';
  })).toBe('js');
  const seen = new Set<string>();
  await expect.poll(async () => {
    const on = await led.getAttribute('data-on');
    if (on) seen.add(on);
    return [...seen].sort().join('');
  }, { timeout: 12_000 }).toBe('01');
  expect(errors).toEqual([]);
});

test('Studio Dark lists the Pico and can start a blank Pico project', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?ui=3&pico=1&ex=pico-blink&resume=0');
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { app?: { proj?: { board?: string } } }).app?.proj)).toBe(true);
  await expect(page.locator('html')).toHaveAttribute('data-ui', '3');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('body')).toHaveClass(/viewsch/);
  await expect(page.locator('#schLayTidy')).toHaveAttribute('aria-pressed', 'true');
  const tile = page.locator('.pitem[data-type="pico"]');
  await tile.scrollIntoViewIfNeeded();
  await expect(tile).toBeVisible();
  await expect(tile).toHaveAttribute('data-cat', 'Starter');
  await page.locator('#ui3Name').click();
  await page.locator('.ui3-menu').getByRole('menuitem', { name: 'New' }).click();
  const choice = page.locator('#newBlankDlg [data-k="pico"]');
  await expect(choice).toBeVisible();
  await choice.click();
  await expect.poll(() => page.evaluate(() => {
    const app = (window as unknown as { app?: { proj?: { board?: string; mode?: string; name?: string; parts?: { type: string }[] } } }).app;
    const types = (app && app.proj && app.proj.parts || []).map((p) => p.type);
    return !!(app && app.proj && app.proj.board === 'pico' && app.proj.mode === 'js' && types.includes('pico') && app.proj.name === 'New Pico project');
  })).toBe(true);
  expect(errors).toEqual([]);
});

test('Studio Dark phone parts sheet lists the Pico', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?ui=3&pico=1&ex=pico-blink&resume=0');
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { app?: { proj?: { board?: string } } }).app?.proj)).toBe(true);
  await page.locator('#ui3tabs [data-phone="parts"]').click();
  const tile = page.locator('.pitem[data-type="pico"]');
  await expect(tile).toBeVisible();
  await expect(page.locator('body')).toHaveClass(/ui3-parts/);
  expect(errors).toEqual([]);
});
