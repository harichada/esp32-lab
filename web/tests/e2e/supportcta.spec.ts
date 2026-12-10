// The Support call to action, behind the "supportcta" switch (SUPPORT_CTA), which is on by default.
// On: the yellow "Buy me a coffee" button in the top bar (the cup alone where it is tight), a first entry in the menus, and a note shown once after a first run.
// Off (the switch, or ?supportcta=0): none of it exists and the page is as it was.
// Static files only: /api and the run socket are mocked, and every other host is blocked.
import fs from 'fs';
import path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, devices, type Page, type Route } from '@playwright/test';

const SHOTS = path.resolve(__dirname, '../../../hud-evidence');
const SUPPORT = 'https://buymeacoffee.com/opensourcebox';
const EDITOR = '/?ui=6&ex=ic_555blink&resume=0#workbench';   // a bench circuit: it runs in the browser, with no backend
const ANY = '[data-support-cta],[data-support-cta-group],[data-support-cta-toast],.sc-btn,.sc-menu,.sc-toast';

async function open(page: Page, url: string, o: { switches?: string; auth?: boolean; theme?: string; size?: { width: number; height: number } } = {}) {
  const errors: string[] = [];
  const outside: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    if (host === '127.0.0.1' || host === 'localhost') return route.fallback();
    outside.push(route.request().url());
    return route.abort();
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
  if (o.theme) await page.addInitScript((t) => { try { if (!localStorage.getItem('esp32lab.theme')) localStorage.setItem('esp32lab.theme', t); } catch (e) { /* no storage */ } }, o.theme);
  if (o.size) await page.setViewportSize(o.size);
  await page.goto(url);
  await expect.poll(() => page.evaluate(() => !!(window as any).app?.cmd)).toBe(true);
  return { errors, outside };
}
async function shot(page: Page, name: string, clip?: { x: number; y: number; width: number; height: number }) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png'), clip });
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
/** Every visible control of a bar: is any outside it, or on top of another? */
const barState = (page: Page, sel: string) => page.evaluate((sel) => {
  const bar = document.querySelector(sel) as HTMLElement, b = bar.getBoundingClientRect();
  const kids = ([...bar.querySelectorAll('a, button, select, .hud-badge')] as HTMLElement[]).filter((el) => {
    const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  });
  const name = (el: HTMLElement) => el.id || (el.textContent || '').trim().slice(0, 12);
  const overlap: string[] = [];
  for (let i = 0; i < kids.length; i++) for (let k = i + 1; k < kids.length; k++) {
    if (kids[i].contains(kids[k]) || kids[k].contains(kids[i])) continue;
    const x = kids[i].getBoundingClientRect(), y = kids[k].getBoundingClientRect();
    if (x.left < y.right - 0.5 && y.left < x.right - 0.5 && x.top < y.bottom - 0.5 && y.top < x.bottom - 0.5) overlap.push(name(kids[i]) + '/' + name(kids[k]));
  }
  const badge = bar.querySelector('.hud-badge') as HTMLElement | null;
  return {
    h: Math.round(b.height), overlap,
    out: kids.filter((el) => { const r = el.getBoundingClientRect(); return r.left < b.left - 0.5 || r.right > b.right + 0.5 || r.bottom > b.bottom + 0.5; }).map(name),
    ids: kids.map((el) => el.id).filter(Boolean),
    badgeCut: !!badge && badge.scrollWidth > badge.clientWidth + 1,
    page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
}, sel);
const BMC = 'Buy me a coffee: support Open Source Box';   // bars and menus; the note's link is named 'Support Open Source Box'
async function expectSupportLink(link: ReturnType<Page['locator']>, name = BMC) {
  await expect(link).toHaveAttribute('href', SUPPORT);
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(link).toHaveAttribute('aria-label', name);
}
/** The pictures have loaded from this site and are drawn at their own proportions. */
const drawn = (link: ReturnType<Page['locator']>, cls: 'sc-full' | 'sc-cup') => link.locator('img.' + cls).evaluate((el) => {
  const img = el as HTMLImageElement, r = img.getBoundingClientRect();
  return { ok: img.complete && img.naturalWidth > 0, local: new URL(img.src).host === location.host, alt: img.alt,
    ratio: Math.round((r.width / r.height) * 100) / 100, natural: Math.round((img.naturalWidth / img.naturalHeight) * 100) / 100 };
});
const ring = (link: ReturnType<Page['locator']>) => link.evaluate((el) => {
  const cs = getComputedStyle(el);
  return { on: el === document.activeElement && el.matches(':focus-visible'), style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) };
});
/** Run the circuit for long enough to count, then stop it. */
async function runOnce(page: Page, ms = 2300) {
  await page.locator('#hudRun').click();
  await expect(page.locator('body')).toHaveClass(/\brunning\b/);
  await page.waitForTimeout(ms);
  await page.locator('#hudRun').click();
  await expect(page.locator('body')).not.toHaveClass(/\brunning\b/);
}

test('Glass HUD, default: the Buy me a coffee button in the top bar with the right address, before Help and Sign in', async ({ page }) => {
  const { errors, outside } = await open(page, EDITOR, { auth: true, size: { width: 1800, height: 900 } });
  const link = page.locator('#hudBar #hudSupportCta');
  await expect(link).toBeVisible();
  await expectSupportLink(link);
  await expect(link.locator('.sc-full')).toBeVisible();
  await expect(link.locator('.sc-cup')).toBeHidden();
  const full = await drawn(link, 'sc-full');
  expect(full).toMatchObject({ ok: true, local: true, alt: '' });
  expect(Math.abs(full.ratio - full.natural)).toBeLessThan(0.03);
  expect((await link.boundingBox())!.height).toBe(34);
  await expect(link).toHaveAttribute('title', /microcontroller circuits \(ESP32, Raspberry Pi Pico, more boards coming\)/);
  await expect(page.getByRole('link', { name: BMC })).toHaveCount(1);
  const order = await page.evaluate(() => [...document.querySelectorAll('#hudBar > *')].map((el) => el.id).filter(Boolean));
  expect(order.indexOf('hudSupportCta')).toBeGreaterThan(order.indexOf('hudModes'));
  expect(order.indexOf('hudSupportCta')).toBe(order.indexOf('hudHelp') - 1);
  expect(order.indexOf('hudSupportCta')).toBeLessThan(order.indexOf('hudSignIn'));
  await expect(page.locator('#hudSupport')).toHaveCount(0);

  // Keyboard: reachable with Tab, with a visible ring.
  await page.locator('#hudTheme').focus();
  await page.keyboard.press('Tab');
  expect(await ring(link)).toMatchObject({ on: true, style: 'solid', width: 2 });

  // The page is not asked for anything on first load.
  await expect(page.locator('[data-support-cta-toast]')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('esp32lab.supportNudge'))).toBeNull();

  await settle(page);
  expect(await violations(page, '#hudBar')).toEqual([]);
  await shot(page, 'supportcta-hud-light-1800', { x: 0, y: 0, width: 1800, height: 120 });
  expect(outside).toEqual([]);
  expect(errors).toEqual([]);
});

test('Glass HUD, dark: the yellow button passes the accessibility scan', async ({ page }) => {
  await open(page, EDITOR, { theme: 'dark', size: { width: 1280, height: 800 } });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('#hudSupportCta .sc-full')).toBeVisible();
  await settle(page);
  expect(await violations(page, '#hudBar')).toEqual([]);
  await shot(page, 'supportcta-hud-dark-1280', { x: 0, y: 0, width: 1280, height: 160 });
});

test('with the footer links on too, the bar has one support button, not two', async ({ page }) => {
  await open(page, EDITOR, { switches: 'sponsor=1', size: { width: 1440, height: 900 } });
  await expect(page.locator('#hudSupportCta')).toBeVisible();
  await expect(page.locator('#hudSupport')).toHaveCount(0);
  await expect(page.locator('#legalFoot [data-sponsor="support"]')).toHaveAttribute('href', SUPPORT);   // the footer link is as it was
  await expect(page.locator('#legalFoot [data-sponsor="support"]')).toHaveAttribute('rel', 'noopener');
});

for (const [how, url, switches] of [['the switch', EDITOR, 'supportcta=0'], ['?supportcta=0', EDITOR.replace('#', '&supportcta=0#'), '']]) {
  test(`off by ${how}: no Support button, no menu entry, no note, and the bar is the one from before`, async ({ page }) => {
    const { errors } = await open(page, url, { switches, auth: true, size: { width: 1440, height: 900 } });
    await expect(page.locator(ANY)).toHaveCount(0);
    expect((await barState(page, '#hudBar')).ids).toEqual(['hudBoard', 'hudRun', 'hudBadge', 'hudExamples', 'hudCmdk', 'hudTheme', 'hudHelp', 'hudSignIn']);
    await runOnce(page);
    await page.waitForTimeout(2200);
    await expect(page.locator(ANY)).toHaveCount(0);
    expect(await page.evaluate(() => JSON.stringify([Object.keys(localStorage), Object.keys(sessionStorage)]))).not.toMatch(/supportNudge|supportcta/i);
    expect(errors).toEqual([]);
  });
}

test('off, with the footer links on: the footer\'s plain heart is back in the bar', async ({ page }) => {
  await open(page, EDITOR, { switches: 'sponsor=1,supportcta=0', size: { width: 1440, height: 900 } });
  await expect(page.locator('#hudSupport')).toBeVisible();
  await expect(page.locator(ANY)).toHaveCount(0);
});

test('off: the classic header, the home page and its More menu have no Support entry', async ({ page }) => {
  await open(page, '/?ui=0&ex=blink&resume=0', { switches: 'supportcta=0', size: { width: 1440, height: 900 } });
  await expect(page.locator(ANY)).toHaveCount(0);
  await open(page, '/?ui=6', { switches: 'home=1,supportcta=0', size: { width: 1440, height: 900 } });
  await expect(page.locator('#home')).toBeVisible();
  await page.locator('#homeMore').click();
  await expect(page.locator('#homeMoreMenu')).toBeVisible();
  await expect(page.locator(ANY)).toHaveCount(0);
});

for (const width of [360, 390, 420, 768, 1040, 1041, 1099, 1100, 1200, 1279, 1280, 1380, 1381, 1440, 1641, 1800]) {
  test(`Glass HUD bar at ${width}px with Sign in and a run in progress: same height as without the button, nothing overlaps or leaves`, async ({ page }) => {
    const widest = () => page.evaluate(() => {
      const s = document.getElementById('hudSignIn') as HTMLElement; s.hidden = false; s.textContent = 'Sign in';
      (document.getElementById('hudBadge') as HTMLElement).textContent = 'Running · QEMU';
    });
    await open(page, EDITOR.replace('#', '&supportcta=0#'), { auth: true, size: { width, height: 800 } });
    await widest();
    const off = await barState(page, '#hudBar');
    await open(page, EDITOR, { auth: true, size: { width, height: 800 } });
    await widest();
    const on = await barState(page, '#hudBar');
    expect(on.h).toBe(off.h);
    expect(on.overlap).toEqual([]);
    expect(on.out).toEqual(off.out);
    expect(on.badgeCut).toBe(off.badgeCut);
    expect(on.page).toBe(0);
    const link = page.locator('#hudSupportCta');
    // The narrowest phones, and phones under 420px that also show Sign in, keep it in the More sheet.
    // The one stretch of laptop widths (1041-1099px) where the first row is full during a run has no button either.
    if (width < 420 || (width > 1040 && width < 1100)) { await expect(link).toBeHidden(); return; }
    await expect(link).toBeVisible();
    await expectSupportLink(link);
    const box = (await link.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(width <= 720 ? 40 : 34);
    expect(box.width).toBeGreaterThanOrEqual(width <= 720 ? 40 : 34);
    const whole = width === 1280 || width === 1380 || width === 1800;
    await expect(link.locator('.sc-full')).toBeVisible({ visible: whole });
    await expect(link.locator('.sc-cup')).toBeVisible({ visible: !whole });
    expect(await drawn(link, whole ? 'sc-full' : 'sc-cup')).toMatchObject({ ok: true, local: true });
  });
}

test('home page: a Support button in the bar and the first entry of the More menu', async ({ page }) => {
  const { errors } = await open(page, '/?ui=6', { switches: 'home=1', theme: 'dark', size: { width: 1440, height: 900 } });
  await expect(page.locator('#home')).toBeVisible();
  const link = page.locator('#home .home-nav #homeSupportCta');
  await expect(link).toBeVisible();
  await expectSupportLink(link);
  await expect(link.locator('.sc-full')).toBeVisible();
  expect(await drawn(link, 'sc-full')).toMatchObject({ ok: true, local: true, alt: '' });
  const state = await barState(page, '#home .home-bar');
  expect(state).toMatchObject({ h: 58, overlap: [], out: [] });
  await link.focus();
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
  expect(await ring(link)).toMatchObject({ on: true, style: 'solid', width: 2 });

  await page.locator('#homeMore').click();
  const first = page.locator('#homeMoreMenu > *').first();
  await expect(first).toBeFocused();   // the menu opens with the keyboard on its first entry
  await expect(first).toHaveAttribute('data-support-cta', 'menu');
  await expectSupportLink(first);
  await expect(first).toBeVisible();
  await expect(first.locator('.sc-t')).toHaveText('Buy me a coffee');
  expect(await drawn(first, 'sc-cup')).toMatchObject({ ok: true, local: true });
  expect((await first.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await settle(page);
  expect(await violations(page, '#home .home-bar')).toEqual([]);
  await shot(page, 'supportcta-home-dark-1440', { x: 0, y: 0, width: 1440, height: 260 });
  expect(errors).toEqual([]);
});

for (const width of [360, 393, 768, 1020, 1280, 1399, 1400]) {
  test(`home page bar at ${width}px: the Support button does not push anything out or over anything`, async ({ page }) => {
    await open(page, '/?ui=6', { switches: 'home=1', theme: 'light', size: { width, height: 800 } });
    await expect(page.locator('#home')).toBeVisible();
    const state = await barState(page, '#home .home-bar');
    expect(state).toMatchObject({ overlap: [], out: [], h: width < 1020 ? 105 : 58 });
    const link = page.locator('#homeSupportCta');
    await expect(link).toBeVisible({ visible: width > 380 });
    if (width > 380) { const box = (await link.boundingBox())!; expect(box.width).toBeGreaterThanOrEqual(44); expect(box.height).toBeGreaterThanOrEqual(44); }
    if (width > 380) { await expect(link.locator('.sc-full')).toBeVisible({ visible: width >= 1400 }); await expect(link.locator('.sc-cup')).toBeVisible({ visible: width < 1400 }); }
  });
}

for (const theme of ['light', 'dark']) {
  test(`classic look, ${theme}: the cup before the connection light, and the header keeps its height`, async ({ page }) => {
    await open(page, '/?ui=0&ex=blink&resume=0&supportcta=0', { theme, size: { width: 1440, height: 900 } });
    const off = await barState(page, 'header#top');
    const { errors } = await open(page, '/?ui=0&ex=blink&resume=0', { theme, size: { width: 1440, height: 900 } });
    const on = await barState(page, 'header#top');
    expect(on.h).toBe(off.h);
    expect(on.overlap).toEqual(off.overlap);
    expect(on.out).toEqual(off.out);
    const link = page.locator('header#top [data-support-cta="classic"]');
    await expect(link).toBeVisible();
    await expectSupportLink(link);
    expect(await drawn(link, 'sc-cup')).toMatchObject({ ok: true, local: true });
    expect(await link.evaluate((el) => !!el.nextElementSibling && ['connDot', 'authSlot'].includes(el.nextElementSibling.id))).toBe(true);
    await settle(page);
    expect(await violations(page, '[data-support-cta="classic"]')).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('the note appears once, after a first run has stopped, and never again in this browser', async ({ page }) => {
  const { errors } = await open(page, EDITOR, { size: { width: 1440, height: 900 } });
  const note = page.locator('[data-support-cta-toast]');
  await expect(note).toHaveCount(0);                                   // not on first load

  // A run too short to have shown anything does not count.
  await runOnce(page, 300);
  await page.waitForTimeout(2200);
  await expect(note).toHaveCount(0);

  await page.locator('#hudRun').click();
  await expect(page.locator('body')).toHaveClass(/\brunning\b/);
  await page.waitForTimeout(2300);
  await expect(note).toHaveCount(0);                                   // never while the simulation runs
  await page.locator('#hudRun').click();
  await expect(note).toBeVisible();
  await expect(note).toHaveAttribute('role', 'status');
  await expect(note).toContainText('Enjoying Open Source Box? Help keep it free');
  await expectSupportLink(note.locator('a'), 'Support Open Source Box');
  await expect(note.locator('a')).toHaveText('Support');
  expect(await page.evaluate(() => localStorage.getItem('esp32lab.supportNudge'))).toBe('1');
  expect(await note.evaluate((el) => !el.contains(document.activeElement))).toBe(true);   // it does not take the keyboard
  await settle(page);
  expect(await violations(page, '[data-support-cta-toast]')).toEqual([]);
  await shot(page, 'supportcta-note-1440');

  // Keyboard: the link and the Dismiss button are reachable and ringed; Dismiss closes it.
  await note.locator('a').focus();
  await page.keyboard.press('Tab');
  expect(await ring(note.locator('.sc-toast-x'))).toMatchObject({ on: true, style: 'solid', width: 2 });
  await page.keyboard.press('Enter');
  await expect(note).toHaveCount(0);
  await expect(page.locator('#hudRun')).toBeFocused();   // the keyboard goes back to Run, not to the top of the page

  // A second run, and a reload followed by a run: no note.
  await runOnce(page);
  await page.waitForTimeout(2200);
  await expect(note).toHaveCount(0);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!(window as any).app?.cmd)).toBe(true);
  await runOnce(page);
  await page.waitForTimeout(2200);
  await expect(note).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('starting a run takes the note down, and Escape closes it from the keyboard', async ({ page }) => {
  await open(page, EDITOR, { size: { width: 1440, height: 900 } });
  const note = page.locator('[data-support-cta-toast]');
  await runOnce(page);
  await expect(note).toBeVisible();
  await page.locator('#hudRun').click();
  await expect(page.locator('body')).toHaveClass(/\brunning\b/);
  await expect(note).toHaveCount(0);
  await page.locator('#hudRun').click();

  await page.evaluate(() => localStorage.removeItem('esp32lab.supportNudge'));
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!(window as any).app?.cmd)).toBe(true);
  await runOnce(page);
  await expect(note).toBeVisible();
  await note.locator('a').focus();
  await page.keyboard.press('Escape');
  await expect(note).toHaveCount(0);
});

test.describe('phone', () => {
  const { defaultBrowserType: _skip, ...pixel } = devices['Pixel 5'];
  test.use(pixel);

  for (const look of ['ui=6', 'ui=0']) {
    test(`${look}: Support is the first entry of the More sheet, a full-width 44px target`, async ({ page }) => {
      const { errors } = await open(page, `/?${look}&ex=blink&resume=0`);
      await expect(page.locator('body')).toHaveClass(/\bm\b/);
      const first = page.locator('#mMore .m-more-b > *').first();
      await expect(first).toHaveAttribute('data-support-cta-group', 'phone');
      const link = first.locator('a');
      await expectSupportLink(link);
      await page.locator('#mMenu').click();
      await expect(page.locator('#mMore')).toBeVisible();
      await expect(link).toBeVisible();
      await expect(link.locator('.sc-t')).toHaveText('Buy me a coffee');
      const box = (await link.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThan(200);
      await settle(page);
      expect(await violations(page, '[data-support-cta-group]')).toEqual([]);
      if (look === 'ui=6') await shot(page, 'supportcta-phone-more');
      expect(errors).toEqual([]);
    });
  }

  test('Glass HUD phone: the cup alone in the top bar, named for screen readers', async ({ page }) => {
    await open(page, '/?ui=6&ex=blink&resume=0#workbench');
    const link = page.locator('#hudBar #hudSupportCta');
    await expect(link).toBeVisible();
    await expectSupportLink(link);
    await expect(link.locator('.sc-full')).toBeHidden();
    await expect(link.locator('.sc-cup')).toBeVisible();
    const box = (await link.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(40);
    expect(box.height).toBeGreaterThanOrEqual(40);
    expect(await barState(page, '#hudBar')).toMatchObject({ overlap: [], out: [], h: 148 });
    await shot(page, 'supportcta-hud-phone', { x: 0, y: 0, width: 393, height: 170 });
  });

  test('off: the phone has no Support entry in the bar or the More sheet', async ({ page }) => {
    await open(page, '/?ui=6&ex=blink&resume=0#workbench', { switches: 'supportcta=0' });
    await expect(page.locator(ANY)).toHaveCount(0);
  });
});
