// Board lessons, the find-the-part quiz, and the comparison.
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

async function answerQuiz(page: Page, board: string, missFirst: boolean) {
  await page.locator(`[data-quiz="${board}"]`).first().click();
  const questions = await page.evaluate((id) => {
    const facts = (window as unknown as { BoardFacts: { get: (k: string) => { quiz: { prompt: string, accept: string[] }[] } } }).BoardFacts;
    return facts.get(id).quiz.map((q) => ({ prompt: q.prompt, accept: q.accept[0] }));
  }, board);
  expect(questions.length).toBeGreaterThanOrEqual(6);
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    await expect(page.locator('#quizPrompt')).toHaveText(q.prompt);
    const spot = page.locator(`#learnPanel [data-spot="${q.accept}"]`);
    await spot.scrollIntoViewIfNeeded();
    await expect(spot).toBeVisible();
    const box = await spot.boundingBox();
    expect(box && box.width).toBeGreaterThanOrEqual(40);
    expect(box && box.height).toBeGreaterThanOrEqual(40);
    const hit = await spot.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!(at && (at === el || el.contains(at) || (at.closest && at.closest('[data-spot]') === el)));
    });
    expect(hit, q.prompt).toBe(true);
    if (i === 0 && missFirst) {
      await page.locator('#learnPanel [data-spot="usb"]').click();
      await expect(page.locator('#quizScore')).toContainText('First try: 0 of 6');
    }
    await spot.click();
  }
  const want = missFirst ? 'First try: 5 of 6' : 'First try: 6 of 6';
  await expect(page.locator('#quizScore')).toContainText(want);
  await page.locator('#learnClose').click();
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

test('each flag loads only its own page', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?quiz=1&resume=0');
  await ready(page);
  await expect(page.locator('[data-quiz="esp32"]')).toBeVisible();
  const onlyQuiz = await page.evaluate(() => ({
    lessons: !!(window as unknown as { Lessons?: unknown }).Lessons,
    quiz: !!(window as unknown as { Quiz?: unknown }).Quiz,
    compare: !!(window as unknown as { Compare?: unknown }).Compare,
  }));
  expect(onlyQuiz).toEqual({ lessons: false, quiz: true, compare: false });
  await expect(page.locator('[data-learn]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

async function walk(page: Page, where: string) {
  await expect(page.locator('[data-learn="esp32"]').first()).toBeVisible();
  await expect(page.locator('[data-learn="pico"]').first()).toBeVisible();
  await expect(page.locator('[data-compare="1"]').first()).toBeVisible();
  await openLesson(page, 'esp32');
  await openLesson(page, 'pico');
  await answerQuiz(page, 'esp32', true);
  await answerQuiz(page, 'pico', false);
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

test('lessons, quiz, and compare work on the original home', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?lessons=1&quiz=1&compare=1&resume=0');
  await ready(page);
  await walk(page, '#boardHome');
  expect(errors).toEqual([]);
});

test.describe('classic phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('lessons, quiz, and compare work at 390', async ({ page }) => {
    test.setTimeout(90_000);
    const errors = await install(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?ui=2&lessons=1&quiz=1&compare=1&resume=0');
    await ready(page);
    await expect(page.locator('body')).toHaveClass(/\bm\b/);
    await walk(page, '#ui2Ex');
    expect(errors).toEqual([]);
  });
});

test('lessons, quiz, and compare work in Studio Dark', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=3&lessons=1&quiz=1&compare=1&resume=0');
  await ready(page);
  await walk(page, '#ui3Gallery');
  expect(errors).toEqual([]);
});
