// The Projects screen: tiles with circuit pictures, the action box, and the archive that stands in for delete.
// Static files only; /api is mocked.
import fs from 'fs';
import path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page, type Route } from '@playwright/test';

const SHOTS = path.resolve(__dirname, '../../../hud-evidence');
type W = { app: any; Examples: any; ProjectsBrowser: any; Projects: any };

async function open(page: Page, url: string, o: { switches?: string; size?: { width: number; height: number }; theme?: string; skin?: boolean } = {}) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    return host === '127.0.0.1' || host === 'localhost' ? route.fallback() : route.abort();
  });
  const switches = o.switches == null ? 'projbrowser=1' : o.switches;
  await page.route(/127\.0\.0\.1:\d+\/(index\.html)?(\?[^#]*)?$/, async (route: Route) => {
    const res = await route.fetch();
    // The Afterglow look, added to the page the way the server does when SIM_THEME=afterglow.
    const skin = o.skin ? '\n<meta name="skin" content="afterglow"><link rel="stylesheet" data-skin-css="afterglow" href="css/afterglow/afterglow.css"><script src="js/afterglow/skin.js"></script>' : '';
    const html = (await res.text()).replace('<head>', '<head>' + (switches ? '\n<meta name="features" content="' + switches + '">' : '')).replace('</head>', skin + '\n</head>');
    await route.fulfill({ response: res, body: html });
  });
  await page.route('**/api/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  await page.routeWebSocket(/\/api\//, (ws) => { ws.onMessage(() => {}); });
  if (o.theme) await page.addInitScript((t) => { try { localStorage.setItem('esp32lab.theme', t); } catch (e) { /* ignore */ } }, o.theme);
  await page.setViewportSize(o.size || { width: 1440, height: 900 });
  await page.goto(url);
  await expect.poll(() => page.evaluate(() => !!(window as unknown as W).app?.cmd)).toBe(true);
  return errors;
}
/** Save three example circuits as the visitor's own projects and open the last one. Returns their ids. */
async function seed(page: Page, names = ['Weather station', 'Blink', 'Servo sweep']) {
  return page.evaluate(async (list) => {
    const w = window as unknown as W;
    const keys = Object.keys(w.Examples.EX).filter((k) => !/^pico-/.test(k)).slice(0, list.length);
    const ids: string[] = [];
    list.forEach((name, i) => { const p = w.Examples.EX[keys[i]](); delete p.example; p.name = name; ids.push(w.app.store.save(p)); });
    // Saved in the same instant: give each its own time, oldest first, so "last changed" has one answer.
    const all = JSON.parse(localStorage.getItem('esp32lab.projects.v1') || '{}');
    ids.forEach((id, i) => { all[id].updated = Date.now() - (list.length - i) * 60000; });
    localStorage.setItem('esp32lab.projects.v1', JSON.stringify(all));
    await w.app.openProject(ids[ids.length - 1]);
    return ids;
  }, names);
}
const show = (page: Page) => page.evaluate(() => (window as unknown as W).app.cmd.projects());
const tiles = (page: Page) => page.locator('#projDlg .pjb-open');
const names = (page: Page) => page.locator('#projDlg .pjb-name').allTextContents();
async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: false });
}
async function axe(page: Page) {
  const found = await new AxeBuilder({ page }).include('#projDlg').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(found.violations.map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).join(' | '))).toEqual([]);
}

test('switch off: the Projects button opens the window it always did', async ({ page }) => {
  await open(page, '/?ui=0', { switches: '' });
  await show(page);
  await expect(page.locator('#projDlg .modal-box')).toBeVisible();
  await expect(page.locator('#projDlg.pjb')).toHaveCount(0);
  expect(await page.evaluate(() => typeof (window as unknown as W).ProjectsBrowser)).toBe('undefined');
});

test('each project is a tile with a picture of its circuit; the open project is marked', async ({ page }) => {
  const errors = await open(page, '/?ui=0');
  await seed(page);
  await show(page);
  await expect(page.locator('#projDlg.pjb')).toBeVisible();
  await expect(tiles(page)).toHaveCount(3);
  expect(await names(page)).toEqual(['Servo sweep', 'Blink', 'Weather station']);
  await expect(page.locator('#projDlg .pjb-well svg')).toHaveCount(3);
  await expect(page.locator('#projDlg .is-current .pjb-name')).toHaveText('Servo sweep');
  await expect(page.locator('#projDlg [data-view="live"]')).toHaveText(/Projects\s*3/);
  await expect(page.locator('#projDlg [data-view="archive"]')).toHaveText(/Archive\s*0/);
  await expect(tiles(page).first()).toBeFocused();
  await axe(page);
  await shot(page, 'projects-tiles-1440');
  expect(errors).toEqual([]);
});

test('search narrows the tiles and the order can be by name', async ({ page }) => {
  await open(page, '/?ui=0');
  await seed(page);
  await show(page);
  await page.locator('#pjbSort').selectOption('name');
  expect(await names(page)).toEqual(['Blink', 'Servo sweep', 'Weather station']);
  await page.locator('#pjbSearch').fill('  SERVO');
  expect(await names(page)).toEqual(['Servo sweep']);
  await page.locator('#pjbSearch').fill('zzz');
  await expect(tiles(page)).toHaveCount(0);
  await expect(page.locator('#pjbEmpty')).toHaveText('No project name matches “zzz”.');
});

test('a tile opens a box with the actions; Escape steps back and focus returns to the tile', async ({ page }) => {
  await open(page, '/?ui=0');
  await seed(page);
  await show(page);
  await tiles(page).nth(1).click();
  const sheet = page.locator('#pjbSheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('h3')).toHaveText('Blink');
  await expect(sheet.locator('.pjb-big svg')).toHaveCount(1);
  expect(await sheet.locator('#pjbActions button').allTextContents()).toEqual(['Open project', 'Rename', 'Make a copy', 'Download', 'Delete']);
  await expect(sheet.locator('[data-a="open"]')).toBeFocused();
  await axe(page);
  await shot(page, 'projects-box-1440');
  // Tab never leaves the box while it is open.
  for (let i = 0; i < 9; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('#pjbSheet'))).toBe(true);
  }
  // The screen behind the box cannot be reached while the box is open.
  expect(await page.evaluate(() => (document.querySelector('#projDlg .pjb-box') as any).inert)).toBe(true);
  await page.locator('#pjbSheet [data-a="rename"]').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#pjbSheet [data-a="rename"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  expect(await page.evaluate(() => ({ veil: getComputedStyle(document.getElementById('pjbVeil') as HTMLElement).display, inert: (document.querySelector('#projDlg .pjb-box') as any).inert }))).toEqual({ veil: 'none', inert: false });
  await expect(page.locator('#projDlg.pjb')).toBeVisible();
  await expect(tiles(page).nth(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#projDlg.pjb')).toBeHidden();
});

test('rename, copy and download from the box', async ({ page }) => {
  await open(page, '/?ui=0');
  const ids = await seed(page);
  await show(page);
  await tiles(page).nth(1).click();
  await page.locator('#pjbSheet [data-a="rename"]').click();
  await expect(page.locator('#pjbName')).toBeFocused();
  await page.locator('#pjbName').fill('   ');
  await page.keyboard.press('Enter');
  await expect(page.locator('#pjbBoxAlert')).toHaveText('Type a name for the project.');
  await page.locator('#pjbName').fill('Blink <b>two</b>');
  await page.keyboard.press('Enter');
  await expect(page.locator('#pjbSheet')).toBeHidden();
  await expect(page.locator('#pjbStatus')).toContainText('Renamed to “Blink <b>two</b>”.');
  expect(await names(page)).toContain('Blink <b>two</b>');
  expect(await page.locator('#projDlg .pjb-name b').count()).toBe(0);
  expect(await page.evaluate((id) => (window as unknown as W).app.store.get(id).name, ids[1])).toBe('Blink <b>two</b>');

  await page.locator('#projDlg .pjb-open', { hasText: 'Weather station' }).click();
  await page.locator('#pjbSheet [data-a="copy"]').click();
  await expect(page.locator('#pjbStatus')).toHaveText('Made a copy: “Weather station (copy)”.');
  await expect(tiles(page)).toHaveCount(4);
  await expect(page.locator('#projDlg .pjb-open', { hasText: 'Weather station (copy)' })).toBeFocused();
  await expect(page.locator('#projDlg .is-current .pjb-name')).toHaveText('Servo sweep');

  await page.locator('#projDlg .pjb-open', { hasText: 'Weather station (copy)' }).click();
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#pjbSheet [data-a="download"]').click()]);
  expect(file.suggestedFilename()).toBe('Weather_station_copy_.json');
});

test('Open project loads it and closes the screen', async ({ page }) => {
  await open(page, '/?ui=0');
  const ids = await seed(page);
  await show(page);
  await page.locator('#projDlg .pjb-open', { hasText: 'Weather station' }).click();
  await page.locator('#pjbSheet [data-a="open"]').click();
  await expect(page.locator('#projDlg.pjb')).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as W).app.proj.id)).toBe(ids[0]);
  await expect(page.locator('#projTitle')).toHaveText('Weather station');
});

test('Delete moves a project to the archive; Undo, Restore and Delete for good', async ({ page }) => {
  await open(page, '/?ui=0');
  const ids = await seed(page);
  await show(page);
  await page.locator('#projDlg .pjb-open', { hasText: 'Blink' }).click();
  await page.locator('#pjbSheet [data-a="delete"]').click();
  await expect(page.locator('#pjbStatus')).toContainText('Moved “Blink” to the archive. It is kept for 30 days.');
  await expect(tiles(page)).toHaveCount(2);
  await expect(page.locator('#projDlg [data-view="archive"]')).toHaveText(/Archive\s*1/);
  await page.locator('#pjbStatus [data-a="undo"]').click();
  await expect(tiles(page)).toHaveCount(3);
  await expect(page.locator('#pjbStatus')).toHaveText('Restored. It is back in Projects.');

  await page.locator('#projDlg .pjb-open', { hasText: 'Blink' }).click();
  await page.locator('#pjbSheet [data-a="delete"]').click();
  await page.locator('#projDlg [data-view="archive"]').click();
  await expect(tiles(page)).toHaveCount(1);
  await expect(page.locator('#projDlg .pjb-when')).toHaveText('Removed in 30 days');
  await expect(page.locator('#pjbNote')).toBeVisible();
  await axe(page);
  await shot(page, 'projects-archive-1440');
  await tiles(page).first().click();
  expect(await page.locator('#pjbActions button').allTextContents()).toEqual(['Restore', 'Delete for good']);
  await page.locator('#pjbSheet [data-a="restore"]').click();
  await expect(page.locator('#pjbStatus')).toHaveText('Restored “Blink”. It is back in Projects.');
  await expect(page.locator('#projDlg [data-view="live"]')).toHaveText(/Projects\s*3/);

  await page.locator('#projDlg [data-view="live"]').click();
  await page.locator('#projDlg .pjb-open', { hasText: 'Blink' }).click();
  await page.locator('#pjbSheet [data-a="delete"]').click();
  await page.locator('#projDlg [data-view="archive"]').click();
  await tiles(page).first().click();
  await page.locator('#pjbSheet [data-a="purge"]').click();
  await expect(page.locator('#pjbAsk')).toHaveText('Delete this project for good? This cannot be undone.');
  // The question starts on its safe answer, and the destructive one is described by the question.
  await expect(page.locator('#pjbSheet [data-a="back"]')).toBeFocused();
  await expect(page.locator('#pjbSheet [data-a="purge-yes"]')).toHaveAttribute('aria-describedby', 'pjbAsk');
  await page.keyboard.press('Escape');
  await expect(page.locator('#pjbSheet [data-a="purge"]')).toBeFocused();
  await page.locator('#pjbSheet [data-a="purge"]').click();
  await page.locator('#pjbSheet [data-a="purge-yes"]').click();
  await expect(page.locator('#pjbStatus')).toHaveText('Deleted “Blink” for good.');
  await expect(page.locator('#pjbEmpty')).toBeVisible();
  expect(await page.evaluate((id) => JSON.parse(localStorage.getItem('esp32lab.projects.v1') || '{}')[id] === undefined, ids[1])).toBe(true);
});

test('deleting the project that is open keeps its latest edits and loads the starter circuit', async ({ page }) => {
  await open(page, '/?ui=0');
  const ids = await seed(page);
  // An edit that the autosave timer has not written yet.
  await page.evaluate(() => { const a = (window as unknown as W).app; a.editor.push(); a.proj.parts[0].x += 40; a.editor.hooks.changed(false); });
  const edited = await page.evaluate(() => (window as unknown as W).app.proj.parts[0].x);
  await show(page);
  await page.locator('#projDlg .is-current .pjb-open').click();
  await page.locator('#pjbSheet [data-a="delete"]').click();
  await expect(tiles(page)).toHaveCount(2);
  expect(await page.evaluate((id) => (window as unknown as W).app.store.listArchived().find((e: any) => e.id === id).proj.parts[0].x, ids[2])).toBe(edited);
  expect(await page.evaluate(() => { const a = (window as unknown as W).app; return { ro: a.readOnly, ex: a.proj.example }; })).toEqual({ ro: true, ex: 'blink' });
  // Nothing brings it back on its own: a later autosave must not un-archive it.
  await page.waitForTimeout(1500);
  expect(await page.evaluate((id) => (window as unknown as W).app.store.listArchived().map((e: any) => e.id).includes(id), ids[2])).toBe(true);
});

test('no projects yet: the screen says how to start, and New blank project works', async ({ page }) => {
  await open(page, '/?ui=0');
  await show(page);
  await expect(page.locator('#pjbEmpty')).toContainText('No projects yet.');
  await expect(page.locator('#pjbSearch')).toBeFocused();
  await page.locator('#projDlg [data-a="new"]').click();
  await expect(page.locator('#newBlankDlg')).toBeVisible();
  await page.locator('#newBlankDlg .nb-opt').first().click();
  await expect(page.locator('#projDlg.pjb')).toBeHidden();
});

for (const theme of ['light', 'dark']) {
  test('Glass HUD, ' + theme + ' theme: the screen and the box pass the accessibility check', async ({ page }) => {
    const errors = await open(page, '/?ui=6', { theme });
    await seed(page);
    await show(page);
    await expect(page.locator('#projDlg.pjb')).toHaveAttribute('data-tone', theme);
    await expect(tiles(page)).toHaveCount(3);
    await axe(page);
    await tiles(page).first().click();
    await page.locator('#pjbSheet [data-a="rename"]').click();
    await axe(page);
    await shot(page, 'projects-hud-' + theme + '-1440');
    expect(errors).toEqual([]);
  });
}

test('phone: two tiles across, nothing wider than the screen, the box sits on the bottom edge', async ({ page }) => {
  await open(page, '/?ui=6', { size: { width: 390, height: 844 } });
  await seed(page, ['Weather station with a rather long name that wraps', 'Blink', 'Servo sweep']);
  await show(page);
  await expect(tiles(page)).toHaveCount(3);
  const m = await page.evaluate(() => {
    const d = document.getElementById('projDlg') as HTMLElement;
    const t = Array.from(d.querySelectorAll('.pjb-tile')).map((n) => n.getBoundingClientRect());
    const small = Array.from(d.querySelectorAll('button, select, input[type=search], .pjb-btn')).filter((n) => (n as HTMLElement).offsetParent && n.getBoundingClientRect().height < 24).length;
    return { sameRow: Math.abs(t[0].top - t[1].top) < 2, wide: d.scrollWidth > d.clientWidth || (d.querySelector('.pjb-scroll') as HTMLElement).scrollWidth > (d.querySelector('.pjb-scroll') as HTMLElement).clientWidth, small };
  });
  expect(m).toEqual({ sameRow: true, wide: false, small: 0 });
  await shot(page, 'projects-tiles-390');
  await tiles(page).first().click();
  const box = await page.locator('#pjbSheet').boundingBox();
  expect(Math.round((box!.y + box!.height))).toBe(844);
  expect(Math.round(box!.width)).toBe(390);
  await axe(page);
  await shot(page, 'projects-box-390');
});

test('the New blank chooser opens on top even when the header already made one', async ({ page }) => {
  await open(page, '/?ui=0');
  await seed(page);
  // An earlier chooser, opened and cancelled, stays in the page before the screen is added after it.
  await page.evaluate(() => { const d = document.createElement('div'); d.id = 'newBlankDlg'; d.className = 'modal nb-modal'; d.hidden = true; document.body.appendChild(d); });
  await show(page);
  await page.locator('#projDlg [data-a="new"]').click();
  const top = await page.evaluate(() => { const b = (document.querySelector('#newBlankDlg .nb-opt') as HTMLElement).getBoundingClientRect(); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!hit && !!hit.closest('#newBlankDlg'); });
  expect(top).toBe(true);
});

test('reopening starts fresh, and a key pressed with focus on the page still reaches the screen', async ({ page }) => {
  await open(page, '/?ui=0');
  await seed(page);
  await show(page);
  await page.locator('#pjbSearch').fill('servo');
  await page.locator('#projDlg [data-view="archive"]').click();
  await page.locator('#projDlg [data-a="close"]').click();
  await show(page);
  await expect(tiles(page)).toHaveCount(3);
  await expect(page.locator('#projDlg [data-view="live"]')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('#projDlg'))).toBe(true);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('Escape');
  await expect(page.locator('#projDlg.pjb')).toBeHidden();
});

test('Afterglow look: the screen keeps its own colours and passes the accessibility check', async ({ page }) => {
  const errors = await open(page, '/?ui=6', { skin: true });
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-skin'))).toBe('afterglow');
  await seed(page);
  await show(page);
  await expect(tiles(page)).toHaveCount(3);
  const paint = await page.evaluate(() => { const d = document.getElementById('projDlg') as HTMLElement, c = getComputedStyle(d); return { bg: c.backgroundColor, ink: c.color, paper: c.getPropertyValue('--x-paper').trim(), tone: d.dataset.tone }; });
  expect(paint).toEqual({ bg: 'rgb(32, 39, 35)', ink: 'rgb(241, 234, 220)', paper: '#202723', tone: 'dark' });
  await axe(page);
  await shot(page, 'projects-afterglow-1440');
  await tiles(page).first().click();
  await axe(page);
  await page.locator('#pjbSheet [data-a="delete"]').click();
  await page.locator('#projDlg [data-view="archive"]').click();
  await tiles(page).first().click();
  await page.locator('#pjbSheet [data-a="purge"]').click();
  await axe(page);
  await shot(page, 'projects-afterglow-box-1440');
  expect(errors).toEqual([]);
});
