// The home page, shown when the admin's "Home page" switch is on. Static files only; /api is mocked.
import fs from 'fs';
import path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page, type Route } from '@playwright/test';

const SHOTS = path.resolve(__dirname, '../../../hud-evidence');
type W = { app: any; HomeView: { isOpen: () => boolean }; Boards: any };

async function open(page: Page, url: string, o: { switches?: string; size?: { width: number; height: number } } = {}) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    return host === '127.0.0.1' || host === 'localhost' ? route.fallback() : route.abort();
  });
  const switches = o.switches == null ? 'home=1' : o.switches;
  await page.route(/127\.0\.0\.1:\d+\/(index\.html)?(\?[^#]*)?$/, async (route: Route) => {
    const res = await route.fetch();
    const html = (await res.text()).replace('<head>', switches ? '<head>\n<meta name="features" content="' + switches + '">' : '<head>');
    await route.fulfill({ response: res, body: html });
  });
  await page.route('**/auth/session', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ signed_in: false, providers: { google: true, github: true }, csrf: '', display_name: '' }),
  }));
  await page.route('**/api/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  await page.routeWebSocket(/\/api\//, (ws) => { ws.onMessage(() => {}); });
  await page.setViewportSize(o.size || { width: 1440, height: 900 });
  await page.goto(url);
  await expect.poll(() => page.evaluate(() => !!(window as unknown as W).app?.cmd)).toBe(true);
  return errors;
}
const isOpen = (page: Page) => page.evaluate(() => !!(window as unknown as W).HomeView && (window as unknown as W).HomeView.isOpen());
async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: false });
}

for (const look of [{ name: 'Glass HUD', q: '?ui=6' }, { name: 'classic', q: '?ui=0' }]) {
  test(`${look.name}: a first visit lands on the home with the Blink starter, and the editor is one click away`, async ({ page }) => {
    const errors = await open(page, '/' + look.q);
    await expect(page.locator('#home')).toBeVisible();
    await expect(page.locator('#home h1')).toHaveText('Make your next idea work.');
    await expect(page.locator('#homeStudioTitle')).toHaveText('It starts with a little light.');
    await expect(page.locator('#home .home-runtime')).toHaveText('ESP32 DevKit · Arduino C++');
    await expect(page.locator('#home .home-primary')).toHaveText(/Start with Blink/);
    // The picture is the real starter circuit: its counts match the example's own data.
    await expect(page.locator('#home .home-figure-art svg.home-circuit')).toBeVisible();
    const want = await page.evaluate(() => { const p = (window as any).Examples.EX.blink(); return (window as any).HomeState.countLine((window as any).HomeState.counts(p)); });
    await expect(page.locator('#home .home-num')).toHaveText(want);
    // The editor's bars are covered and cannot be tabbed into.
    for (const sel of ['#top', '#main']) expect(await page.locator(sel).evaluate((n) => n.hasAttribute('inert'))).toBe(true);
    await expect(page.locator('#home [data-home="board"]')).toHaveCount(3);
    await expect(page.locator('#home .home-spark')).toHaveCount(3);
    await expect(page.locator('#home .home-saved')).toHaveCount(0);
    await shot(page, 'home-' + (look.q === '?ui=6' ? 'hud' : 'classic') + '-1440');

    await page.locator('#home .home-primary').click();
    await expect(page.locator('#home')).toBeHidden();
    await expect.poll(() => page.evaluate(() => String((window as unknown as W).app.proj.name))).toMatch(/Blink/);
    expect(await page.locator('#main').evaluate((n) => n.hasAttribute('inert'))).toBe(false);
    // Back returns to the home; the logo in the editor is a way back too.
    await page.goBack();
    await expect(page.locator('#home')).toBeVisible();
    await page.locator('#home [data-home="editor"]').click();
    await expect(page.locator('#home')).toBeHidden();
    await page.locator('[data-home-link]:visible').first().click();
    await expect(page.locator('#home')).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('with the switch off there is no home and nothing of it loads', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  const errors = await open(page, '/?ui=6', { switches: '' });
  await expect(page.locator('#home')).toHaveCount(0);
  expect(requests.filter((u) => /home(\.js|\.css|\/)/.test(u))).toEqual([]);
  expect(await page.evaluate(() => document.querySelectorAll('[data-home-link]').length)).toBe(0);
  expect(errors).toEqual([]);
});

test('a link to a circuit skips the home', async ({ page }) => {
  const errors = await open(page, '/?ui=6&ex=fade');
  expect(await isOpen(page)).toBe(false);
  await expect.poll(() => page.evaluate(() => String((window as unknown as W).app.proj.name))).toMatch(/fade/i);
  expect(errors).toEqual([]);
});

test('choosing a board updates the featured studio; Pico W starts a blank Pico W project', async ({ page }) => {
  const errors = await open(page, '/?ui=6');
  const pico = page.locator('#home [data-board="pico"]');
  await expect(pico).toContainText('Explore this board');
  await pico.click();
  await expect(page.locator('#homeStudioTitle')).toHaveText('A small circuit. A bright beginning.');
  await expect(page.locator('#home .home-primary')).toHaveText(/Start with Pico Blink/);
  await expect(page.locator('#home [data-board="pico"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#home [data-board="pico"]')).toBeFocused();
  const w = page.locator('#home [data-board="picow"]');
  await expect(w).toContainText('Raspberry Pi Pico W');
  await expect(w).toContainText('Pico W layout. Browser simulation; radio is not emulated.');
  await expect(w).toContainText('Start a Pico W circuit');
  const n = await page.evaluate(() => (window as unknown as W).Boards.count('pico'));
  await expect(w.locator('.home-card-meta')).toHaveText('Browser JavaScript · ' + n + ' example' + (n === 1 ? '' : 's'));
  await w.click();
  await expect(page.locator('#home')).toBeHidden();
  const made = await page.evaluate(() => { const p = (window as unknown as W).app.proj; const b = p.parts.find((x: any) => x.type === 'pico'); return { name: p.name, variant: b && b.props.variant, wires: p.wires.length }; });
  expect(made).toEqual({ name: 'New Pico W project', variant: 'picow', wires: 0 });
  expect(errors).toEqual([]);
});

test('a returning visitor sees their own project, the three newest saved projects, and can continue', async ({ page }) => {
  const errors = await open(page, '/?ui=6');
  // Make four saved projects the way a visitor would: start blank projects from the home.
  for (let i = 0; i < 4; i++) {
    await page.evaluate(async (k) => { const w = window as any; await w.app.importProject(Object.assign(w.Examples.newBlank('esp32'), { name: 'Idea ' + k })); w.app.cmd.save(); }, i);
    await page.waitForTimeout(30);
  }
  await page.goto('/?ui=6');
  await expect.poll(() => page.evaluate(() => !!(window as unknown as W).app?.cmd)).toBe(true);
  await expect(page.locator('#home')).toBeVisible();
  await expect(page.locator('#homeStudioTitle')).toHaveText('Idea 3');
  await expect(page.locator('#home .home-primary')).toHaveText(/Continue building/);
  await expect(page.locator('#home .home-text')).toContainText('just as you left it');
  await expect(page.locator('#home .home-row')).toHaveCount(3);
  await expect(page.locator('#home .home-row-name').first()).toHaveText('Idea 3');
  await expect(page.locator('#home .home-row-when').first()).toHaveText(/^Saved on this device · .+\d{4}$/);
  await shot(page, 'home-returning-1440');
  // "All projects" opens the Projects dialog over the home.
  await page.locator('#home .home-saved [data-home="projects"]').click();
  await expect(page.locator('#projDlg')).toBeVisible();
  await page.locator('#projDlg [data-a="close"]').click();
  await page.locator('#home .home-row').nth(2).click();
  await expect(page.locator('#home')).toBeHidden();
  await expect.poll(() => page.evaluate(() => String((window as unknown as W).app.proj.name))).toBe('Idea 1');
  await page.goBack();
  await page.locator('#home .home-primary').click();
  await expect(page.locator('#home')).toBeHidden();
  expect(errors).toEqual([]);
});

test('the header: More menu, all-examples dialog with focus kept inside, and Escape', async ({ page }) => {
  const errors = await open(page, '/?ui=6');
  await page.locator('#homeMore').click();
  await expect(page.locator('#homeMoreMenu')).toBeVisible();
  await expect(page.locator('#homeMore')).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('#homeMoreMenu')).toBeHidden();
  await expect(page.locator('#homeMore')).toBeFocused();
  await page.locator('#homeMore').click();
  await page.locator('#homeMoreMenu [data-home="keys"]').click();
  await expect(page.locator('#keysDlg')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.locator('.home-nav [data-home="examples"]').click();
  const dlg = page.locator('#homeGallery');
  await expect(dlg).toBeVisible();
  for (const level of ['Beginner', 'Intermediate', 'Advanced']) await expect(dlg.locator('h3', { hasText: level })).toBeVisible();
  const total = await page.evaluate(() => (window as unknown as W).Boards.count('esp32'));
  await expect(dlg.locator('[data-gex]')).toHaveCount(total);
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('#homeGallery'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await expect(page.locator('.home-nav [data-home="examples"]')).toBeFocused();
  await page.locator('.home-nav [data-home="examples"]').click();
  await dlg.locator('[data-gex="fade"]').click();
  await expect(page.locator('#home')).toBeHidden();
  await expect.poll(() => page.evaluate(() => String((window as unknown as W).app.proj.name))).toMatch(/fade/i);
  expect(errors).toEqual([]);
});

test('theme: a first visit is light even in the Glass HUD, and a saved dark choice is kept', async ({ page }) => {
  await open(page, '/?ui=6');
  await expect(page.locator('#home')).toHaveAttribute('data-tone', 'light');
  expect(await page.locator('#home').evaluate((n) => getComputedStyle(n).backgroundColor)).toBe('rgb(241, 234, 220)');
  await page.evaluate(() => localStorage.setItem('esp32lab.theme', 'dark'));
  await page.goto('/?ui=6');
  await expect(page.locator('#home')).toHaveAttribute('data-tone', 'dark');
  expect(await page.locator('#home').evaluate((n) => getComputedStyle(n).backgroundColor)).toBe('rgb(32, 39, 35)');
  await shot(page, 'home-dark-1440');
});

for (const vp of [{ w: 390, h: 844 }, { w: 720, h: 900 }, { w: 1024, h: 768 }, { w: 1440, h: 900 }]) {
  test(`${vp.w}x${vp.h}: nothing overflows sideways, controls are large enough, and axe is clear`, async ({ page }) => {
    const errors = await open(page, '/?ui=6', { size: { width: vp.w, height: vp.h } });
    await expect(page.locator('#home .home-spark')).toHaveCount(3);
    const m = await page.evaluate(() => {
      const home = document.getElementById('home') as HTMLElement;
      const small = Array.from(home.querySelectorAll('button, a')).filter((n) => { const b = (n as HTMLElement).getBoundingClientRect(); return b.width > 0 && b.height < 43.5; }).map((n) => (n as HTMLElement).innerText.slice(0, 30));
      return { scroll: home.scrollWidth, client: home.clientWidth, small };
    });
    expect(m.scroll).toBeLessThanOrEqual(m.client + 1);
    expect(m.small).toEqual([]);
    if (vp.w < 720) {
      const cols = await page.locator('#home .home-cards').evaluate((n) => getComputedStyle(n).gridTemplateColumns.split(' ').length);
      expect(cols).toBe(1);
      const order = await page.evaluate(() => { const f = document.querySelector('#home .home-figure') as HTMLElement, c = document.querySelector('#home .home-studio-copy') as HTMLElement; return f.getBoundingClientRect().top < c.getBoundingClientRect().top; });
      expect(order).toBe(true);
      await shot(page, 'home-390');
    }
    const axe = await new AxeBuilder({ page }).include('#home').analyze();
    expect(axe.violations.map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).join(', '))).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('nothing behind the home can be reached: shortcuts do not edit or run, and an example that does not open leaves the home up', async ({ page }) => {
  const errors = await open(page, '/?ui=6');
  // An example that cannot be opened (a locked one answers false) keeps the visitor on the home.
  await page.evaluate(() => { const w = window as any; w.__real = w.app.cmd.loadExample; w.app.cmd.loadExample = () => false; });
  await page.locator('#home .home-spark').first().click();
  await page.waitForTimeout(300);
  await expect(page.locator('#home')).toBeVisible();
  await page.evaluate(() => { const w = window as any; w.app.cmd.loadExample = w.__real; });
  // Open Blink, select a part, come back to the home, and press the editor's keys.
  await page.locator('#home .home-primary').click();
  await expect(page.locator('#home')).toBeHidden();
  const before = await page.evaluate(() => { const a = (window as unknown as W).app; const led = a.proj.parts.find((p: any) => p.type === 'led'); a.editor.select({ part: led.id }); return a.proj.parts.length; });
  await page.locator('[data-home-link]:visible').first().click();
  await expect(page.locator('#home')).toBeVisible();
  await expect(page.locator('#homeTitle')).toBeFocused();
  await page.keyboard.press('Delete');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Control+Enter');
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => { const a = (window as unknown as W).app; return { parts: a.proj.parts.length, running: !!(a.running || (a.run && a.run.active)) }; });
  expect(after.parts).toBe(before);
  expect(after.running).toBe(false);
  // Back from the home, over an address that names a project, returns to the editor instead of trapping the visitor.
  await page.goBack();
  await expect(page.locator('#home')).toBeHidden();
  // Ctrl+K works on the home, and what it opens closes the home.
  await page.goForward();
  await expect(page.locator('#home')).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(page.locator('#cmdkIn')).toBeVisible();
  await page.locator('#cmdkIn').fill('Open example: LED fade');
  await page.keyboard.press('Enter');
  await expect(page.locator('#home')).toBeHidden({ timeout: 10_000 });
  expect(errors).toEqual([]);
});

test('on a phone the editor\'s floating Run button and dial are not on the home', async ({ page }) => {
  const errors = await open(page, '/?ui=0', { size: { width: 390, height: 844 } });
  await expect(page.locator('#home')).toBeVisible();
  for (const sel of ['#mIgnite', '#mDial']) {
    if (await page.locator(sel).count()) await expect(page.locator(sel), sel).toBeHidden();
  }
  expect(errors).toEqual([]);
});

test('a returning visitor whose address carries the editor\'s own ?p= and #workbench still lands on the home; a reload mid-work stays in the editor', async ({ page }) => {
  const errors = await open(page, '/?ui=6');
  await page.evaluate(async () => { const w = window as any; await w.app.importProject(Object.assign(w.Examples.newBlank('esp32'), { name: 'Bookmarked' })); w.app.cmd.save(); });
  const id = await page.evaluate(() => String((window as unknown as W).app.proj.id));
  // A new tab (new session storage) opened on the address the editor leaves behind.
  const tab = await page.context().newPage();
  await tab.route(/127\.0\.0\.1:\d+\/(index\.html)?(\?[^#]*)?$/, async (route: Route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace('<head>', '<head>\n<meta name="features" content="home=1">') });
  });
  await tab.route('**/auth/session', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ signed_in: false, providers: {}, csrf: '', display_name: '' }) }));
  await tab.route('**/api/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  await tab.goto('/?ui=6&p=' + id + '#workbench');
  await expect.poll(() => tab.evaluate(() => !!(window as unknown as W).app?.cmd)).toBe(true);
  await expect(tab.locator('#home')).toBeVisible();
  await expect(tab.locator('#homeStudioTitle')).toHaveText('Bookmarked');
  await tab.locator('#home .home-primary').click();
  await expect(tab.locator('#home')).toBeHidden();
  // Reloading while working keeps the editor.
  await tab.reload();
  await expect.poll(() => tab.evaluate(() => !!(window as unknown as W).app?.cmd)).toBe(true);
  await tab.waitForTimeout(500);
  await expect(tab.locator('#home')).toBeHidden();
  // A link to another mode is honoured even in a new tab.
  const other = await page.context().newPage();
  await other.route(/127\.0\.0\.1:\d+\/(index\.html)?(\?[^#]*)?$/, async (route: Route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace('<head>', '<head>\n<meta name="features" content="home=1">') });
  });
  await other.route('**/api/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  await other.goto('/?ui=6#boards');
  await expect.poll(() => other.evaluate(() => !!(window as unknown as W).app?.cmd)).toBe(true);
  await expect(other.locator('#home')).toBeHidden();
  expect(errors).toEqual([]);
});
