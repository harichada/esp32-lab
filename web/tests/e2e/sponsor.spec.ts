// Support button and social links, behind the "sponsor" switch (SPONSOR_UI). Off: the page is as it was.
// On (?sponsor=1 or the switch): correct links in the footer, a heart in the Glass HUD bar, and on a phone
// the links live in the More sheet where they cannot cover the canvas or the phone bar.
// Static files only: /api and the run socket are mocked, and every other host is blocked.
import fs from 'fs';
import path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, devices, type Page, type Route } from '@playwright/test';

const SHOTS = path.resolve(__dirname, '../../../hud-evidence');
const SUPPORT = 'https://buymeacoffee.com/opensourcebox';
const SOCIAL = [
  ['youtube', 'https://www.youtube.com/@opensourceboxhq', 'YouTube (opens in a new tab)'],
  ['x', 'https://x.com/opensourceboxla', 'X (opens in a new tab)'],
  ['reddit', 'https://www.reddit.com/user/opensourcebox', 'Reddit (opens in a new tab)'],
  ['hackster', 'https://www.hackster.io/opensourcebox', 'Hackster (opens in a new tab)'],
  ['contact', 'mailto:hello@opensourcebox.com', 'Email hello@opensourcebox.com'],
];

async function open(page: Page, url: string, o: { switches?: string; size?: { width: number; height: number } } = {}) {
  const errors: string[] = [];
  const outside: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    if (host === '127.0.0.1' || host === 'localhost') return route.fallback();
    outside.push(route.request().url());
    return route.abort();
  });
  // This file is about the "sponsor" switch by itself, so the Support call to action (its own switch, on by
  // default, covered in supportcta.spec.ts) is turned off here: the bar then shows the footer's plain heart.
  const switches = [o.switches, 'supportcta=0'].filter(Boolean).join(',');
  await page.route(/127\.0\.0\.1:\d+\/(index\.html)?(\?[^#]*)?$/, async (route: Route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace('<head>', '<head>\n<meta name="features" content="' + switches + '">') });
  });
  await page.route('**/auth/session', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ signed_in: false, providers: {}, csrf: '', display_name: '' }),
  }));
  await page.route('**/api/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  await page.routeWebSocket(/\/api\//, (ws) => { ws.onMessage(() => {}); });
  if (o.size) await page.setViewportSize(o.size);
  await page.goto(url);
  await expect.poll(() => page.evaluate(() => !!(window as any).app?.cmd)).toBe(true);
  return { errors, outside };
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
async function expectRow(page: Page, row: string) {
  const links = page.locator(row + ' a[data-sponsor]');
  await expect(links).toHaveCount(SOCIAL.length + 1);
  const support = links.nth(0);
  await expect(support).toHaveAttribute('href', SUPPORT);
  await expect(support).toHaveAttribute('target', '_blank');
  await expect(support).toHaveAttribute('rel', 'noopener');
  await expect(support).toHaveAttribute('aria-label', 'Support Open Source Box (opens in a new tab)');
  for (const [i, [id, href, name]] of SOCIAL.entries()) {
    const a = links.nth(i + 1);
    await expect(a).toHaveAttribute('data-sponsor', id);
    await expect(a).toHaveAttribute('href', href);
    await expect(a).toHaveAttribute('aria-label', name);
    if (href.startsWith('https:')) {
      await expect(a).toHaveAttribute('target', '_blank');
      await expect(a).toHaveAttribute('rel', 'noopener');
    }
    await expect(a).toBeVisible();
  }
}
const footState = (page: Page) => page.evaluate(() => {
  const foot = document.querySelector('#legalFoot') as HTMLElement;
  const bar = document.querySelector('#hudBar') as HTMLElement | null;
  return {
    footHtml: foot.innerHTML, footH: Math.round(foot.getBoundingClientRect().height),
    barH: bar ? Math.round(bar.getBoundingClientRect().height) : 0,
    barIds: bar ? [...bar.children].map((c) => c.id || c.className) : [],
    marked: document.querySelectorAll('[data-sponsor],[data-sponsor-row],.sp-row,.sp-link,#hudSupport').length,
  };
});

for (const [look, url] of [['Glass HUD', '/?ui=6&ex=blink&resume=0#workbench'], ['classic', '/?ui=0&ex=blink&resume=0']]) {
  test(`${look}, switch off: no support or social markup anywhere and the footer is untouched`, async ({ page }) => {
    const { errors } = await open(page, url, { size: { width: 1440, height: 900 } });
    const s = await footState(page);
    expect(s.marked).toBe(0);
    expect(s.footH).toBe(22);
    expect(s.barIds).not.toContain('hudSupport');
    expect(s.footHtml).toMatch(/<span class="lf-links"><a href="help\/index\.html" target="_blank" rel="noopener">Help<\/a><a href="notices\.html" target="_blank" rel="noopener">Open-source notices<\/a><\/span>$/);
    await shot(page, 'sponsor-off-' + (look === 'classic' ? 'classic' : 'hud') + '-1440');
    expect(errors).toEqual([]);
  });
}

test('?sponsor=0 hides the links even when the server switch is on, and the choice is not stored', async ({ page }) => {
  await open(page, '/?ui=6&ex=blink&resume=0&sponsor=0#workbench', { switches: 'sponsor=1', size: { width: 1440, height: 900 } });
  expect((await footState(page)).marked).toBe(0);
  const stored = await page.evaluate(() => JSON.stringify([Object.keys(localStorage), Object.keys(sessionStorage), document.cookie]));
  expect(stored).not.toMatch(/sponsor/i);
});

test('the server switch alone shows the links', async ({ page }) => {
  await open(page, '/?ui=6&ex=blink&resume=0#workbench', { switches: 'sponsor=1', size: { width: 1440, height: 900 } });
  await expectRow(page, '#legalFoot [data-sponsor-row="foot"]');
  await expect(page.locator('#hudSupport')).toBeVisible();
});

test('Glass HUD, ?sponsor=1: footer links, a heart beside Help, keyboard reachable, no accessibility violations, no outside requests', async ({ page }) => {
  const off = await (async () => {
    await open(page, '/?ui=6&ex=blink&resume=0#workbench', { size: { width: 1440, height: 900 } });
    return footState(page);
  })();
  const { errors, outside } = await open(page, '/?ui=6&ex=blink&resume=0&sponsor=1#workbench', { size: { width: 1440, height: 900 } });
  await expectRow(page, '#legalFoot [data-sponsor-row="foot"]');
  const on = await footState(page);
  expect(on.footH).toBe(off.footH);
  expect(on.barH).toBe(off.barH);

  const heart = page.locator('#hudSupport');
  await expect(heart).toBeVisible();
  await expect(heart).toHaveAttribute('href', SUPPORT);
  await expect(heart).toHaveAttribute('target', '_blank');
  await expect(heart).toHaveAttribute('rel', 'noopener');
  await expect(heart).toHaveAttribute('aria-label', 'Support Open Source Box (opens in a new tab)');
  const order = await page.evaluate(() => [...document.querySelectorAll('#hudBar > *')].map((c) => c.id));
  expect(order.indexOf('hudSupport')).toBe(order.indexOf('hudHelp') - 1);

  // Nothing in the bar is pushed out of it, and the heart is a full-size target.
  const fit = await page.evaluate(() => {
    const bar = document.querySelector('#hudBar') as HTMLElement; const b = bar.getBoundingClientRect();
    const out = [...bar.children].filter((c) => c.id !== 'hudTrace').filter((c) => {
      const r = c.getBoundingClientRect();
      return r.width > 0 && (r.left < b.left - 0.5 || r.right > b.right + 0.5 || r.top < b.top - 0.5 || r.bottom > b.bottom + 0.5);
    }).map((c) => c.id);
    const h = (document.querySelector('#hudSupport') as HTMLElement).getBoundingClientRect();
    return { out, w: h.width, h: h.height, overflow: bar.scrollWidth - bar.clientWidth };
  });
  expect(fit.out).toEqual([]);
  expect(fit.overflow).toBeLessThanOrEqual(0);
  expect(fit.w).toBeGreaterThanOrEqual(24);
  expect(fit.h).toBeGreaterThanOrEqual(24);

  // The links never sit over the canvas.
  const clash = await page.evaluate(() => {
    const stage = (document.querySelector('#stage') as HTMLElement).getBoundingClientRect();
    return [...document.querySelectorAll('[data-sponsor]')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.left < stage.right && r.right > stage.left && r.top < stage.bottom && r.bottom > stage.top;
    }).length;
  });
  expect(clash).toBe(0);

  // Every link takes keyboard focus and shows it.
  for (const sel of ['#hudSupport', '#legalFoot [data-sponsor="support"]', '#legalFoot [data-sponsor="youtube"]', '#legalFoot [data-sponsor="contact"]']) {
    await page.locator(sel).focus();
    await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
    const seen = await page.locator(sel).evaluate((el) => el === document.activeElement && el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none');
    expect(seen, sel).toBe(true);
  }
  // Footer targets: at least 24px wide and spaced so neighbours do not crowd each other.
  const sizes = await page.evaluate(() => [...document.querySelectorAll('#legalFoot a[data-sponsor]')].map((a) => {
    const r = a.getBoundingClientRect(); return { w: r.width, cx: r.left + r.width / 2 };
  }));
  for (const [i, s] of sizes.entries()) {
    expect(s.w).toBeGreaterThanOrEqual(24);
    if (i) expect(s.cx - sizes[i - 1].cx).toBeGreaterThanOrEqual(24);
  }

  await settle(page);
  expect(await violations(page, '#legalFoot', '#hudBar')).toEqual([]);
  await shot(page, 'sponsor-on-hud-1440');
  expect(outside).toEqual([]);
  expect(errors).toEqual([]);
});

for (const width of [1280, 1100, 1040, 900]) {
  test(`Glass HUD at ${width}px, ?sponsor=1: the top bar keeps its height and nothing leaves it`, async ({ page }) => {
    await open(page, '/?ui=6&ex=blink&resume=0#workbench', { size: { width, height: 800 } });
    const off = await footState(page);
    await open(page, '/?ui=6&ex=blink&resume=0&sponsor=1#workbench', { size: { width, height: 800 } });
    const on = await footState(page);
    expect(on.barH).toBe(off.barH);
    expect(on.footH).toBe(off.footH);
    const out = await page.evaluate(() => {
      const bar = document.querySelector('#hudBar') as HTMLElement; const b = bar.getBoundingClientRect();
      return [...bar.children].filter((c) => c.id !== 'hudTrace').filter((c) => {
        const r = c.getBoundingClientRect();
        return r.width > 0 && (r.left < b.left - 0.5 || r.right > b.right + 0.5 || r.bottom > b.bottom + 0.5);
      }).map((c) => c.id);
    });
    expect(out).toEqual([]);
    await expect(page.locator('#hudSupport')).toBeVisible({ visible: width >= 1280 });
    await expectRow(page, '#legalFoot [data-sponsor-row="foot"]');
    const foot = await page.evaluate(() => {
      const f = (document.querySelector('#legalFoot') as HTMLElement).getBoundingClientRect();
      return [...document.querySelectorAll('#legalFoot a')].every((a) => { const r = a.getBoundingClientRect(); return r.left >= f.left && r.right <= f.right + 0.5; });
    });
    expect(foot, 'every footer link is inside the footer').toBe(true);
  });
}

for (const theme of ['light', 'dark']) {
  test(`classic, ${theme}, ?sponsor=1: footer links only, the header is unchanged, no accessibility violations`, async ({ page }) => {
    await page.addInitScript((t) => { try { localStorage.setItem('esp32lab.theme', t); } catch (e) { /* ignore */ } }, theme);
    await open(page, '/?ui=0&ex=blink&resume=0', { size: { width: 1280, height: 800 } });
    const before = await page.evaluate(() => [...document.querySelectorAll('header#top *')].length);
    const { errors } = await open(page, '/?ui=0&ex=blink&resume=0&sponsor=1', { size: { width: 1280, height: 800 } });
    await expectRow(page, '#legalFoot [data-sponsor-row="foot"]');
    await expect(page.locator('#hudSupport')).toHaveCount(0);
    expect(await page.evaluate(() => [...document.querySelectorAll('header#top *')].length)).toBe(before);
    expect(await page.locator('header#top [data-sponsor]').count()).toBe(0);
    await settle(page);
    expect(await violations(page, '#legalFoot')).toEqual([]);
    await shot(page, 'sponsor-on-classic-' + theme);
    expect(errors).toEqual([]);
  });
}

test('home page, switch on: the links sit in the home footer and pass the accessibility scan', async ({ page }) => {
  await open(page, '/?ui=6', { switches: 'home=1,sponsor=1', size: { width: 1440, height: 900 } });
  await expect(page.locator('#home')).toBeVisible();
  await expectRow(page, '#home .home-end [data-sponsor-row="home"]');
  await settle(page);
  expect(await violations(page, '#home .home-end')).toEqual([]);
  await page.locator('#home .home-end').scrollIntoViewIfNeeded();
  await shot(page, 'sponsor-on-home');
});

test('home page, switch off: the home footer has no links', async ({ page }) => {
  await open(page, '/?ui=6', { switches: 'home=1', size: { width: 1440, height: 900 } });
  await expect(page.locator('#home')).toBeVisible();
  await expect(page.locator('#home [data-sponsor]')).toHaveCount(0);
});

test.describe('phone', () => {
  const { defaultBrowserType: _skip, ...pixel } = devices['Pixel 5'];
  test.use(pixel);
  const boxes = (page: Page) => page.evaluate(() => {
    const box = (sel: string) => { const el = document.querySelector(sel) as HTMLElement | null; if (!el) return null; const r = el.getBoundingClientRect(); return r.width && r.height ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null; };
    const shown = [...document.querySelectorAll('[data-sponsor]')].map((el) => {
      const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      const hit = r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
      return { id: el.getAttribute('data-sponsor'), l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, onTop: !!hit && (hit === el || el.contains(hit)) };
    });
    return { stage: box('#stage'), dial: box('#mDial'), run: box('#mIgnite'), shown, body: document.body.className };
  });

  for (const look of ['ui=6', 'ui=0']) {
    test(`${look}, ?sponsor=1: nothing covers the canvas or the phone bar; the links are in the More sheet as 44px targets`, async ({ page }) => {
      const { errors } = await open(page, `/?${look}&ex=blink&resume=0&sponsor=1`);
      await expect(page.locator('body')).toHaveClass(/\bm\b/);
      const closed = await boxes(page);
      expect(closed.stage).not.toBeNull();
      expect(closed.shown.filter((s) => s.onTop), 'no support or social link is on screen while the sheet is closed').toEqual([]);
      await expect(page.locator('#hudSupport')).toBeHidden();
      await shot(page, 'sponsor-on-phone-' + (look === 'ui=6' ? 'hud' : 'classic'));

      await page.locator('#mMenu').click();
      await expect(page.locator('#mMore')).toBeVisible();
      await page.locator('#mMore [data-sponsor-row="phone"]').scrollIntoViewIfNeeded();
      await settle(page);
      await expectRow(page, '#mMore [data-sponsor-row="phone"]');
      const open_ = await boxes(page);
      const inSheet = open_.shown.filter((s) => s.onTop);
      expect(inSheet.length).toBe(SOCIAL.length + 1);
      const sheet = await page.locator('#mMore').boundingBox();
      for (const s of inSheet) {
        expect(s.h, s.id + ' height').toBeGreaterThanOrEqual(44);
        expect(s.w, s.id + ' width').toBeGreaterThanOrEqual(44);
        expect(s.l).toBeGreaterThanOrEqual(sheet!.x - 0.5);
        expect(s.r).toBeLessThanOrEqual(sheet!.x + sheet!.width + 0.5);
        for (const bar of [open_.dial, open_.run]) {
          if (!bar) continue;
          const overlap = s.l < bar.r && s.r > bar.l && s.t < bar.b && s.b > bar.t;
          expect(overlap, s.id + ' does not sit over the phone bar').toBe(false);
        }
      }
      await expect(page.locator('#mMore [data-sponsor="youtube"] .sp-t')).toHaveText('YouTube');
      expect(await violations(page, '#mMore .m-legal')).toEqual([]);
      await shot(page, 'sponsor-on-phone-more-' + (look === 'ui=6' ? 'hud' : 'classic'));
      expect(errors).toEqual([]);
    });
  }

  test('switch off: the phone has no support or social markup, in the page or the More sheet', async ({ page }) => {
    await open(page, '/?ui=6&ex=blink&resume=0');
    await page.locator('#mMenu').click();
    await expect(page.locator('#mMore')).toBeVisible();
    await expect(page.locator('[data-sponsor],[data-sponsor-row],#hudSupport')).toHaveCount(0);
    await expect(page.locator('#mMore .m-legal small')).toContainText('Open Source Box');
    await shot(page, 'sponsor-off-phone');
  });
});
