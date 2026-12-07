// Board lessons and comparison; the removed quiz switch remains inert.
// The static server adds no meta tag, so the query flags are the switches.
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

async function fits(page: Page) {
  const box = await page.locator('#learnPanel').evaluate((el) => {
    const style = getComputedStyle(el);
    const color = style.backgroundColor;
    const parts = color.replace(/rgba?\(/, '').replace(')', '').split(',').map((s) => Number(s.trim()));
    const pick = el.querySelector('.learn-compare button[data-pick="pico"]');
    const panel = el.getBoundingClientRect();
    const button = pick ? pick.getBoundingClientRect() : null;
    return {
      overflow: el.scrollWidth - el.clientWidth,
      alpha: parts.length === 4 ? parts[3] : 1,
      inset: button ? panel.right - button.right : null,
    };
  });
  expect(box.overflow).toBeLessThanOrEqual(1);
  expect(box.alpha).toBe(1);
  if (box.inset != null) expect(box.inset).toBeGreaterThanOrEqual(8);
}

async function openLesson(page: Page, board: string) {
  await page.locator(`[data-learn="${board}"]`).first().click();
  const panel = page.locator('#learnPanel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('In short');
  await expect(panel.locator('h3', { hasText: 'Specifications' })).toBeVisible();
  await expect(panel.locator('.learn-svg')).toBeVisible();
  await expect(panel).toContainText('Pin guide');
  await expect(panel).toContainText('Common pitfalls');
  await expect(panel.locator('.learn-code')).toBeVisible();
  await expect(panel.locator('[data-ex]').first()).toBeVisible();
  await panel.locator('[data-group="power"]').click();
  await expect(panel.locator('.learn-spot.is-hot').first()).toBeVisible();
  await fits(page);
  await page.locator('#learnClose').click();
  await expect(panel).toBeHidden();
}

test('nothing loads when the flags are off', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?resume=0');
  await ready(page);
  const loaded = await page.evaluate(() => ({
    facts: !!(window as unknown as { BoardFacts?: unknown }).BoardFacts,
    lessons: !!document.querySelector('script[src*="lessons.js"]'),
    quiz: !!document.querySelector('script[src*="quiz.js"]'),
    compare: !!document.querySelector('script[src*="compare.js"]'),
    css: !!document.querySelector('link[href*="learn.css"]'),
  }));
  expect(loaded).toEqual({ facts: false, lessons: false, quiz: false, compare: false, css: false });
  await expect(page.getByText('Learn this board')).toHaveCount(0);
  await expect(page.locator('[data-quiz], [data-compare]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the removed quiz flag cannot load an activity or entry point', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?quiz=1&resume=0');
  await ready(page);
  await expect(page.locator('[data-quiz]')).toHaveCount(0);
  const onlyQuiz = await page.evaluate(() => ({
    lessons: !!(window as unknown as { Lessons?: unknown }).Lessons,
    quiz: !!(window as unknown as { Quiz?: unknown }).Quiz,
    compare: !!(window as unknown as { Compare?: unknown }).Compare,
  }));
  expect(onlyQuiz).toEqual({ lessons: false, quiz: false, compare: false });
  await expect(page.locator('script[src*="quiz.js"]')).toHaveCount(0);
  await expect(page.locator('[data-learn]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

async function walk(page: Page, where: string) {
  await expect(page.locator('[data-learn="esp32"]').first()).toBeVisible();
  await expect(page.locator('[data-learn="pico"]').first()).toBeVisible();
  await expect(page.locator('[data-compare="1"]').first()).toBeVisible();
  await openLesson(page, 'esp32');
  await openLesson(page, 'pico');
  await expect(page.locator('[data-quiz]')).toHaveCount(0);
  await page.locator('[data-compare="1"]').first().click();
  const panel = page.locator('#learnPanel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('Pick this when');
  for (const label of ['MCU', 'Cores', 'Clock', 'Flash', 'RAM', 'GPIO', 'ADC', 'PWM', 'Wireless', 'Logic level', 'Typical price']) {
    await expect(panel).toContainText(label);
  }
  await expect(panel.locator('[data-pick="esp32"]')).toBeVisible();
  await expect(panel.locator('[data-pick="pico"]')).toBeVisible();
  await fits(page);
  await panel.locator('[data-pick="pico"]').click();
  await expect(panel).toBeHidden();
  await expect(page.locator(`${where} [data-ex="pico-blink"]`).first()).toBeVisible();
  await page.locator(`${where} [data-ex="pico-blink"]`).first().click();
  await expect.poll(() => page.locator('#code').inputValue()).toContain('LED_PIN');
  const layout = await page.evaluate(() => {
    const proj = (window as unknown as { app?: { proj?: { schLayout?: string } } }).app?.proj;
    return proj && proj.schLayout ? proj.schLayout : '';
  });
  expect(layout === '' || layout === 'tidy').toBe(true);
}

test('lessons and comparison work on the original home without quiz', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?lessons=1&quiz=1&compare=1&resume=0');
  await ready(page);
  await walk(page, '#boardHome');
  expect(errors).toEqual([]);
});

test('Examples opens the selected board map and its hardware labels work by keyboard and pointer', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=0&lessons=1&resume=0');
  await page.locator('#boardHome [data-browse-examples]').last().click();
  const menu = page.locator('#examplesDialog'), panel = page.locator('#learnPanel');
  for (const [board, name, note] of [['esp32', 'CP2102', 'USB-to-serial bridge'], ['pico', 'RP2040', 'dual-core microcontroller']]) {
    await menu.locator(`[data-board-tab="${board}"]`).click();
    const guide = menu.getByRole('button', { name: 'Learn this board', exact: true });
    await expect(guide).toHaveAttribute('data-learn', board);
    await guide.press('Enter');
    const map = panel.locator('.learn-plate'), caption = panel.locator('figcaption');
    await expect(map).toHaveAttribute('data-map', board);
    const image = map.locator('image');
    await expect(image).toHaveAttribute('href', new RegExp(board + '-top\\.webp'));
    const endpointsOnHardware = await image.evaluate(async (node: SVGImageElement) => {
      const img = new Image(); img.src = node.href.baseVal; await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const sx = canvas.width / node.width.baseVal.value, sy = canvas.height / node.height.baseVal.value;
      return sx === sy && ctx.getImageData(0, 0, 1, 1).data[3] === 0 &&
        [...node.ownerSVGElement!.querySelectorAll('circle')].every(dot =>
          ctx.getImageData((dot.cx.baseVal.value - node.x.baseVal.value) * sx, (dot.cy.baseVal.value - node.y.baseVal.value) * sy, 1, 1).data[3] > 200);
    });
    expect(endpointsOnHardware).toBe(true);
    const label = map.getByRole('button', { name: new RegExp('^' + name + ':') });
    await label.press('Space');
    await expect(label).toHaveAttribute('aria-pressed', 'true');
    await expect(caption).toContainText(note);
    const usb = map.getByRole('button', { name: /^USB:/ });
    await usb.click();
    await expect(caption).toContainText('Micro-USB');
    await expect(label).toHaveAttribute('aria-pressed', 'false');
    await usb.press('Escape');
    await expect(panel).toBeHidden();
    await expect(guide).toBeFocused();
  }
  expect(errors).toEqual([]);
});

test('a missing board image leaves the pin guide and specifications usable', async ({ page }) => {
  const errors = await install(page);
  await page.route('**/assets/boards/esp32-top.webp*', route => route.abort());
  await page.goto('/?ui=0&lessons=1&resume=0');
  await page.locator('#boardHome [data-learn="esp32"]').click();
  const panel = page.locator('#learnPanel');
  await expect(panel.locator('figcaption')).toContainText('Board image unavailable');
  await expect(panel.locator('.learn-plate')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Power', exact: true }).click();
  await expect(panel.locator('[data-note="power"]')).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Specifications' })).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe('classic phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('lessons and comparison work at 390 without quiz', async ({ page }) => {
    test.setTimeout(90_000);
    const errors = await install(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?ui=2&lessons=1&quiz=1&compare=1&resume=0');
    await ready(page);
    await expect(page.locator('body')).toHaveClass(/\bm\b/);
    await walk(page, '#examplesDialog');
    expect(errors).toEqual([]);
  });
});

test('lessons and comparison work in Studio Dark without quiz', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=3&lessons=1&quiz=1&compare=1&resume=0');
  await ready(page);
  await walk(page, '#ui3Gallery');
  expect(errors).toEqual([]);
});
