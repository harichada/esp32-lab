// Afterglow desktop workbench: slim header rows, no second "Sign in", and the canvas tools on the bottom tray.
// Static files only; /api and /auth are mocked.
import { test, expect, type Page, type Route } from '@playwright/test';

type Box = { left: number; top: number; right: number; bottom: number; width: number; height: number };
const TOOLS = ['#hudPartsBtn', '#bMissions', '#bUndo', '#bRedo', '#bRot', '#bDel', '#selWireColor', '#hudViewSwitch button', '#hudInspBtn'];

async function open(page: Page, size: { width: number; height: number }) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    return host === '127.0.0.1' || host === 'localhost' ? route.fallback() : route.abort();
  });
  await page.route(/127\.0\.0\.1:\d+\/(index\.html)?(\?[^#]*)?$/, async (route: Route) => {
    const res = await route.fetch();
    // The Afterglow look and the sign-in flag, added to the page the way the server does.
    const skin = '\n<meta name="skin" content="afterglow"><link rel="stylesheet" data-skin-css="afterglow" href="css/afterglow/afterglow.css"><script src="js/afterglow/skin.js"></script>';
    const html = (await res.text()).replace('<head>', '<head>\n<meta name="cl-auth" content="1"><meta name="features" content="missions=1">').replace('</head>', skin + '\n</head>');
    await route.fulfill({ response: res, body: html });
  });
  await page.route('**/api/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  await page.route('**/auth/session', (route) => route.fulfill({ json: { signed_in: false, csrf: '', provider: '', display_name: '', providers: { google: true, github: true, email: false }, limits: { import_batch: 40, import_bytes: 1000000, project_bytes: 100000 } } }));
  await page.routeWebSocket(/\/api\//, (ws) => { ws.onMessage(() => {}); });
  await page.setViewportSize(size);
  await page.goto('/?ui=6&ex=blink#workbench');
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { app: any }).app?.cmd)).toBe(true);
  if (size.width > 820) await expect(page.locator('.canvas-tools #hudViewSwitch')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-skin'))).toBe('afterglow');
  return errors;
}
const box = (page: Page, sel: string) => page.evaluate((s) => {
  const r = document.querySelector(s)!.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
}, sel) as Promise<Box>;
/** Every tool that is shown is inside the window and is what a click at its middle would reach. */
async function reachable(page: Page) {
  return page.evaluate((sels) => {
    const bad: string[] = [];
    for (const sel of sels) for (const el of Array.from(document.querySelectorAll('.canvas-tools ' + sel))) {
      const h = el as HTMLElement;
      if (!h.offsetParent) continue;
      const r = h.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const inside = r.left >= 0 && r.right <= innerWidth + 0.5 && r.top >= 0 && r.bottom <= innerHeight + 0.5;
      if (!inside || !hit || !(hit === h || h.contains(hit) || hit.contains(h) && hit.closest('.canvas-tools'))) bad.push(sel + ' ' + Math.round(r.left) + ',' + Math.round(r.top));
      if (r.height < 24 || r.width < 24) bad.push(sel + ' is smaller than 24px');
    }
    return bad;
  }, TOOLS);
}
const overlap = (a: Box, b: Box) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

test('the header rows are slim and touch, and only the top bar offers Sign in', async ({ page }) => {
  const errors = await open(page, { width: 1440, height: 900 });
  const bar = await box(page, '#hudBar'), row = await box(page, 'header#top');
  expect(bar.height).toBeLessThanOrEqual(52);
  expect(row.height).toBeLessThanOrEqual(40);
  expect(Math.abs(row.top - bar.bottom)).toBeLessThanOrEqual(1);
  await expect(page.locator('#hudSignIn')).toBeVisible();
  await expect(page.locator('#bSignIn')).toBeHidden();
  // The controls of both rows keep a comfortable size.
  const small = await page.evaluate(() => Array.from(document.querySelectorAll('#hudBar button, #hudBar a, #hudBar select, header#top button'))
    .filter((n) => (n as HTMLElement).offsetParent).map((n) => { const r = n.getBoundingClientRect(); return { id: n.id || n.textContent!.trim().slice(0, 12), w: r.width, h: r.height }; })
    .filter((b) => b.w < 24 || b.h < 24));
  expect(small).toEqual([]);
  // The top bar's button opens the sign-in window, and Escape puts the keyboard back on it.
  await page.locator('#hudSignIn').click();
  await expect(page.locator('#authDlg')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#authDlg')).toBeHidden();
  expect(await page.evaluate(() => document.activeElement && document.activeElement.id)).toBe('hudSignIn');
  expect(errors).toEqual([]);
});

for (const width of [860, 1024, 1200]) {
  test('at ' + width + 'px the tools rest on the bottom tray and nothing covers them', async ({ page }) => {
    const errors = await open(page, { width, height: 900 });
    const tools = await box(page, '.canvas-tools'), dock = await box(page, '#dock'), stage = await box(page, '#stageWrap');
    expect(tools.bottom).toBeLessThanOrEqual(dock.top);
    expect(dock.top - tools.bottom).toBeLessThanOrEqual(8);
    expect(tools.top - stage.top, 'the tools are in the lower half of the canvas').toBeGreaterThan(stage.height / 2);
    expect(await reachable(page)).toEqual([]);
    expect(overlap(tools, await box(page, '.hint'))).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}

test('the text tools are icon-only, and each keeps its name and a tip', async ({ page }) => {
  await open(page, { width: 1440, height: 900 });
  const tools = await page.evaluate(() => Array.from(document.querySelectorAll('.canvas-tools :is(#hudPartsBtn,#bMissions,#hudInspBtn,#hudViewSwitch button)')).map((b) => {
    const r = b.getBoundingClientRect(), svg = b.querySelector('svg')!, word = b.querySelector('span')!.getBoundingClientRect();
    return { name: b.textContent!.trim(), tip: b.getAttribute('title') || '', w: Math.round(r.width), art: Math.round(svg.getBoundingClientRect().width), artShown: getComputedStyle(svg).display !== 'none', word: Math.round(word.width) };
  }));
  expect(tools.map((t) => t.name)).toEqual(['Search parts', 'Missions', '2D', 'Sch', '3D', 'Breadboard', 'Inspector']);
  for (const t of tools) {
    expect(t.tip, t.name + ' has a tip').not.toBe('');
    expect(t.w, t.name + ' is icon-sized').toBeLessThanOrEqual(32);
    expect(t.artShown && t.art >= 12, t.name + ' shows its picture').toBe(true);
    expect(t.word, t.name + ' does not draw its word').toBeLessThanOrEqual(1);
  }
  await expect(page.getByRole('button', { name: 'Inspector' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Breadboard' })).toBeVisible();
});

for (const width of [1280, 1440, 1920]) test('at ' + width + 'px the tools share the line of the Code tabs, and step up when the tray opens', async ({ page }) => {
  const errors = await open(page, { width, height: 1000 });
  let tools = await box(page, '.canvas-tools'), dock = await box(page, '#dock');
  expect(Math.abs((tools.top + tools.bottom) / 2 - (dock.top + dock.bottom) / 2)).toBeLessThanOrEqual(1);
  expect(tools.left).toBeGreaterThanOrEqual(dock.right);
  expect(await reachable(page)).toEqual([]);
  // The tools still work from there.
  await page.locator('#hudViewSwitch button', { hasText: /^sch$/i }).click();
  await expect.poll(() => page.evaluate(() => document.body.getAttribute('data-hud-view'))).toBe('sch');
  await page.locator('#hudViewSwitch button', { hasText: /^2d$/i }).click();
  await expect.poll(() => page.evaluate(() => document.body.getAttribute('data-hud-view'))).toBe('2d');
  // Open the tray: it takes the full width, and the tools rest on top of it.
  await page.locator('#hudDockToggle').click();
  await expect.poll(() => page.evaluate(() => document.body.getAttribute('data-hud-dock'))).not.toBe('closed');
  await expect.poll(async () => (await box(page, '#dock')).width).toBeGreaterThan(width - 40);
  await expect.poll(async () => { const t = await box(page, '.canvas-tools'), d = await box(page, '#dock'); return d.top - t.bottom; }).toBeGreaterThanOrEqual(0);
  tools = await box(page, '.canvas-tools'); dock = await box(page, '#dock');
  expect(dock.top - tools.bottom).toBeLessThanOrEqual(8);
  expect(await reachable(page)).toEqual([]);
  expect(overlap(tools, await box(page, '.hint'))).toBe(false);
  expect(errors).toEqual([]);
});

for (const width of [1024, 1440]) {
  test('at ' + width + 'px the tools stay where they are while the compile strip shows', async ({ page }) => {
    await open(page, { width, height: 1000 });
    const before = await box(page, '.canvas-tools');
    await page.evaluate(() => { document.getElementById('compileStrip')!.hidden = false; });
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('.canvas-tools')!).transform)).toBe('none');
    const after = await box(page, '.canvas-tools');
    expect(Math.round(after.top)).toBe(Math.round(before.top));
    expect(await reachable(page)).toEqual([]);
  });
}

test('the sign-in window hands the keyboard back even when the click did not focus the button', async ({ page }) => {
  await open(page, { width: 1440, height: 900 });
  // What Safari does: the click reaches the button, focus stays on the page.
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); document.getElementById('hudSignIn')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await expect(page.locator('#authDlg')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#authDlg')).toBeHidden();
  expect(await page.evaluate(() => document.activeElement && document.activeElement.id)).toBe('hudSignIn');
});

test('a phone keeps its own layout', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = await open(page, { width: 390, height: 844 });
  expect(await page.evaluate(() => document.body.classList.contains('m'))).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});
