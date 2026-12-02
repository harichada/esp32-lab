// Blueprint Paper (?ui=5 / meta ui5) stays off unless asked. Night Bench still wins on ?ui=4.
import { test, expect, type Page } from '@playwright/test';

async function install(page: Page) {
  const errors: string[] = [];
  const urls: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('request', (req) => urls.push(req.url()));
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => {
    const w = window as unknown as { __cls?: number };
    w.__cls = 0;
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
          if (!shift.hadRecentInput) w.__cls = (w.__cls || 0) + (shift.value || 0);
        }
      }).observe({ type: 'layout-shift', buffered: true });
    } catch { /* older browsers */ }
    if (sessionStorage.getItem('ui5-booted') === '1') return;
    localStorage.clear();
    sessionStorage.setItem('ui5-booted', '1');
  });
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
  return { errors, urls };
}

async function ready(page: Page) {
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { app?: { cmd?: unknown } }).app?.cmd)).toBe(true);
}

async function inject(page: Page, meta: string) {
  await page.route('**/*', async (route) => {
    const req = route.request();
    if (req.resourceType() !== 'document') return route.fallback();
    const res = await route.fetch();
    const body = (await res.text()).replace('<head>', '<head>' + meta);
    await route.fulfill({ status: 200, contentType: 'text/html', body });
  });
}

function ui5Assets(urls: string[]) {
  return urls.filter((url) => /\/css\/tokens\.css|\/ui5-assets\/|Newsreader-var/.test(url));
}

test('UI5 is off by default and requests no Blueprint Paper assets', async ({ page }) => {
  const { errors, urls } = await install(page);
  await page.goto('/?resume=0');
  await ready(page);
  const mark = await page.evaluate(() => ({
    ui: document.documentElement.getAttribute('data-ui') || '',
    theme: document.documentElement.dataset.theme || '',
  }));
  expect(mark.ui).not.toBe('5');
  expect(mark.theme).toBe('dark');
  expect(ui5Assets(urls)).toEqual([]);
  expect(urls.some((url) => /fonts\.google|fonts\.gstatic|cdn\./.test(url))).toBe(false);
  expect(errors).toEqual([]);
});

test('a ui5 meta tag loads Blueprint Paper in cream', async ({ page }) => {
  const { errors, urls } = await install(page);
  await inject(page, '<meta name="ui5" content="1">');
  await page.goto('/?resume=0');
  await ready(page);
  await expect.poll(() => page.evaluate(() => {
    const api = (window as unknown as { __UI5?: { setTheme?: unknown } }).__UI5;
    return typeof api === 'object' && api !== null && typeof api.setTheme === 'function';
  })).toBe(true);
  const mark = await page.evaluate(() => {
    const body = getComputedStyle(document.body);
    const root = getComputedStyle(document.documentElement);
    return {
      ui: document.documentElement.getAttribute('data-ui'),
      theme: document.documentElement.dataset.theme,
      paper: root.getPropertyValue('--paper').trim(),
      bg: body.backgroundColor,
    };
  });
  expect(mark.ui).toBe('5');
  expect(mark.theme).toBe('light');
  expect(mark.paper.toLowerCase()).toBe('#f1eadc');
  expect(mark.bg.replace(/\s/g, '')).toBe('rgb(241,234,220)');
  expect(urls.some((url) => url.includes('css/tokens.css'))).toBe(true);
  expect(urls.some((url) => url.includes('ui5-assets/main.js'))).toBe(true);
  expect(urls.some((url) => url.includes('fonts/Newsreader-var.woff2'))).toBe(true);
  expect(urls.some((url) => /fonts\.google|fonts\.gstatic|cdn\./.test(url))).toBe(false);
  expect(errors).toEqual([]);
});

test('?ui=5 loads Blueprint Paper and dark theme flips colors without a reload', async ({ page }) => {
  const { errors, urls } = await install(page);
  await page.goto('/?ui=5&resume=0');
  await ready(page);
  await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-ui'))).toBe('5');
  await page.evaluate(() => (window as unknown as { __UI5: { setTheme: (t: string) => void } }).__UI5.setTheme('dark'));
  const dark = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    const body = getComputedStyle(document.body);
    return {
      theme: document.documentElement.dataset.theme,
      paper: root.getPropertyValue('--paper').trim().toLowerCase(),
      ink: root.getPropertyValue('--ink').trim().toLowerCase(),
      bg: body.backgroundColor.replace(/\s/g, ''),
      stored: localStorage.getItem('osb.theme'),
    };
  });
  expect(dark.theme).toBe('dark');
  expect(dark.paper).toBe('#0e141b');
  expect(dark.ink).toBe('#ede8dc');
  expect(dark.bg).toBe('rgb(14,20,27)');
  expect(dark.stored).toBe('dark');
  await page.evaluate(() => (window as unknown as { __UI5: { setTheme: (t: string) => void } }).__UI5.setTheme('light'));
  const light = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--paper').trim().toLowerCase());
  expect(light).toBe('#f1eadc');
  const cls = await page.evaluate(() => (window as unknown as { __cls?: number }).__cls || 0);
  expect(cls).toBeLessThan(0.05);
  expect(urls.some((url) => /fonts\.google|fonts\.gstatic/.test(url))).toBe(false);
  expect(errors).toEqual([]);
});

test('?ui=4 forces Night Bench even when the UI5 meta is present', async ({ page }) => {
  const { errors, urls } = await install(page);
  await inject(page, '<meta name="ui5" content="1">');
  await page.goto('/?ui=4&resume=0');
  await ready(page);
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-ui'))).toBe('4');
  expect(ui5Assets(urls)).toEqual([]);
  expect(urls.some((url) => url.includes('css/ui4.css'))).toBe(true);
  expect(errors).toEqual([]);
});

test('the chosen theme persists across reload', async ({ page }) => {
  const { errors } = await install(page);
  await page.goto('/?ui=5&resume=0');
  await ready(page);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
  await page.locator('#bTheme').click();
  const chosen = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    stored: localStorage.getItem('osb.theme'),
  }));
  expect(chosen.theme).toBe('dark');
  expect(chosen.stored).toBe('dark');
  await page.reload();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  await ready(page);
  const kept = await page.evaluate(() => ({
    ui: document.documentElement.getAttribute('data-ui'),
    theme: document.documentElement.dataset.theme,
    paper: getComputedStyle(document.documentElement).getPropertyValue('--paper').trim().toLowerCase(),
    stored: localStorage.getItem('osb.theme'),
  }));
  expect(kept.ui).toBe('5');
  expect(kept.theme).toBe('dark');
  expect(kept.paper).toBe('#0e141b');
  expect(kept.stored).toBe('dark');
  expect(errors).toEqual([]);
});

test('QA query flags enable and disable sub-features only while UI5 is on', async ({ page }) => {
  await install(page);
  await inject(page, '<meta name="ui5" content="1"><meta name="ui5-3d" content="1"><meta name="ui5-learn" content="1">');
  await page.goto('/?ui5x=lib&ui5off=3d&resume=0');
  await ready(page);
  const flags = await page.evaluate(() => (window as unknown as { __UI5: { flags: Record<string, boolean> } }).__UI5.flags);
  expect(flags.ui5).toBe(true);
  expect(flags.threeD).toBe(false);
  expect(flags.learn).toBe(true);
  expect(flags.lib).toBe(true);
  expect(flags.preflight).toBe(false);
  expect(flags.exportBom).toBe(false);
});
