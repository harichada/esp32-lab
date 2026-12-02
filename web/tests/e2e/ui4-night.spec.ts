// Night Bench (?ui=4) is off unless asked. Classic, Workbench, and Studio Dark stay available.
import { test, expect, type Page } from '@playwright/test';
import { inherited } from './inherited';

async function install(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.addInitScript(() => { localStorage.clear(); sessionStorage.clear(); });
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

async function uiAssets(page: Page) {
  return page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.includes('ui4')));
}

test('the flag off loads no Night Bench assets or class', async ({ page }) => {
  const errors = await install(page);
  await page.goto('/?resume=0');
  await ready(page);
  expect(await uiAssets(page)).toEqual([]);
  const mark = await page.evaluate(() => ({
    ui: document.documentElement.getAttribute('data-ui') || '',
    cls: document.documentElement.className + ' ' + document.body.className,
    body: document.body.dataset.ui4 || '',
  }));
  expect(mark.ui).not.toBe('4');
  expect(mark.cls).not.toMatch(/ui4/);
  expect(mark.body).toBe('');
  expect(errors).toEqual([]);
});

async function injectUi4(page: Page) {
  await page.route('**/*', async (route) => {
    const req = route.request();
    if (req.resourceType() !== 'document' || !req.url().includes('resume=0')) return route.fallback();
    const res = await route.fetch();
    const body = (await res.text()).replace('<head>', '<head><meta name="ui4" content="1">');
    await route.fulfill({ status: 200, contentType: 'text/html', body });
  });
}

test('?ui=0 wins over a Night Bench meta tag', async ({ page }) => {
  const errors = await install(page);
  await injectUi4(page);
  await page.goto('/?ui=0&resume=0');
  await ready(page);
  expect(await uiAssets(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-ui') || '')).not.toBe('4');
  expect(errors).toEqual([]);
});

test('a ui4 meta tag loads Night Bench, and ?ui=2 still loads Workbench', async ({ page }) => {
  const errors = await install(page);
  await injectUi4(page);
  await page.goto('/?resume=0');
  await ready(page);
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-ui'))).toBe('4');
  const assets = await uiAssets(page);
  expect(assets.some((n) => n.includes('css/ui4.css'))).toBe(true);
  expect(assets.some((n) => n.includes('js/ui4.js'))).toBe(true);
  await page.goto('/?ui=2&resume=0');
  await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-ui'))).toBe('2');
  expect(errors).toEqual([]);
});

async function night(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto('/?ui=4&resume=0');
  await ready(page);
  await expect.poll(() => page.evaluate(() => document.body.dataset.ui4)).toBe('1');
  const assets = await uiAssets(page);
  expect(assets.some((n) => n.includes('css/ui4.css'))).toBe(true);
  expect(assets.some((n) => n.includes('js/ui4.js'))).toBe(true);
  expect(assets.some((n) => n.includes('css/ui4/tokens.css'))).toBe(true);
}

async function onScreen(page: Page, selector: string, width: number, height: number) {
  await expect.poll(async () => page.evaluate(({ selector, width, height }) => {
    const el = document.querySelector(selector);
    if (!el) return 'missing';
    const r = el.getBoundingClientRect();
    const ok = r.width > 2 && r.height > 2 && r.left >= -1 && r.top >= -1 && r.right <= width + 1 && r.bottom <= height + 1;
    if (ok) return '';
    const s = getComputedStyle(el);
    return `${selector} ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)} pos=${s.position} max=${s.maxHeight} tf=${s.transform}`;
  }, { selector, width, height }), { timeout: 4000 }).toBe('');
}

test('Night Bench loads at 1440 with the copper primary', async ({ page }) => {
  inherited('the Run button has no copper gradient (background-image is none)');
  const errors = await install(page);
  await night(page, 1440, 900);
  const run = page.locator('#bRun');
  const paint = await run.evaluate((el) => {
    const s = getComputedStyle(el);
    return { image: s.backgroundImage, color: s.color, radius: s.borderRadius, h: el.getBoundingClientRect().height };
  });
  expect(paint.image).toContain('242');
  expect(paint.color.replace(/\s/g, '')).toBe('rgb(30,14,4)');
  expect(parseFloat(paint.radius)).toBeGreaterThan(20);
  expect(paint.h).toBeGreaterThanOrEqual(44);
  const label = await page.locator('.panel-h').first().evaluate((el) => {
    const s = getComputedStyle(el);
    return { transform: s.textTransform, family: s.fontFamily, spacing: s.letterSpacing };
  });
  expect(label.transform).toBe('uppercase');
  expect(label.family.toLowerCase()).toContain('jetbrains');
  expect(label.spacing).not.toBe('normal');
  const stop = await page.locator('#bStop').evaluate((el) => el.getBoundingClientRect().width);
  expect(stop).toBeGreaterThanOrEqual(40);
  const strip = await page.evaluate(() => {
    const el = document.getElementById('compileStrip') as HTMLElement;
    const bar = document.getElementById('top') as HTMLElement;
    el.hidden = false;
    el.textContent = 'error: expected a semicolon';
    const edge = bar.getBoundingClientRect().bottom;
    document.documentElement.style.setProperty('--strip-top', edge + 'px');
    const box = el.getBoundingClientRect();
    return { top: box.top, edge, stripZ: getComputedStyle(el).zIndex, barZ: getComputedStyle(bar).zIndex };
  });
  expect(strip.top).toBeGreaterThanOrEqual(strip.edge - 1);
  expect(Number(strip.stripZ)).toBeLessThan(Number(strip.barZ));
  await page.evaluate(() => { document.getElementById('projKind')!.textContent = 'Example · read-only'; });
  await expect.poll(() => page.locator('#projKind').getAttribute('title')).toBe('Example · read-only');
  const clipped = await page.locator('#projKind').evaluate((el) => el.scrollWidth > el.clientWidth + 1);
  expect(clipped).toBe(false);
  await expect(page.locator('#nightLand')).toHaveCount(0);
  await expect(page.locator('#uiSwitch')).toBeHidden();
  expect(errors).toEqual([]);
});

test('a new visitor on /?ui=4 sees the landing and can skip to the editor', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=4');
  await ready(page);
  const land = page.locator('#nightLand');
  await expect(land).toBeVisible();
  await expect(land.locator('.night-hero-svg')).toBeVisible();
  await expect(land.locator('[data-night-board="esp32"] .ba-pcb')).toHaveCount(1);
  await expect(land.locator('[data-night-board="pico"]')).toBeVisible();
  const legend = await land.locator('.ba-legend').evaluate((el) => getComputedStyle(el).display);
  expect(legend).toBe('none');
  await land.locator('.night-skip').click();
  await expect(land).toBeHidden();
  await expect(page.locator('#boardHome')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a saved project skips the landing', async ({ page }) => {
  const errors = await install(page);
  await page.addInitScript(() => { localStorage.setItem('esp32lab.current.v1', 'p-saved'); });
  await page.goto('/?ui=4');
  await ready(page);
  await expect(page.locator('#nightLand')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Night Bench fits a 390px phone, including the more sheet', async ({ page }) => {
  inherited('#mIgnite measures 0x0 at 390 px');
  test.setTimeout(60_000);
  const errors = await install(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await night(page, 390, 844);
  await expect(page.locator('body')).toHaveClass(/\bm\b/);
  const forceH = await page.locator('#bForce2d').evaluate((el) => el.getBoundingClientRect().height);
  expect(forceH).toBeGreaterThanOrEqual(44);
  const partsBorder = await page.locator('#mParts').evaluate((el) => getComputedStyle(el).borderTopColor);
  expect(partsBorder).not.toContain('34, 211, 238');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await onScreen(page, '#mIgnite', 390, 844);
  await onScreen(page, '#mHub', 390, 844);
  await onScreen(page, '#mMenu', 390, 844);
  await onScreen(page, '#boardHome', 390, 844);
  await onScreen(page, '#boardHome [data-board="esp32"]', 390, 844);
  await onScreen(page, '#boardHome [data-board="pico"]', 390, 844);
  await expect(page.locator('#boardHome [data-board="esp32"] .ba-pcb')).toHaveCount(1);
  const gap = await page.evaluate(() => {
    const bar = document.getElementById('top')!.getBoundingClientRect().bottom;
    const title = document.querySelector('#boardHome h2')!.getBoundingClientRect().top;
    return title - bar;
  });
  expect(gap).toBeGreaterThanOrEqual(-1);
  await page.locator('#boardHome [data-board="esp32"]').click();
  await onScreen(page, '#boardHome .board-primary', 390, 844);
  const starter = await page.locator('#boardHome .board-primary .board-line').evaluate((el) => {
    const s = getComputedStyle(el);
    return { color: s.color.replace(/\s/g, ''), image: getComputedStyle(el.parentElement as HTMLElement).backgroundImage };
  });
  expect(starter.color).toBe('rgb(30,14,4)');
  expect(starter.image).toContain('242');
  await page.locator('#boardHome [data-blank]').click();
  await expect(page.locator('#boardHome')).toBeHidden();
  await page.locator('#mMenu').click();
  await onScreen(page, '#mMore', 390, 844);
  await expect(page.locator('#mTryUi')).toBeHidden();
  const partsChip = await page.locator('#mParts').evaluate((el) => getComputedStyle(el).color.replace(/\s/g, ''));
  expect(partsChip).toBe('rgb(238,241,246)');
  await page.locator('#mMore [data-d="code"]').click();
  await onScreen(page, '#dock', 390, 844);
  await page.locator('#dock .m-x').click();
  await page.locator('#mParts').click();
  await onScreen(page, '#palette', 390, 844);
  const still = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(still).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});

test('Power lights 3V3 and GND on the Night Bench pin guide', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=4&lessons=1&resume=0');
  await ready(page);
  await page.locator('[data-learn="esp32"]').click();
  const panel = page.locator('#learnPanel');
  await expect(panel).toBeVisible();
  await panel.locator('[data-group="power"]').click();
  const hot = await panel.locator('.learn-spot.is-hot').evaluateAll((els) => els.map((el) => el.getAttribute('data-spot')).sort());
  expect(hot).toEqual(['gnd', 'v33']);
  expect(errors).toEqual([]);
});

test('a /staging/ mount shows the landing', async ({ page }) => {
  const errors = await install(page);
  await page.route(/\/staging\/?(?:\?|$)/, async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const res = await route.fetch({ url: 'http://127.0.0.1:4173/index.html' });
    const body = (await res.text()).replace('<head>', '<head><base href="/">');
    await route.fulfill({ status: 200, contentType: 'text/html', body });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/staging/?ui=4');
  await ready(page);
  await expect(page.locator('#nightLand')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a phone compile status keeps the full sentence', async ({ page }) => {
  inherited('the status text is rgb(46,132,140) where the test expects rgb(30,14,4)');
  const errors = await install(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?ui=4&ex=blink');
  await ready(page);
  const copy = await page.locator('#bCopy').evaluate((el) => {
    const s = getComputedStyle(el);
    return { color: s.color.replace(/\s/g, ''), transform: s.textTransform, shadow: s.boxShadow, h: el.getBoundingClientRect().height };
  });
  expect(copy.color).toBe('rgb(30,14,4)');
  expect(copy.transform).toBe('none');
  expect(copy.shadow).toBe('none');
  expect(copy.h).toBeGreaterThanOrEqual(44);
  const full = 'sketch.ino:12:1: error: expected a semicolon before the next statement';
  await page.evaluate((sentence) => {
    const st = document.getElementById('status') as HTMLElement;
    const pill = document.getElementById('stText') as HTMLElement;
    st.setAttribute('title', sentence);
    pill.textContent = 'sketch.i';
  }, full);
  await expect.poll(() => page.locator('#stText').getAttribute('aria-label')).toBe(full);
  const clip = await page.locator('#stText').evaluate((el) => ({
    text: el.textContent,
    clipped: el.scrollWidth > el.clientWidth + 1,
    overflow: getComputedStyle(el).textOverflow,
  }));
  expect(clip.text).toBe(full);
  expect(clip.overflow).toBe('ellipsis');
  expect(clip.clipped).toBe(true);
  expect(errors).toEqual([]);
});
