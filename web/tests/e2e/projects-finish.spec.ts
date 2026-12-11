// The Projects screen, checked as a whole: every state at phone, tablet and desktop widths in both themes
// (nothing wider than the screen, targets large enough, the accessibility scan), and a keyboard-only run.
// Static files only; /api and /auth are stand-ins.
import fs from 'fs';
import path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page, type Route } from '@playwright/test';

const SHOTS = path.resolve(__dirname, '../../../hud-evidence');
type W = { app: any; Examples: any; clAuth: any };
const SIZES = [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1440, height: 900 }];

async function open(page: Page, o: { size: { width: number; height: number }; theme: string; down?: () => boolean }) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    return host === '127.0.0.1' || host === 'localhost' ? route.fallback() : route.abort();
  });
  await page.route(/127\.0\.0\.1:\d+\/(index\.html)?(\?[^#]*)?$/, async (route: Route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace('<head>', '<head>\n<meta name="features" content="projbrowser=1">\n<meta name="cl-auth" content="1">') });
  });
  await page.route('**/api/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  const rows = ['A long project name that has to wrap onto a second line in a narrow tile', 'Pico traffic light', 'Greenhouse'].map((name, i) => ({
    id: 'acc' + i, name, updated: 1790000000 - i * 86400,
    proj: { id: 'acc' + i, name, parts: [{ id: 'b', type: i === 1 ? 'pico' : 'esp32', x: 0, y: 0 }, { id: 'l', type: 'led', x: 220, y: 30 }], wires: [] },
  }));
  await page.route('**/auth/**', (route) => {
    const url = new URL(route.request().url()), tail = url.pathname.replace(/^.*\/auth\//, '');
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (tail === 'session') return json(200, { signed_in: true, display_name: 'Ada', provider: 'github', csrf: 'tok', providers: { github: true } });
    if (o.down && o.down()) return json(503, { ok: false, message: 'Your account could not be reached. Try again.' });
    if (tail === 'projects') {
      const archived = url.searchParams.get('archived') === '1', bodies = url.searchParams.get('bodies') === '1';
      const list = archived ? [] : rows.map((r) => (bodies ? r : { id: r.id, name: r.name, updated: r.updated }));
      return json(200, { projects: list, total: list.length, live_total: rows.length, archived_total: 0 });
    }
    return json(404, { ok: false });
  });
  await page.routeWebSocket(/\/api\//, (ws) => { ws.onMessage(() => {}); });
  await page.addInitScript((t) => { try { localStorage.setItem('esp32lab.theme', t); } catch (e) { /* ignore */ } }, o.theme);
  await page.setViewportSize(o.size);
  await page.goto('/?ui=0');
  await expect.poll(() => page.evaluate(() => !!(window as unknown as W).app?.cmd)).toBe(true);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).clAuth.getState().status)).toBe('ready');
  // Five projects on this device, one with a long name, one already archived.
  await page.evaluate(async () => {
    const w = window as unknown as W;
    const keys = Object.keys(w.Examples.EX).slice(0, 5);
    const names = ['Weather station with an unusually long name that wraps', 'Blink', 'Servo sweep', 'Door bell', 'Old experiment'];
    const ids = names.map((name, i) => { const p = w.Examples.EX[keys[i]](); delete p.example; p.name = name; return w.app.store.save(p); });
    const all = JSON.parse(localStorage.getItem('esp32lab.projects.v1') || '{}');
    ids.forEach((id, i) => { all[id].updated = Date.now() - (5 - i) * 60000; });
    localStorage.setItem('esp32lab.projects.v1', JSON.stringify(all));
    w.app.store.archiveMany([ids[4]]);
    await w.app.openProject(ids[1]);
    w.app.cmd.projects();
  });
  await expect(page.locator('#projDlg .pjb-open')).toHaveCount(4);
  return errors;
}
/** What is wrong with the screen as it stands: overflow, small targets, focus lost, accessibility findings. */
async function problems(page: Page, state: string): Promise<string[]> {
  const found: string[] = await page.evaluate(() => {
    const out: string[] = [];
    const dlg = document.getElementById('projDlg')!;
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const box = dlg.querySelector('.pjb-box') as HTMLElement;
    if (box.scrollWidth > box.clientWidth + 1) out.push('the screen is ' + (box.scrollWidth - box.clientWidth) + 'px wider than its box');
    const sheet = dlg.querySelector('#pjbVeil:not([hidden]) #pjbSheet') as HTMLElement | null;
    const scope = sheet || box;
    if (sheet) { const r = sheet.getBoundingClientRect(); if (r.left < -1 || r.right > vw + 1 || r.top < -1 || r.bottom > vh + 1) out.push('the box leaves the screen: ' + JSON.stringify([r.left, r.top, r.right, r.bottom].map(Math.round))); }
    const label = (n: Element) => (n.getAttribute('aria-label') || n.textContent || n.id || n.tagName).trim().slice(0, 40);
    for (const n of Array.from(scope.querySelectorAll('button, select, a[href], input:not([type=file])')) as HTMLElement[]) {
      if (n.offsetParent === null) continue;
      const r = (n.matches('input[type=checkbox]') && n.closest('label') ? n.closest('label')! : n).getBoundingClientRect();
      if (r.width < 24 || r.height < 24) out.push('target under 24px: ' + label(n) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
      if (r.right > vw + 1 || r.left < -1) out.push('off the side: ' + label(n));
      // Words cut off inside a button.
      if (n.tagName === 'BUTTON' && !n.classList.contains('pjb-open') && n.scrollWidth > n.clientWidth + 1) out.push('label cut off: ' + label(n));
    }
    // Nothing from the screen behind shows through an open box.
    if (sheet) {
      for (const tick of Array.from(dlg.querySelectorAll('.pjb-pick')) as HTMLElement[]) {
        const r = tick.getBoundingClientRect();
        if (r.bottom < 0 || r.top > vh) continue;
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (top && !top.closest('#pjbVeil')) { out.push('a tick shows on top of the box'); break; }
      }
    }
    if (!dlg.contains(document.activeElement)) out.push('focus is outside the screen: ' + (document.activeElement ? document.activeElement.tagName : 'none'));
    return out;
  });
  const scan = await new AxeBuilder({ page }).include('#projDlg').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  for (const v of scan.violations) found.push('axe ' + v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | '));
  return found.map((f) => state + ': ' + f);
}

for (const theme of ['light', 'dark']) {
  for (const size of SIZES) {
    test('every state at ' + size.width + 'px, ' + theme + ' theme', async ({ page }) => {
      test.setTimeout(120000);
      let down = false;
      const errors = await open(page, { size, theme, down: () => down });
      const bad: string[] = [];
      const snap = async (name: string) => {
        bad.push(...await problems(page, name));
        if (size.width === 390 || size.width === 1440) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'finish-' + name.replace(/\W+/g, '-') + '-' + size.width + '-' + theme + '.png') }); }
      };
      const tiles = page.locator('#projDlg .pjb-open'), sheet = page.locator('#pjbSheet');
      await snap('device tiles');
      await tiles.first().click();
      await snap('box');
      await sheet.locator('[data-a="rename"]').click();
      await snap('rename');
      await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
      await expect(page.locator('#pjbVeil')).toBeHidden();
      await page.locator('#projDlg [data-pick]').nth(0).click();
      await page.locator('#projDlg [data-pick]').nth(1).click();
      await snap('selection bar');
      await page.locator('#pjbBulk [data-a="none"]').click();
      await page.locator('#pjbViews [data-view="archive"]').click();
      await expect(tiles).toHaveCount(1);
      await snap('archive');
      await tiles.first().click();
      await sheet.locator('[data-a="purge"]').click();
      await snap('delete for good question');
      await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
      await page.locator('#pjbPlaces [data-place="account"]').click();
      await expect(tiles).toHaveCount(3);
      await expect(page.locator('#projDlg .pjb-well svg')).toHaveCount(3);
      await snap('account tiles');
      await tiles.first().click();
      await snap('account box');
      await page.keyboard.press('Escape');
      down = true;
      await page.locator('#pjbViews [data-view="archive"]').click();
      await expect(page.locator('#pjbEmpty [data-a="reload"]')).toBeVisible();
      await snap('account unreachable');
      expect(bad).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
}

test('keyboard only: open a box, step back, tick projects, act on them, and leave', async ({ page }) => {
  await open(page, { size: { width: 1280, height: 800 }, theme: 'light' });
  const active = () => page.evaluate(() => { const a = document.activeElement as HTMLElement; return (a.getAttribute('data-a') || a.id || a.tagName) + (a.getAttribute('data-pick') ? ':pick' : ''); });
  const ring = () => page.evaluate(() => { const s = getComputedStyle(document.activeElement!); return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2; });
  expect(await active(), 'the screen opens with focus on the first tile').toBe('box');
  await page.keyboard.press('Tab');
  expect(await ring(), 'keyboard focus is drawn').toBe(true);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator('#pjbSheet')).toBeVisible();
  expect(await active()).toBe('open');
  expect(await ring()).toBe(true);
  // Tab never leaves the box while it is open.
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement!.closest('#pjbSheet'))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('#pjbVeil')).toBeHidden();
  expect(await active(), 'focus returns to the tile').toBe('box');
  // The tick sits just before the tile in the tab order.
  await page.keyboard.press('Shift+Tab');
  expect(await active()).toBe('INPUT:pick');
  expect(await ring()).toBe(true);
  await page.keyboard.press('Space');
  await expect(page.locator('#pjbCount')).toHaveText('1 project selected');
  await page.keyboard.press('Control+a');
  await expect(page.locator('#pjbCount')).toHaveText('4 projects selected');
  // Tab on to the bar of actions and make copies with Enter.
  for (let i = 0; i < 40 && (await active()) !== 'bulk-copy'; i++) await page.keyboard.press('Tab');
  expect(await active()).toBe('bulk-copy');
  await page.keyboard.press('Enter');
  await expect(page.locator('#pjbStatus')).toContainText('Made 4 copies.');
  await expect(page.locator('#projDlg .pjb-open')).toHaveCount(8);
  expect(await page.evaluate(() => !!document.activeElement!.closest('#projDlg')), 'focus stays in the screen after the action').toBe(true);
  // Reach the place switch and the views with the keyboard.
  for (let i = 0; i < 40 && (await active()) !== 'place'; i++) await page.keyboard.press('Shift+Tab');
  expect(await active()).toBe('place');
  await page.keyboard.press('Escape');
  await expect(page.locator('#projDlg')).toBeHidden();
  expect(await page.evaluate(() => document.activeElement !== document.body), 'focus lands somewhere on the page').toBe(true);
});

test('test site on a phone: the pinned banner does not cover the title or the Close button', async ({ page }) => {
  await open(page, { size: { width: 390, height: 844 }, theme: 'dark' });
  // The banner as the test site's looks pin it: fixed to the top, above every layer. Then open the screen afresh.
  await page.evaluate(() => {
    const w = window as unknown as { ProjectsBrowser: any; app: any };
    w.ProjectsBrowser.close();
    const st = document.createElement('style');
    st.textContent = '#stageBanner{display:flex!important;position:fixed!important;top:0;left:0;right:0;height:56px;z-index:80}';
    document.head.appendChild(st);
    w.app.cmd.projects();
  });
  expect(await page.evaluate(() => Math.round(document.getElementById('projDlg')!.getBoundingClientRect().top))).toBe(56);
  const onTop = await page.evaluate(() => ['.pjb-close', '#pjbTitle'].map((sel) => {
    const el = document.querySelector('#projDlg ' + sel)!, r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && (hit === el || el.contains(hit));
  }));
  expect(onTop).toEqual([true, true]);
  await page.locator('#projDlg .pjb-close').click();
  await expect(page.locator('#projDlg')).toBeHidden();
});

test('reduced motion: the screen does not animate', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, { size: { width: 1280, height: 800 }, theme: 'light' });
  expect(await page.evaluate(() => getComputedStyle(document.getElementById('projDlg')!).animationName)).toBe('none');
});
