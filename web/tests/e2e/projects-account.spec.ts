// The Projects screen, signed in: the account's projects get the same tiles, box, ticks and archive as the
// device's. Static files only; /api and /auth are stand-ins, so nothing reaches a real account.
import fs from 'fs';
import path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page, type Route } from '@playwright/test';

const SHOTS = path.resolve(__dirname, '../../../hud-evidence');
type W = { app: any; Examples: any; ProjectsBrowser: any; clAuth: any };
type Saved = { id: string; name: string; updated: number; archived?: number; proj: any };

/** A stand-in account: what the server routes of step 4 answer, kept in this test's memory. */
function account(n: number, o: { full?: boolean; down?: boolean; signedIn?: boolean } = {}) {
  const proj = (id: string, name: string) => ({ id, name, parts: [{ id: 'esp', type: 'esp32', x: 0, y: 0 }, { id: 'l1', type: 'led', x: 200, y: 40 }], wires: [], code: 'void setup(){}\nvoid loop(){}' });
  const state = {
    signedIn: o.signedIn !== false,
    live: Array.from({ length: n }, (_, i) => ({ id: 'acc' + i, name: 'Account project ' + (i + 1), updated: 1790000000 - i * 3600, proj: proj('acc' + i, 'Account project ' + (i + 1)) })) as Saved[],
    kept: [] as Saved[],
    calls: [] as string[],
    full: !!o.full,
    down: !!o.down,
    slow: 0,
  };
  const totals = () => ({ live_total: state.live.length, archived_total: state.kept.length });
  const json = (route: Route, status: number, body: unknown, headers: Record<string, string> = {}) =>
    route.fulfill({ status, contentType: 'application/json', headers, body: JSON.stringify(body) });
  const handle = async (route: Route) => {
    const req = route.request(), url = new URL(req.url()), tail = url.pathname.replace(/^.*\/auth\//, '');
    state.calls.push(req.method() + ' ' + tail + url.search);
    if (tail === 'session') {
      return json(route, 200, state.signedIn
        ? { signed_in: true, display_name: 'Ada', provider: 'github', csrf: 'tok', providers: { github: true } }
        : { signed_in: false, display_name: '', provider: '', csrf: '', providers: { github: true } });
    }
    if (!state.signedIn) return json(route, 401, { ok: false, message: 'Sign in.' });
    if (state.down) return json(route, 503, { ok: false, error: 'store', message: 'Your account could not be reached. Try again.' });
    if (state.slow) await new Promise((r) => setTimeout(r, state.slow));
    if (tail === 'projects' && req.method() === 'GET') {
      const archived = url.searchParams.get('archived') === '1', all = archived ? state.kept : state.live;
      let rows = all.map((r) => ({ id: r.id, name: r.name, updated: r.updated, ...(archived ? { archived: r.archived, days_left: 30 } : {}) })) as any[];
      if (url.searchParams.get('bodies') === '1') {
        const at = Number(url.searchParams.get('offset')) || 0;
        rows = rows.slice(at, at + Math.min(24, Number(url.searchParams.get('limit')) || 24)).map((r) => ({ ...r, proj: all.find((x) => x.id === r.id)!.proj }));
      }
      return json(route, 200, { projects: rows, total: all.length, ...totals() });
    }
    const one = /^projects\/([A-Za-z0-9_-]+)$/.exec(tail);
    if (one && req.method() === 'GET') {
      const found = state.live.concat(state.kept).find((r) => r.id === one[1]);
      return found ? json(route, 200, { id: found.id, name: found.name, updated: found.updated, proj: found.proj }) : json(route, 404, { ok: false });
    }
    if (one && req.method() === 'POST') {
      const body = JSON.parse(req.postData() || '{}');
      if (req.headers()['x-csrf-token'] !== 'tok' || body.csrf !== 'tok') return json(route, 403, { ok: false, error: 'csrf', message: 'Sign in again.' });
      const ids: string[] = body.ids, action = one[1];
      if (action === 'archive') {
        if (state.full && !body.confirm) {
          return json(route, 409, { ok: false, error: 'archive_full', archived: [], dropped: [], skipped: [], would_drop: [{ id: 'old1', name: 'Oldest archived' }], ...totals() });
        }
        const moved = state.live.filter((r) => ids.includes(r.id));
        state.live = state.live.filter((r) => !ids.includes(r.id));
        moved.forEach((r) => { r.archived = 1790000000; });
        state.kept = moved.concat(state.kept);
        return json(route, 200, { ok: true, archived: moved.map((r) => r.id), dropped: state.full ? ['old1'] : [], skipped: [], would_drop: [], ...totals() });
      }
      if (action === 'restore') {
        const back = state.kept.filter((r) => ids.includes(r.id));
        state.kept = state.kept.filter((r) => !ids.includes(r.id));
        state.live = back.concat(state.live);
        return json(route, 200, { ok: true, restored: back.map((r) => r.id), ...totals() });
      }
      if (action === 'purge') {
        const gone = state.kept.filter((r) => ids.includes(r.id)).map((r) => r.id);
        state.kept = state.kept.filter((r) => !ids.includes(r.id));
        return json(route, 200, { ok: true, purged: gone, ...totals() });
      }
      if (action === 'copy') {
        const made = state.live.filter((r) => ids.includes(r.id)).map((r, i) => ({ id: 'copy' + i + state.live.length, name: r.name + ' (copy)', updated: 1790000500, proj: { ...r.proj, id: 'copy' + i + state.live.length, name: r.name + ' (copy)' } }));
        state.live = made.concat(state.live);
        return json(route, 200, { ok: true, copied: made, rejected: 0, ...totals() });
      }
      if (action === 'zip') {
        return route.fulfill({ status: 200, contentType: 'application/zip', headers: { 'X-Projects-Included': String(ids.length), 'Content-Disposition': 'attachment; filename="projects.zip"' }, body: Buffer.from('PK\x05\x06' + '\0'.repeat(18), 'latin1') });
      }
    }
    return json(route, 404, { ok: false });
  };
  return { state, handle };
}

async function open(page: Page, acct: ReturnType<typeof account>, o: { size?: { width: number; height: number }; theme?: string } = {}) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    return host === '127.0.0.1' || host === 'localhost' ? route.fallback() : route.abort();
  });
  await page.route(/127\.0\.0\.1:\d+\/(index\.html)?(\?[^#]*)?$/, async (route: Route) => {
    const res = await route.fetch();
    const html = (await res.text()).replace('<head>', '<head>\n<meta name="features" content="projbrowser=1">\n<meta name="cl-auth" content="1">');
    await route.fulfill({ response: res, body: html });
  });
  await page.route('**/api/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  await page.route('**/auth/**', acct.handle);
  await page.routeWebSocket(/\/api\//, (ws) => { ws.onMessage(() => {}); });
  if (o.theme) await page.addInitScript((t) => { try { localStorage.setItem('esp32lab.theme', t); } catch (e) { /* ignore */ } }, o.theme);
  await page.setViewportSize(o.size || { width: 1440, height: 900 });
  await page.goto('/?ui=0');
  await expect.poll(() => page.evaluate(() => !!(window as unknown as W).app?.cmd)).toBe(true);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).clAuth.getState().status)).toBe('ready');
  return errors;
}
const show = (page: Page) => page.evaluate(() => (window as unknown as W).app.cmd.projects());
const tiles = (page: Page) => page.locator('#projDlg .pjb-open');
const names = (page: Page) => page.locator('#projDlg .pjb-name').allTextContents();
const place = (page: Page, where: 'device' | 'account') => page.locator('#pjbPlaces [data-place="' + where + '"]');
const status = (page: Page) => page.locator('#pjbStatus');
async function toAccount(page: Page) {
  await show(page);
  await place(page, 'account').click();
}
async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: false });
}
async function axe(page: Page) {
  const found = await new AxeBuilder({ page }).include('#projDlg').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(found.violations.map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).join(' | '))).toEqual([]);
}

test('signed out: no place switch, and the device projects show as before', async ({ page }) => {
  const acct = account(3, { signedIn: false });
  await open(page, acct);
  await show(page);
  await expect(page.locator('#pjbPlaces')).toBeHidden();
  await expect(page.locator('#authProjNote')).toBeVisible();
  expect(acct.state.calls.filter((c) => c.includes('projects'))).toEqual([]);
});

test('signed in: the account has its own tiles, with pictures, in one list request and one picture request', async ({ page }) => {
  const acct = account(5);
  const errors = await open(page, acct);
  await show(page);
  await expect(page.locator('#pjbPlaces')).toBeVisible();
  await expect(place(page, 'device')).toHaveAttribute('aria-pressed', 'true');
  expect(acct.state.calls.filter((c) => c.includes('projects')), 'nothing is asked of the account until it is looked at').toEqual([]);
  await expect(page.locator('#authAccount .auth-account'), 'the old list is not drawn under the tiles').toHaveCount(0);
  await place(page, 'account').click();
  await expect(place(page, 'account')).toHaveAttribute('aria-pressed', 'true');
  await expect(place(page, 'account')).toBeFocused();
  await expect(tiles(page)).toHaveCount(5);
  expect((await names(page))[0]).toBe('Account project 1');
  await expect(page.locator('#pjbViews [data-view="live"] .pjb-n')).toHaveText('5');
  await expect(page.locator('#pjbViews [data-view="archive"] .pjb-n')).toHaveText('0');
  await expect(page.locator('#projDlg .pjb-well svg')).toHaveCount(5);
  await expect(page.locator('#projDlg .pjb-tile .pjb-tag').first()).toHaveText(/ESP32/);
  await expect(tiles(page).first()).toHaveAttribute('aria-label', /Account project 1, ESP32/);
  expect(acct.state.calls.filter((c) => c.startsWith('GET projects'))).toEqual(['GET projects', 'GET projects?bodies=1&offset=0&limit=24']);
  await expect(page.locator('#projDlg .pjb-server')).toBeHidden();
  await axe(page);
  await shot(page, 'projects-account-tiles');
  await place(page, 'device').click();
  await expect(tiles(page)).toHaveCount(0);
  await expect(page.locator('#pjbEmpty')).toContainText('No projects yet');
  expect(errors).toEqual([]);
});

test('the box for an account project: open, copy, download, delete; no rename', async ({ page }) => {
  const acct = account(3);
  await open(page, acct);
  await toAccount(page);
  await tiles(page).nth(1).click();
  const sheet = page.locator('#pjbSheet');
  await expect(sheet.locator('h3')).toHaveText('Account project 2');
  await expect(sheet.locator('#pjbActions button')).toHaveText(['Open project', 'Make a copy', 'Download', 'Delete']);
  await expect(sheet.locator('.pjb-facts')).toContainText('Saved to account');
  await expect(sheet.locator('.pjb-facts')).toContainText('Parts2');
  const [file] = await Promise.all([page.waitForEvent('download'), sheet.locator('[data-a="download"]').click()]);
  expect(file.suggestedFilename()).toBe('Account_project_2.json');
  await sheet.locator('[data-a="copy"]').click();
  await expect(status(page)).toContainText('Made a copy: “Account project 2 (copy)”.');
  await expect(tiles(page)).toHaveCount(4);
  await expect(tiles(page).first()).toBeFocused();
  await expect(page.locator('#pjbViews [data-view="live"] .pjb-n')).toHaveText('4');
  // Open: the project is fetched, kept on this device and loaded.
  await tiles(page).nth(3).click();
  await sheet.locator('[data-a="open"]').click();
  await expect(page.locator('#projDlg')).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as W).app.proj.name)).toBe('Account project 3');
  expect(acct.state.calls).toContain('GET projects/acc2');
});

test('delete goes to the account archive with Undo; restore and delete for good', async ({ page }) => {
  const acct = account(3);
  await open(page, acct);
  await toAccount(page);
  await tiles(page).first().click();
  await page.locator('#pjbSheet [data-a="delete"]').click();
  await expect(status(page)).toContainText('Moved “Account project 1” to the archive. It is kept for 30 days.');
  await expect(tiles(page)).toHaveCount(2);
  await expect(page.locator('#pjbViews [data-view="archive"] .pjb-n')).toHaveText('1');
  await status(page).locator('[data-a="undo"]').click();
  await expect(status(page)).toContainText('Restored');
  await expect(tiles(page)).toHaveCount(3);
  expect(acct.state.kept).toHaveLength(0);
  // Again, then from the archive view.
  await tiles(page).first().click();
  await page.locator('#pjbSheet [data-a="delete"]').click();
  await page.locator('#pjbViews [data-view="archive"]').click();
  await expect(tiles(page)).toHaveCount(1);
  await expect(tiles(page).first()).toHaveAttribute('aria-label', /30 days/);
  await axe(page);
  await tiles(page).first().click();
  await page.locator('#pjbSheet [data-a="purge"]').click();
  await expect(page.locator('#pjbSheet [data-a="back"]')).toBeFocused();
  await page.locator('#pjbSheet [data-a="purge-yes"]').click();
  await expect(status(page)).toContainText('for good');
  await expect(page.locator('#pjbEmpty')).toContainText('The archive is empty');
  expect(acct.state.kept).toHaveLength(0);
  expect(acct.state.live).toHaveLength(2);
});

test('several account projects: copies, a zip, bulk delete and bulk restore', async ({ page }) => {
  const acct = account(60);
  await open(page, acct);
  await toAccount(page);
  await expect(tiles(page)).toHaveCount(60);
  const tick = (i: number) => page.locator('#projDlg [data-pick]').nth(i).click();
  await tick(0); await tick(1);
  await expect(page.locator('#pjbCount')).toHaveText('2 projects selected');
  // Both are on the first page of pictures: the zip is written in the browser, with no request.
  const before = acct.state.calls.length;
  const [zip] = await Promise.all([page.waitForEvent('download'), page.locator('#pjbBulk [data-a="bulk-zip"]').click()]);
  expect(zip.suggestedFilename()).toMatch(/^projects-\d{4}-\d\d-\d\d\.zip$/);
  expect(acct.state.calls.slice(before).filter((c) => c.includes('zip'))).toEqual([]);
  await expect(status(page)).toContainText('Downloaded 2 projects in one zip file.');
  // Select all reaches projects whose pictures were never fetched: the server makes that zip.
  await page.locator('#pjbBulk [data-a="all"]').click();
  await expect(page.locator('#pjbCount')).toHaveText('60 projects selected');
  expect(acct.state.calls.filter((c) => c.includes('bodies=1')).length, 'tiles far below the fold have not asked for pictures').toBeLessThan(3);
  const [served] = await Promise.all([page.waitForEvent('download'), page.locator('#pjbBulk [data-a="bulk-zip"]').click()]);
  expect(served.suggestedFilename()).toMatch(/^projects-.*\.zip$/);
  expect(acct.state.calls).toContain('POST projects/zip');
  await expect(status(page)).toContainText('Downloaded 60 projects');
  await page.locator('#pjbBulk [data-a="none"]').click();
  await tick(0); await tick(2);
  await page.locator('#pjbBulk [data-a="bulk-copy"]').click();
  await expect(status(page)).toContainText('Made 2 copies.');
  await expect(tiles(page)).toHaveCount(62);
  await tick(0); await tick(1); await tick(2);
  await page.locator('#pjbBulk [data-a="bulk-delete"]').click();
  await expect(status(page)).toContainText('Moved 3 projects to the archive.');
  await expect(tiles(page)).toHaveCount(59);
  await page.locator('#pjbViews [data-view="archive"]').click();
  await expect(tiles(page)).toHaveCount(3);
  await tick(0); await tick(1);
  await page.locator('#pjbBulk [data-a="bulk-restore"]').click();
  await expect(status(page)).toContainText('Restored 2 projects.');
  await expect(tiles(page)).toHaveCount(1);
  await page.locator('#pjbViews [data-view="live"]').click();
  await expect(tiles(page)).toHaveCount(61);
});

test('a full account archive names what would be lost and waits for an answer', async ({ page }) => {
  const acct = account(2, { full: true });
  await open(page, acct);
  await toAccount(page);
  await tiles(page).first().click();
  await page.locator('#pjbSheet [data-a="delete"]').click();
  await expect(page.locator('#pjbAsk')).toContainText('Oldest archived');
  await expect(page.locator('#pjbSheet [data-a="back"]')).toBeFocused();
  expect(acct.state.live).toHaveLength(2);
  await page.locator('#pjbSheet [data-a="back"]').click();
  await expect(page.locator('#pjbSheet [data-a="delete"]')).toBeFocused();
  await page.locator('#pjbSheet [data-a="delete"]').click();
  await page.locator('#pjbSheet [data-a="delete-yes"]').click();
  await expect(status(page)).toContainText('Moved “Account project 1” to the archive.');
  expect(acct.state.live).toHaveLength(1);
});

test('an account that cannot be reached says so and offers another try', async ({ page }) => {
  const acct = account(2, { down: true });
  await open(page, acct);
  await toAccount(page);
  await expect(page.locator('#pjbEmpty')).toContainText('Your account could not be reached. Try again.');
  await expect(tiles(page)).toHaveCount(0);
  acct.state.down = false;
  await page.locator('#pjbEmpty [data-a="reload"]').click();
  await expect(tiles(page)).toHaveCount(2);
  // An action that fails says why in the box and changes nothing.
  acct.state.down = true;
  await tiles(page).first().click();
  await page.locator('#pjbSheet [data-a="delete"]').click();
  await expect(page.locator('#pjbBoxAlert')).toHaveText('Your account could not be reached. Try again.');
  await expect(page.locator('#pjbSheet')).toBeVisible();
});

test('while the account answers, a second press starts nothing; signing out returns to this device', async ({ page }) => {
  const acct = account(3);
  await open(page, acct);
  await toAccount(page);
  await expect(tiles(page)).toHaveCount(3);
  acct.state.slow = 400;
  await tiles(page).first().click();
  const del = page.locator('#pjbSheet [data-a="delete"]');
  await del.click();
  await expect(page.locator('#projDlg')).toHaveAttribute('aria-busy', 'true');
  await del.click({ force: true }).catch(() => {});
  await expect(status(page)).toContainText('Moved');
  expect(acct.state.calls.filter((c) => c === 'POST projects/archive')).toHaveLength(1);
  await expect(page.locator('#projDlg')).not.toHaveAttribute('aria-busy', 'true');
  acct.state.slow = 0;
  acct.state.signedIn = false;
  await page.evaluate(() => (window as unknown as W).clAuth.retry());
  await expect(page.locator('#pjbPlaces')).toBeHidden();
  await expect(page.locator('#pjbEmpty')).toContainText('No projects yet');
});

test('keyboard: Escape leaves while the account answers, and the late answer does not unlock a newer request', async ({ page }) => {
  const acct = account(3);
  await open(page, acct);
  await toAccount(page);
  await expect(tiles(page)).toHaveCount(3);
  acct.state.slow = 1200;
  await tiles(page).first().click();
  await page.locator('#pjbSheet [data-a="copy"]').click();
  await expect(page.locator('#projDlg')).toHaveAttribute('aria-busy', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('#projDlg')).toBeHidden();
  // Reopen and start another slow request before the first has answered.
  await toAccount(page);
  await expect(tiles(page).first()).toBeVisible({ timeout: 10000 });
  await tiles(page).first().click();
  await page.locator('#pjbSheet [data-a="delete"]').click();
  await expect(page.locator('#projDlg')).toHaveAttribute('aria-busy', 'true');
  await page.waitForTimeout(700);        // the first answer has landed by now
  await expect(page.locator('#projDlg'), 'still waiting for its own request').toHaveAttribute('aria-busy', 'true');
  await expect(status(page)).toContainText('Moved', { timeout: 10000 });
});

test('a copy the account has no room for says so', async ({ page }) => {
  const acct = account(2);
  await open(page, acct);
  await page.route('**/auth/projects/copy', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, copied: [], rejected: 1, live_total: 2, archived_total: 0 }) }));
  await toAccount(page);
  await tiles(page).first().click();
  await page.locator('#pjbSheet [data-a="copy"]').click();
  await expect(page.locator('#pjbBoxAlert')).toContainText('No copy was made. Your account is full');
});

test('Undo after a delete puts the tile back and focus on it', async ({ page }) => {
  const acct = account(3);
  await open(page, acct);
  await toAccount(page);
  await tiles(page).nth(1).click();
  await page.locator('#pjbSheet [data-a="delete"]').click();
  const lists = () => acct.state.calls.filter((c) => c === 'GET projects').length;
  const before = lists();
  await status(page).locator('[data-a="undo"]').click();
  await expect(tiles(page)).toHaveCount(3);
  await expect(tiles(page).nth(1)).toBeFocused();
  expect(await names(page)).toEqual(['Account project 1', 'Account project 2', 'Account project 3']);
  expect(lists(), 'no second list request').toBe(before);
});

test('phone and dark theme: the place switch fits and the account tiles pass the accessibility check', async ({ page }) => {
  const acct = account(4);
  await open(page, acct, { size: { width: 390, height: 844 }, theme: 'dark' });
  await toAccount(page);
  await expect(tiles(page)).toHaveCount(4);
  const wide = await page.evaluate(() => { const d = document.querySelector('#projDlg .pjb-box')!; return d.scrollWidth - d.clientWidth; });
  expect(wide).toBeLessThanOrEqual(0);
  for (const b of await page.locator('#pjbPlaces button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await axe(page);
  await shot(page, 'projects-account-phone-dark');
});
