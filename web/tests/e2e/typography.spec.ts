import { test, expect, type Page } from '@playwright/test';

async function install(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const host = new URL(route.request().url()).hostname;
    return ['localhost', '127.0.0.1'].includes(host) ? route.fallback() : route.abort();
  });
  await page.route('**/api/**', route => route.fulfill({ json: { ok: true } }));
  return errors;
}

for (const width of [1440, 390]) {
  test(`prose, metadata, parts and code keep their intended type roles at ${width}px`, async ({ page }) => {
    const errors = await install(page);
    await page.setViewportSize({ width, height: width < 720 ? 844 : 1000 });
    await page.goto('/?ui=0&lessons=1&compare=1&resume=0');
    await page.waitForFunction(() => !!(window as Window & { app?: { cmd?: unknown } }).app?.cmd);
    await page.evaluate(() => document.fonts.ready);
    const home = page.locator('#boardHome');
    for (const selector of ['.studio-runtime', '.studio-start-foot', '.studio-stage figcaption', '[data-catalog-id="esp32"] .board-count']) {
      const style = await home.locator(selector).first().evaluate(element => {
        const s = getComputedStyle(element);
        return { size: parseFloat(s.fontSize), family: s.fontFamily };
      });
      expect(style.size, selector).toBeGreaterThanOrEqual(12);
      expect(style.family, selector).toContain('Inter');
      expect(style.family, selector).not.toContain('Mono');
    }
    expect(await home.locator('.studio-description').evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
    await home.locator('[data-home-starter]').click();
    await expect(home).toBeHidden();
    if (width < 720) await page.locator('#benchPhone [data-bench="parts"]').click();
    const part = page.locator(width < 720 ? '#mTrack .pitem span' : '#palList .pitem:not([hidden]) span').first();
    await expect(part).toBeVisible();
    const label = await part.evaluate(el => {
      const s = getComputedStyle(el);
      return { size: parseFloat(s.fontSize), family: s.fontFamily, tracking: s.letterSpacing, casing: s.textTransform };
    });
    expect(label.size).toBeGreaterThanOrEqual(13);
    expect(label.family).toContain('Inter');
    expect(label.tracking).toMatch(/^(?:normal|0px)$/);
    expect(label.casing).toBe('none');
    if (width < 720) {
      const hint = await page.locator('#mTrack .pitem.m-focus').evaluate(el => {
        const style = getComputedStyle(el, '::after');
        return { size: parseFloat(style.fontSize), family: style.fontFamily, tracking: style.letterSpacing };
      });
      expect(hint.size).toBeGreaterThanOrEqual(12);
      expect(hint.family).toContain('Inter');
      expect(hint.tracking).toMatch(/^(?:normal|0px)$/);
    }
    await page.screenshot({ path: test.info().outputPath(`readable-parts-${width}.png`) });
    if (width < 720) await page.locator('#benchPhone [data-bench="code"]').click();
    const code = await page.locator('#code').evaluate(el => {
      const line = (selector: string) => parseFloat(getComputedStyle(document.querySelector(selector)!).lineHeight);
      return { size: parseFloat(getComputedStyle(el).fontSize), line: line('#code'),
        highlight: line('.code-hl'), gutter: parseFloat(getComputedStyle(document.querySelector('.gutter div')!).height) };
    });
    expect(code.size).toBeGreaterThanOrEqual(width < 720 ? 16 : 14);
    expect(code.line).toBeCloseTo(code.highlight, 1);
    expect(code.line).toBeCloseTo(code.gutter, 1);
    expect(errors).toEqual([]);
  });
}

for (const ui of [2, 3, 4]) {
  test(`interface ${ui} uses the shared readable board typography at desktop and phone widths`, async ({ page }) => {
    const errors = await install(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(ui === 4 ? '/?ui=4' : `/?ui=${ui}&board=pico&resume=0`);
    const home = page.locator(ui === 2 ? '#ui2Start' : ui === 3 ? '#ui3Pick' : '#nightLand');
    await expect(home).toBeVisible();
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width < 720 ? 844 : 900 });
      const sample = await home.locator('[data-catalog-id="esp32"] .board-count').evaluate(el => {
        const style = getComputedStyle(el);
        return { size: parseFloat(style.fontSize), family: style.fontFamily };
      });
      expect(sample.size).toBeGreaterThanOrEqual(12);
      expect(sample.family).toContain('Inter');
      expect(sample.family).not.toContain('Mono');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    }
    expect(errors).toEqual([]);
  });
}

test('larger browser text settings preserve prose scaling and the phone code overlay alignment', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?ui=0&resume=0');
  await page.waitForFunction(() => !!(window as Window & { app?: { cmd?: unknown } }).app?.cmd);
  await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });
  const home = page.locator('#boardHome');
  expect(await home.locator('.studio-description').evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBe(20);
  expect(await home.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await home.locator('[data-home-starter]').click();
  await page.locator('#benchPhone [data-bench="code"]').click();
  const code = await page.locator('#code').evaluate(el => {
    const style = getComputedStyle(el);
    return { size: parseFloat(style.fontSize), line: parseFloat(style.lineHeight),
      highlight: parseFloat(getComputedStyle(document.querySelector('.code-hl')!).lineHeight),
      gutter: parseFloat(getComputedStyle(document.querySelector('.gutter div')!).height) };
  });
  expect(code.size).toBe(20);
  expect(code.line).toBeCloseTo(code.highlight, 1);
  expect(code.line).toBeCloseTo(code.gutter, 1);
  expect(errors).toEqual([]);
});
