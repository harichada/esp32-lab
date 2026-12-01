// Collapsing the parts library must leave the canvas on screen.
// Night Bench (?ui=4) and classic share the grid; Workbench and Studio Dark place the canvas themselves.
import { test, expect, type Page } from '@playwright/test';

async function install(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    if (host === '127.0.0.1' || host === 'localhost') return route.fallback();
    return route.abort();
  });
  await page.route('**/auth/session', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ signed_in: false, providers: { google: true, github: true }, csrf: '', display_name: '' }),
  }));
  await page.route('**/api/**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '{"ok":true}',
  }));
  return errors;
}

async function ready(page: Page) {
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { app?: { cmd?: unknown } }).app?.cmd)).toBe(true);
}

async function canvas(page: Page) {
  return page.evaluate(() => {
    const box = (el: Element | null) => {
      if (!el) return { w: 0, h: 0 };
      const b = el.getBoundingClientRect();
      return { w: b.width, h: b.height };
    };
    const stage = document.getElementById('stage');
    const part = document.querySelector('#lParts > *');
    const wire = document.querySelector('#lWires .wire');
    const pal = document.getElementById('palette');
    return {
      stage: box(stage),
      part: box(part),
      wire: box(wire),
      parts: document.querySelectorAll('#lParts > *').length,
      wires: document.querySelectorAll('#lWires .wire').length,
      palette: box(pal),
      collapsed: document.body.classList.contains('c-palette'),
    };
  });
}

test('desktop Night Bench collapse keeps the board and wires, then restores the parts panel', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=4&ex=blink&resume=0');
  await ready(page);
  const open = await canvas(page);
  expect(open.stage.w).toBeGreaterThan(400);
  expect(open.stage.h).toBeGreaterThan(200);
  expect(open.parts).toBeGreaterThan(0);
  expect(open.wires).toBeGreaterThan(0);
  expect(open.part.w).toBeGreaterThan(0);
  expect(open.wire.w).toBeGreaterThan(0);
  expect(open.palette.w).toBeGreaterThan(120);

  await page.locator('[data-collapse="palette"]').click();
  await expect.poll(() => page.evaluate(() => document.body.classList.contains('c-palette'))).toBe(true);
  const shut = await canvas(page);
  expect(shut.stage.w).toBeGreaterThan(open.stage.w + 120);
  expect(shut.stage.h).toBeGreaterThan(200);
  expect(shut.parts).toBe(open.parts);
  expect(shut.wires).toBe(open.wires);
  expect(shut.part.w).toBeGreaterThan(0);
  expect(shut.wire.w).toBeGreaterThan(0);
  expect(shut.palette.w).toBe(0);
  expect(await page.evaluate(() => localStorage.getItem('esp32lab.ui.c-palette'))).toBe('true');

  await page.reload();
  await ready(page);
  await expect.poll(() => page.evaluate(() => document.body.classList.contains('c-palette'))).toBe(true);
  const kept = await canvas(page);
  expect(kept.stage.w).toBeGreaterThan(open.stage.w + 120);
  expect(kept.wire.w).toBeGreaterThan(0);

  await page.locator('[data-reopen="palette"]').click();
  await expect(page.locator('#palette')).toBeVisible();
  const back = await canvas(page);
  expect(back.collapsed).toBe(false);
  expect(back.palette.w).toBeGreaterThan(120);
  expect(Math.abs(back.stage.w - open.stage.w)).toBeLessThan(8);
  expect(back.wire.w).toBeGreaterThan(0);
  expect(await page.evaluate(() => localStorage.getItem('esp32lab.ui.c-palette'))).toBe('false');
  expect(errors).toEqual([]);
});

test('phone Night Bench parts sheet and chips close leave the canvas up', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?ui=4&ex=blink&resume=0');
  await ready(page);
  await expect(page.locator('#mParts')).toBeVisible();
  const before = await canvas(page);
  expect(before.stage.w).toBeGreaterThan(300);
  expect(before.stage.h).toBeGreaterThan(400);
  expect(before.wires).toBeGreaterThan(0);
  expect(before.part.w).toBeGreaterThan(0);

  await page.locator('#mParts').click();
  await expect.poll(() => page.evaluate(() => document.body.getAttribute('data-msheet'))).toBe('parts');
  await expect(page.locator('#palette')).toBeVisible();
  await page.locator('#palette .m-chip').nth(1).click();
  await expect(page.locator('#palette .m-chip.on')).toHaveCount(1);

  await page.locator('#palette .m-x').click();
  await expect.poll(() => page.evaluate(() => document.body.getAttribute('data-msheet') || '')).toBe('');
  const closed = await canvas(page);
  expect(closed.stage.w).toBeGreaterThan(300);
  expect(closed.stage.h).toBeGreaterThan(400);
  expect(closed.parts).toBe(before.parts);
  expect(closed.wires).toBe(before.wires);
  expect(closed.part.w).toBeGreaterThan(0);
  expect(closed.wire.w).toBeGreaterThan(0);
  await expect(page.locator('#palette')).toBeHidden();

  await page.locator('#mParts').click();
  await expect(page.locator('#palette')).toBeVisible();
  const reopened = await canvas(page);
  expect(reopened.stage.w).toBeGreaterThan(300);
  expect(reopened.palette.w).toBeGreaterThan(300);
  expect(errors).toEqual([]);
});

test('classic desktop shares the fix and still restores the parts panel', async ({ page }) => {
  await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=0&ex=blink&resume=0');
  await ready(page);
  const open = await canvas(page);
  expect(open.stage.w).toBeGreaterThan(400);
  await page.locator('[data-collapse="palette"]').click();
  const shut = await canvas(page);
  expect(shut.collapsed).toBe(true);
  expect(shut.stage.w).toBeGreaterThan(open.stage.w + 120);
  expect(shut.wire.w).toBeGreaterThan(0);
  expect(shut.part.w).toBeGreaterThan(0);
  await page.locator('[data-reopen="palette"]').click();
  const back = await canvas(page);
  expect(back.collapsed).toBe(false);
  expect(back.palette.w).toBeGreaterThan(120);
  expect(Math.abs(back.stage.w - open.stage.w)).toBeLessThan(8);
});
