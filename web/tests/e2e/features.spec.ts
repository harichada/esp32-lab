// Feature switches: what a visitor sees when an admin has switched features off.
// The page is served with the <meta name="features"> tag the server adds. Static files only; /api is mocked.
import { test, expect, type Page, type Route } from '@playwright/test';

async function open(page: Page, switches: string, url: string) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    return host === '127.0.0.1' || host === 'localhost' ? route.fallback() : route.abort();
  });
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
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(url);
  await expect.poll(() => page.evaluate(() => !!(window as any).app?.cmd)).toBe(true);
  return errors;
}
const optionValues = (page: Page) => page.locator('#selExample option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));

test('with every switch at its default nothing is hidden and Assemble is not offered', async ({ page }) => {
  const errors = await open(page, '', '/?ui=6&resume=0#workbench');
  await expect(page.locator('#hudHelp')).toBeVisible();
  await expect(page.locator('#tabs [data-tab="scope"]')).toBeVisible();
  await expect(page.locator('#hudTabLogic')).toBeVisible();
  await expect(page.locator('a[data-mode="quiz"]')).toHaveText('Quiz');
  expect(await page.evaluate(() => document.documentElement.className)).not.toMatch(/nof-(?!assemble|home|exbrowser|sponsor|schedit|projbrowser)/);
  expect(await page.evaluate(() => typeof (window as any).HudAssemble)).toBe('undefined');
  expect(errors).toEqual([]);
});

test('Glass HUD: switched-off help, scope, network, parts list and views are gone, and the rest still works', async ({ page }) => {
  const errors = await open(page, 'help=0,scope=0,net=0,bom=0,view3d=0,schematic=0', '/?ui=6&resume=0#workbench');
  for (const sel of ['#hudHelp', '#tabs [data-tab="scope"]', '#hudTabLogic', '#tabs [data-tab="net"]', '#tabs [data-tab="dev"]', '#tabs [data-tab="bom"]',
    '#hudViewSwitch [data-hview="3d"]', '#hudViewSwitch [data-hview="sch"]']) await expect(page.locator(sel), sel).toBeHidden();
  for (const sel of ['#tabs [data-tab="code"]', '#tabs [data-tab="serial"]', '#hudViewSwitch [data-hview="2d"]', '#hudCmdk']) await expect(page.locator(sel), sel).toBeVisible();
  await page.locator('#tabs [data-tab="serial"]').click();
  await expect(page.locator('#tabs [data-tab="serial"]')).toHaveClass(/on/);
  expect(errors).toEqual([]);
});

test('classic look: the Help button, the view buttons and the command palette follow the switches', async ({ page }) => {
  const errors = await open(page, 'help=0,view3d=0,scope=0', '/?ui=0&resume=0');
  await expect(page.locator('#bHelp')).toBeHidden();
  await expect(page.locator('#bView3d')).toBeHidden();
  await expect(page.locator('#bViewSch')).toBeVisible();
  await expect(page.locator('#tabs [data-tab="scope"]')).toBeHidden();
  await page.keyboard.press('Control+k');
  await expect(page.locator('#cmdkIn')).toBeVisible();
  const text = (await page.locator('#cmdkList').innerText()).toLowerCase();
  expect(text).not.toContain('open help');
  expect(text).not.toContain('3d view');
  expect(text).toContain('schematic view');
  expect(errors).toEqual([]);
});

test('switched-off example levels leave the menu, and a direct link to one is refused', async ({ page }) => {
  const errors = await open(page, 'ex_advanced=0,ex_bench=0', '/?ui=0&resume=0');
  const values = await optionValues(page);
  expect(values).toContain('blink');
  expect(values).toContain('fade');
  expect(values).not.toContain('remote');
  expect(values.filter((v) => /^b_/.test(v) || v === 'ic_555blink')).toEqual([]);
  const loaded = await page.evaluate(() => (window as any).app.cmd.loadExample('remote'));
  expect(loaded).toBe(false);
  expect(await page.evaluate(() => (window as any).Features.exampleBlocked('remote'))).toBe(true);
  expect(errors).toEqual([]);
});

test('Glass HUD: a learning mode an admin switched off has no tab and its link falls back, and a remembered Scope tab does not reopen', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('esp32lab.ui.dockTab', '"scope"'); } catch (e) { /* storage is optional */ } });
  const errors = await open(page, 'quiz=0,compare=0,scope=0', '/?ui=6&resume=0#quiz');
  await expect(page.locator('a[data-mode="quiz"]')).toHaveCount(0);
  await expect(page.locator('a[data-mode="compare"]')).toHaveCount(0);
  await expect(page.locator('a[data-mode="learn"]')).toBeVisible();
  await expect(page.locator('#hudQuiz')).toBeHidden();
  await page.locator('a[data-mode="workbench"]').click();
  await expect(page.locator('#tabs [data-tab="scope"]')).toBeHidden();
  await expect(page.locator('#tabs [data-tab="scope"].on')).toHaveCount(0);
  expect(errors).toEqual([]);
});
