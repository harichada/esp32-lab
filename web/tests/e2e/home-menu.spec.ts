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

const homeBar = (page: Page) => page.evaluate(() => {
  const bar = document.querySelector('#home .home-bar') as HTMLElement, b = bar.getBoundingClientRect();
  const shown = (el: Element) => el.getBoundingClientRect().width > 0;
  const icon = (el: Element) => { const s = el.querySelector(':scope > svg'); return !!s && s.getAttribute('aria-hidden') === 'true' && shown(s); };
  const tabs = [...document.querySelectorAll('#homeTabs li > a')] as HTMLElement[];
  const buttons = [...document.querySelectorAll('#home .home-nav > button, #home .home-more > button')] as HTMLElement[];
  const all = [...bar.querySelectorAll('a, button')].filter(shown) as HTMLElement[];
  let overlap = 0;
  for (let i = 0; i < all.length; i++) for (let k = i + 1; k < all.length; k++) {
    const x = all[i].getBoundingClientRect(), y = all[k].getBoundingClientRect();
    if (x.left < y.right - 0.5 && y.left < x.right - 0.5 && x.top < y.bottom - 0.5 && y.top < x.bottom - 0.5) overlap++;
  }
  return {
    tabs: tabs.map((a) => (a.textContent || '').trim()), tabIcons: tabs.filter(icon).map((a) => (a.textContent || '').trim()),
    current: tabs.filter((a) => a.getAttribute('aria-current') === 'page').map((a) => (a.textContent || '').trim()),
    buttons: buttons.map((el) => (el.textContent || '').trim()), buttonIcons: buttons.filter(icon).length,
    cut: [...document.querySelectorAll('#homeTabs .home-tab-t')].filter((t) => t.clientWidth > 2 && t.scrollWidth > t.clientWidth + 1).map((t) => t.textContent),
    outside: all.filter((el) => { const r = el.getBoundingClientRect(); return r.left < b.left - 0.5 || r.right > b.right + 0.5; }).map((el) => (el.textContent || '').trim()),
    small: all.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => (el.textContent || '').trim()),
    overlap, page: document.getElementById('home')!.scrollWidth - document.getElementById('home')!.clientWidth, h: Math.round(b.height),
  };
});
const MODES = ['Home', 'Boards', 'Workbench', 'Learn', 'Quiz', 'Compare'];

test('home page menu is the editor menu: Home (current), Boards, Workbench, Learn, Quiz, Compare, each a drawing and a word', async ({ page }) => {
  const errors = await open(page, '/?ui=6', { switches: 'home=1', theme: 'dark', size: { width: 1440, height: 900 } });
  await expect(page.locator('#home')).toBeVisible();
  const bar = await homeBar(page);
  expect(bar).toMatchObject({ tabs: MODES, tabIcons: MODES, current: ['Home'], buttons: ['Examples', 'Projects', 'More'], buttonIcons: 3, cut: [], outside: [], small: [], overlap: 0, page: 0, h: 58 });
  await expect(page.locator('#homeTabs')).toHaveAttribute('aria-label', 'Lab modes');
  await expect(page.locator('#homeTabs').getByRole('link', { name: 'Home', exact: true })).toHaveAttribute('aria-current', 'page');

  // The same order as the editor's own menu.
  await page.locator('#home [data-home="editor"]').click();
  await expect(page.locator('#home')).toBeHidden();
  expect((await tabs(page)).map((t) => t.text)).toEqual(MODES);
  await page.locator('#hudModes a[data-home-tab]').click();
  await expect(page.locator('#home')).toBeVisible();

  // Each item opens its mode, and Home in the editor comes back.
  for (const [mode, label] of [['boards', 'Boards'], ['learn', 'Learn'], ['quiz', 'Quiz'], ['compare', 'Compare'], ['workbench', 'Workbench']]) {
    await page.locator(`#homeTabs a[data-mode="${mode}"]`).click();
    await expect(page.locator('#home')).toBeHidden();
    await expect(page).toHaveURL(new RegExp('#' + mode + '$'));
    await expect(page.locator('#hudModes a[aria-current="page"]')).toHaveText(label);
    await page.locator('#hudModes a[data-home-tab]').click();
    await expect(page.locator('#home')).toBeVisible();
  }

  // Keyboard: the items are links, and Enter opens one.
  await page.locator('#homeTabs a[data-mode="boards"]').focus();
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
  expect(await page.locator('#homeTabs a[data-mode="boards"]').evaluate((el) => el === document.activeElement && el.matches(':focus-visible'))).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.locator('#home')).toBeHidden();
  await expect(page.locator('#hudModes a[aria-current="page"]')).toHaveText('Boards');
  await page.locator('#hudModes a[data-home-tab]').click();
  await expect(page.locator('#home')).toBeVisible();

  await settle(page);
  expect(await violations(page, '#home .home-bar')).toEqual([]);
  await shot(page, 'menu-home-dark-1440');
  expect(errors).toEqual([]);
});

test('home page menu, light theme: same items, and it passes the accessibility scan', async ({ page }) => {
  await open(page, '/?ui=6', { switches: 'home=1', theme: 'light', size: { width: 1440, height: 900 } });
  await expect(page.locator('#home')).toBeVisible();
  expect(await homeBar(page)).toMatchObject({ tabs: MODES, current: ['Home'], overlap: 0, outside: [] });
  await settle(page);
  expect(await violations(page, '#home .home-bar')).toEqual([]);
  await shot(page, 'menu-home-light-1440');
});

test('home page menu follows the switches: a lab mode that is switched off is not offered', async ({ page }) => {
  await open(page, '/?ui=6', { switches: 'home=1,quiz=0', size: { width: 1440, height: 900 } });
  await expect(page.locator('#home')).toBeVisible();
  expect((await homeBar(page)).tabs).toEqual(['Home', 'Boards', 'Workbench', 'Learn', 'Compare']);
});

test('classic look: the home menu offers Home and the Workbench, and Workbench opens the editor', async ({ page }) => {
  await open(page, '/?ui=0', { switches: 'home=1', size: { width: 1280, height: 800 } });
  await expect(page.locator('#home')).toBeVisible();
  const bar = await homeBar(page);
  expect(bar.tabs.slice(0, 2)).toEqual(['Home', 'Workbench']);
  expect(bar.tabs).not.toContain('Boards');
  expect(bar.tabs).not.toContain('Quiz');
  expect(bar).toMatchObject({ overlap: 0, outside: [], small: [] });
  await page.locator('#homeTabs a[data-mode="workbench"]').click();
  await expect(page.locator('#home')).toBeHidden();
});

for (const width of [320, 360, 393, 720, 900, 1019, 1020, 1100, 1279, 1280, 1600]) {
  test(`home page bar at ${width}px: every item is whole, on screen, 44px tall, and nothing overlaps`, async ({ page }) => {
    await open(page, '/?ui=6', { switches: 'home=1', theme: 'dark', size: { width, height: 800 } });
    await expect(page.locator('#home')).toBeVisible();
    const bar = await homeBar(page);
    expect(bar).toMatchObject({ tabs: MODES, current: ['Home'], buttons: ['Examples', 'Projects', 'More'], cut: [], outside: [], small: [], overlap: 0 });
    expect(bar.page).toBeLessThanOrEqual(1);
    expect(bar.h).toBe(width < 1020 ? 105 : 58);
    expect(bar.tabIcons).toEqual(width < 720 ? ['Home'] : MODES);
    await expect(page.locator('#homeTabs').getByRole('link', { name: 'Home', exact: true })).toBeVisible();
    if (width === 393) await shot(page, 'menu-home-dark-phone');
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
