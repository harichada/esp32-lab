// The editor's menu (Glass HUD) has a Home item, every menu item has a drawing beside its label,
// and the editor's dark theme uses the home page's dark colours.
// Static files only: /api and the run socket are mocked, and every other host is blocked.
import fs from 'fs';
import path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, devices, type Page, type Route } from '@playwright/test';

const SHOTS = path.resolve(__dirname, '../../../hud-evidence');

async function open(page: Page, url: string, o: { switches?: string; auth?: boolean; theme?: string; size?: { width: number; height: number } } = {}) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    return host === '127.0.0.1' || host === 'localhost' ? route.fallback() : route.abort();
  });
  const head = (o.auth ? '\n<meta name="cl-auth" content="1">' : '') + (o.switches ? '\n<meta name="features" content="' + o.switches + '">' : '');
  if (head) await page.route(/127\.0\.0\.1:\d+\/(index\.html)?(\?[^#]*)?$/, async (route: Route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace('<head>', '<head>' + head) });
  });
  await page.route('**/auth/session', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ signed_in: false, providers: o.auth ? { google: true } : {}, csrf: '', display_name: '' }),
  }));
  await page.route('**/api/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  await page.routeWebSocket(/\/api\//, (ws) => { ws.onMessage(() => {}); });
  if (o.theme) await page.addInitScript((t) => { try { localStorage.setItem('esp32lab.theme', t); } catch (e) { /* ignore */ } }, o.theme);
  if (o.size) await page.setViewportSize(o.size);
  await page.goto(url);
  await expect.poll(() => page.evaluate(() => !!(window as any).app?.cmd)).toBe(true);
  return errors;
}
async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png') });
}
async function settle(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => {
    const t = a.effect && a.effect.getComputedTiming();
    return t && Number.isFinite(t.endTime as number);
  }).map((a) => a.finished.catch(() => undefined))));
}
const violations = async (page: Page, ...include: string[]) => {
  let axe = new AxeBuilder({ page });
  for (const sel of include) axe = axe.include(sel);
  const res = await axe.analyze();
  return res.violations.map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', '));
};
const tabs = (page: Page) => page.evaluate(() => [...document.querySelectorAll('#hudModes li > a')].map((a) => {
  const svg = a.querySelector('svg'), t = a.querySelector('.hud-tab-t') as HTMLElement | null;
  const sr = svg ? svg.getBoundingClientRect() : null;
  return {
    text: (a.textContent || '').trim(), href: a.getAttribute('href'), mode: a.getAttribute('data-mode'),
    icon: !!svg && svg.getAttribute('aria-hidden') === 'true', iconShown: !!sr && sr.width > 0,
    whole: !!t && (t.clientWidth <= 2 || t.scrollWidth <= t.clientWidth + 1),
    w: Math.round(a.getBoundingClientRect().width), h: Math.round(a.getBoundingClientRect().height),
  };
}));
const barFit = (page: Page) => page.evaluate(() => {
  const bar = document.querySelector('#hudBar') as HTMLElement, b = bar.getBoundingClientRect();
  const out = [...bar.children].filter((c) => c.id !== 'hudTrace').filter((c) => {
    const r = c.getBoundingClientRect();
    return r.width > 0 && (r.left < b.left - 0.5 || r.right > b.right + 0.5 || r.bottom > b.bottom + 0.5);
  }).map((c) => c.id || c.className);
  const nav = document.querySelector('#hudModes') as HTMLElement;
  return { out, h: Math.round(b.height), navScroll: nav.scrollWidth - nav.clientWidth, page: document.documentElement.scrollWidth - window.innerWidth };
});

test('editor menu: Home comes first, links to the home page, and every item has a drawing and its label', async ({ page }) => {
  const errors = await open(page, '/?ui=6&ex=blink&resume=0#workbench', { switches: 'home=1', theme: 'dark', size: { width: 1440, height: 900 } });
  const list = await tabs(page);
  expect(list.map((t) => t.text)).toEqual(['Home', 'Boards', 'Workbench', 'Learn', 'Quiz', 'Compare']);
  expect(list[0]).toMatchObject({ href: '#home', mode: null });
  for (const t of list) {
    expect(t.icon, t.text + ' has a drawing hidden from screen readers').toBe(true);
    expect(t.iconShown, t.text + ' shows its drawing').toBe(true);
    expect(t.whole, t.text + ' is not cut off').toBe(true);
    expect(t.h).toBeGreaterThanOrEqual(24);
  }
  await expect(page.locator('#hudModes a[aria-current="page"]')).toHaveText('Workbench');
  await expect(page.getByRole('navigation', { name: 'Lab modes' }).getByRole('link', { name: 'Home', exact: true })).toBeVisible();
  expect(await barFit(page)).toMatchObject({ out: [], h: 56, page: 0 });
  await settle(page);
  expect(await violations(page, '#hudBar')).toEqual([]);
  await shot(page, 'menu-editor-dark-1440');

  // Keyboard: Home takes focus, shows it, and Enter opens the home page.
  const home = page.locator('#hudModes a[data-home-tab]');
  await home.focus();
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
  expect(await home.evaluate((el) => el === document.activeElement && el.matches(':focus-visible'))).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.locator('#home')).toBeVisible();
  await expect(page).toHaveURL(/#home$/);

  // And back: the home page's own way into the editor still works, and Home is offered again.
  await page.locator('#home [data-home="editor"]').click();
  await expect(page.locator('#home')).toBeHidden();
  await page.locator('#hudModes a[data-home-tab]').click();
  await expect(page.locator('#home')).toBeVisible();
  expect(errors).toEqual([]);
});

test('home page off: there is no Home item, and the five lab modes still have drawings', async ({ page }) => {
  await open(page, '/?ui=6&ex=blink&resume=0#workbench', { size: { width: 1440, height: 900 } });
  const list = await tabs(page);
  expect(list.map((t) => t.text)).toEqual(['Boards', 'Workbench', 'Learn', 'Quiz', 'Compare']);
  expect(list.every((t) => t.icon && t.iconShown && t.whole)).toBe(true);
  await expect(page.locator('#hudModes [data-home-tab]')).toHaveCount(0);
  expect(await barFit(page)).toMatchObject({ out: [], h: 56, page: 0 });
});

test('home page menu: Examples, Home, Projects and More each have a drawing and a label', async ({ page }) => {
  await open(page, '/?ui=6', { switches: 'home=1', theme: 'dark', size: { width: 1440, height: 900 } });
  await expect(page.locator('#home')).toBeVisible();
  const items = await page.evaluate(() => [...document.querySelectorAll('#home .home-nav > button, #home .home-nav > a, #home .home-more > button')].map((el) => {
    const svg = el.querySelector(':scope > svg');
    return { text: (el.textContent || '').trim(), icon: !!svg && svg.getAttribute('aria-hidden') === 'true' && svg.getBoundingClientRect().width > 0 };
  }));
  expect(items).toEqual([{ text: 'Examples', icon: true }, { text: 'Home', icon: true }, { text: 'Projects', icon: true }, { text: 'More', icon: true }]);
  await settle(page);
  expect(await violations(page, '#home .home-bar')).toEqual([]);
  await shot(page, 'menu-home-dark-1440');
});

for (const width of [393, 360]) {
  test(`home page bar at ${width}px: the four menu words fit on one row without their drawings`, async ({ page }) => {
    await open(page, '/?ui=6', { switches: 'home=1', theme: 'dark', size: { width, height: 800 } });
    await expect(page.locator('#home')).toBeVisible();
    const fit = await page.evaluate(() => {
      const bar = document.querySelector('#home .home-bar') as HTMLElement, b = bar.getBoundingClientRect();
      const items = [...document.querySelectorAll('#home .home-nav > button, #home .home-nav > a, #home .home-more > button')] as HTMLElement[];
      return {
        spill: bar.scrollWidth - bar.clientWidth, page: document.documentElement.scrollWidth - window.innerWidth,
        outside: items.filter((el) => { const r = el.getBoundingClientRect(); return r.left < b.left - 0.5 || r.right > b.right + 0.5; }).map((el) => el.textContent),
        wrapped: items.filter((el) => el.getBoundingClientRect().height > 50).map((el) => el.textContent),
        icons: items.filter((el) => { const s = el.querySelector('svg'); return !!s && s.getBoundingClientRect().width > 0; }).length,
        text: items.map((el) => (el.textContent || '').trim()),
      };
    });
    expect(fit).toEqual({ spill: 0, page: 0, outside: [], wrapped: [], icons: 0, text: ['Examples', 'Home', 'Projects', 'More'] });
  });
}

test('dark theme: the editor is the same room as the home page', async ({ page }) => {
  await open(page, '/?ui=6', { switches: 'home=1', theme: 'dark', size: { width: 1440, height: 900 } });
  await expect(page.locator('#home')).toBeVisible();
  const homeBg = await page.locator('#home').evaluate((el) => getComputedStyle(el).backgroundColor);
  const homeInk = await page.locator('#home .home-brand').evaluate((el) => getComputedStyle(el).color);
  await page.locator('#home [data-home="editor"]').click();
  await expect(page.locator('#home')).toBeHidden();
  const editor = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    return {
      canvas: cs.getPropertyValue('--hud-canvas').trim(), paper: cs.getPropertyValue('--bench-paper').trim(),
      text: cs.getPropertyValue('--hud-text').trim(),
      body: getComputedStyle(document.body).backgroundColor,
      tab: getComputedStyle(document.querySelector('#hudModes a[aria-current="page"]')!).color,
    };
  });
  expect(homeBg).toBe('rgb(32, 39, 35)');
  expect(editor.canvas.toUpperCase()).toBe('#202723');
  expect(editor.paper.toUpperCase()).toBe('#202723');
  expect(editor.body).toBe(homeBg);
  expect(editor.tab).toBe(homeInk);
  await settle(page);
  expect(await violations(page, '#hudBar', '#main', '#legalFoot')).toEqual([]);
});

test('light theme is unchanged: the editor keeps its light colours', async ({ page }) => {
  await open(page, '/?ui=6&ex=blink&resume=0#workbench', { switches: 'home=1', theme: 'light', size: { width: 1440, height: 900 } });
  const canvas = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--hud-canvas').trim());
  expect(canvas.toUpperCase()).toBe('#E8EEF6');
  const light = await page.evaluate(() => { const cs = getComputedStyle(document.documentElement); return ['--hud-panel-solid', '--hud-text', '--hud-accent', '--bench-paper', '--bench-ink', '--bench-teal'].map((n) => cs.getPropertyValue(n).trim().toUpperCase()); });
  expect(light).toEqual(['#FBFCFE', '#0B2545', '#0B4F9E', '#EEF2F7', '#0B2545', '#0B4F9E']);
  await settle(page);
  expect(await violations(page, '#hudBar')).toEqual([]);
});

for (const width of [721, 1040, 1280, 1380, 1381, 1440, 1599, 1600, 1640, 1641, 1920]) {
  test(`top bar at ${width}px with Home, sign-in and the support heart: nothing leaves the bar and no label is cut`, async ({ page }) => {
    await open(page, '/?ui=6&ex=blink&resume=0#workbench', { switches: 'home=1,sponsor=1', auth: true, theme: 'dark', size: { width, height: 800 } });
    await expect(page.locator('#hudSignIn')).toBeVisible();
    const fit = await barFit(page);
    expect(fit.out).toEqual([]);
    expect(fit.page).toBe(0);
    expect(fit.h).toBe(width > 1380 ? 56 : 100);
    const list = await tabs(page);
    expect(list.map((t) => t.text)).toEqual(['Home', 'Boards', 'Workbench', 'Learn', 'Quiz', 'Compare']);
    expect(list.filter((t) => !t.whole).map((t) => t.text)).toEqual([]);
    expect(list.every((t) => t.iconShown)).toBe(true);
  });
}

test.describe('phone', () => {
  const { defaultBrowserType: _skip, ...pixel } = devices['Pixel 5'];
  test.use(pixel);
  for (const width of [430, 393, 360, 340, 320]) {
    test(`${width}px: Home is a house with a name, the five mode words are whole, and the tab row does not scroll`, async ({ page }) => {
      await open(page, '/?ui=6&ex=blink&resume=0#workbench', { switches: 'home=1', auth: true, theme: 'dark', size: { width, height: 851 } });
      const list = await tabs(page);
      expect(list.map((t) => t.text)).toEqual(['Home', 'Boards', 'Workbench', 'Learn', 'Quiz', 'Compare']);
      expect(list[0].iconShown).toBe(true);
      expect(list.slice(1).some((t) => t.iconShown), 'mode tabs keep words only on a phone').toBe(false);
      expect(list.filter((t) => !t.whole).map((t) => t.text)).toEqual([]);
      expect(list[0].w).toBeGreaterThanOrEqual(24);
      expect(list[0].h).toBeGreaterThanOrEqual(36);
      const fit = await barFit(page);
      expect(fit.navScroll).toBeLessThanOrEqual(0);
      expect(fit.page).toBe(0);
      expect(fit.h).toBe(148);
      const home = page.getByRole('navigation', { name: 'Lab modes' }).getByRole('link', { name: 'Home', exact: true });
      await expect(home).toBeVisible();
      if (width === 393) await shot(page, 'menu-editor-dark-phone');
      await home.tap();
      await expect(page.locator('#home')).toBeVisible();
    });
  }
});
