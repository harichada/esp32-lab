// Every ESP32 example must list and open. A missing factory used to leave
// the "Start a circuit" dialog up, and keylock threw when the keypad artwork
// had not loaded yet.
import { test, expect, type Page } from '@playwright/test';

const ADDONS = ['sensorsjs', 'displaysjs', 'ic_555blink', 'ic_595chaser', 'act_motion', 'b_power'];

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

async function loadedExample(page: Page) {
  return page.evaluate(() => {
    const app = (window as unknown as { app?: { proj?: { example?: string } } }).app;
    return app && app.proj && app.proj.example ? app.proj.example : '';
  });
}

async function opensWithoutDialog(page: Page, id: string, ui: string) {
  const query = ui ? '/?ui=' + ui + '&ex=' + encodeURIComponent(id) + '&resume=0' : '/?ex=' + encodeURIComponent(id) + '&resume=0';
  await page.goto(query);
  await ready(page);
  await expect.poll(() => loadedExample(page), { timeout: 20_000 }).toBe(id);
  await expect(page.getByRole('heading', { name: 'Start a circuit' })).toBeHidden();
}

test('all 44 ESP32 examples load in classic with no start dialog', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?resume=0');
  await ready(page);
  await page.locator('#boardHome [data-board="esp32"]').click();
  const ids = await page.locator('#boardGallery [data-ex]').evaluateAll((els) => els.map((el) => el.getAttribute('data-ex') || '').filter(Boolean));
  expect(ids).toHaveLength(44);
  for (const id of ADDONS) expect(ids).toContain(id);
  expect(ids).toContain('keylock');
  for (const id of ADDONS) await expect(page.locator('#selExample option[value="' + id + '"]')).toHaveCount(1);
  const starters = await page.locator('#boardHome .board-actions').boundingBox();
  const first = await page.locator('#boardGallery [data-ex="blank"]').boundingBox();
  expect(first!.y).toBeGreaterThan(starters!.y);
  for (const id of ids) await opensWithoutDialog(page, id, '');
  expect(errors).toEqual([]);
});

test('the workbench lists those 44 examples after the pick and loads them', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?ui=2&resume=0');
  await ready(page);
  await page.locator('#ui2Start [data-board="esp32"]').click();
  await expect.poll(() => page.locator('#ui2StartGallery [data-ex]').count()).toBe(44);
  for (const id of ADDONS) await expect(page.locator('#ui2StartGallery [data-ex="' + id + '"]')).toHaveCount(1);
  await expect(page.locator('#ui2StartGallery [data-ex="keylock"]')).toHaveCount(1);
  const starter = await page.locator('#ui2Start [data-go="guide"]').boundingBox();
  const tile = await page.locator('#ui2StartGallery [data-ex="blink"]').boundingBox();
  expect(tile!.y).toBeGreaterThan(starter!.y + starter!.height - 1);
  const ids = await page.locator('#ui2StartGallery [data-ex]').evaluateAll((els) => els.map((el) => el.getAttribute('data-ex') || '').filter(Boolean));
  for (const id of ids) await opensWithoutDialog(page, id, '2');
  expect(errors).toEqual([]);
});
