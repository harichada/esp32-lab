import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

type LabWindow = Window & {
  Boards: { art(id: string): string };
  app: {
    proj: { example?: string; parts: { type: string }[] };
    readOnly: boolean;
    cmd: { loadExample(key: string): Promise<boolean>; view2d(): void; view3d(): Promise<void> };
    view3d?: { active: boolean; arts: { part: { type: string }; busy: boolean }[] };
  };
};

async function install(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const host = new URL(route.request().url()).hostname;
    return host === '127.0.0.1' || host === 'localhost' ? route.fallback() : route.abort();
  });
  await page.route('**/api/**', route => route.fulfill({ contentType: 'application/json', body: '{"ok":true}' }));
  await page.routeWebSocket(/\/api\//, socket => socket.onMessage(() => {}));
  return errors;
}

async function ready(page: Page) {
  await expect.poll(() => page.evaluate(() => !!(window as LabWindow).app?.cmd)).toBe(true);
}

for (const width of [1440, 390]) {
  test(`examples use board tabs and real circuit previews at ${width}px`, async ({ page }) => {
    const errors = await install(page);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.goto('/?ex=blink&resume=0');
    await ready(page);
    const original = await page.evaluate(() => JSON.stringify((window as LabWindow).app.proj));
    if (width === 390) {
      await page.locator('#benchPhone [data-bench="more"]').click();
      await page.locator('#benchExamples').click();
    } else await page.locator('#bExamples').click();
    const dialog = page.locator('#examplesDialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).not.toHaveAttribute('aria-busy', 'true');
    await expect(dialog.locator('tbody tr')).toHaveCount(42);
    const preview = dialog.locator('[data-example-preview="blink"]');
    await expect(preview.locator('[data-preview-type="esp32"]')).toBeVisible();
    expect(await preview.locator('.example-preview-wire').count()).toBe(3);
    const rect = await preview.boundingBox();
    expect(rect!.height).toBeGreaterThanOrEqual(170);
    await page.screenshot({ path: test.info().outputPath(`examples-esp32-${width}.png`) });
    await dialog.getByRole('button', { name: 'Beginner', exact: true }).click();
    const beginners = dialog.locator('tbody tr:visible');
    expect(await beginners.count()).toBeGreaterThan(0);
    expect(await beginners.count()).toBeLessThan(42);
    expect(await beginners.evaluateAll(rows => rows.every(row => (row as HTMLElement).dataset.level === 'Beginner'))).toBe(true);
    await dialog.locator('#exampleSearch').fill('no-such-circuit');
    await expect(dialog.locator('.example-empty')).toBeVisible();
    await dialog.locator('#exampleSearch').fill('');
    await expect(dialog.getByRole('button', { name: 'Beginner', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await dialog.getByRole('button', { name: 'All levels', exact: true }).click();
    await dialog.getByRole('tab', { name: /Raspberry Pi Pico/ }).click();
    await expect(dialog.locator('tbody tr')).toHaveCount(3);
    await expect(dialog.locator('[data-ex="blink"]')).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await expect(dialog.getByRole('tab', { name: /ESP32 DevKit/ })).toHaveAttribute('aria-selected', 'true');
    await dialog.getByRole('tab', { name: /Raspberry Pi Pico/ }).click();
    await dialog.locator('#exampleSearch').fill('Pico button');
    await expect(dialog.locator('tbody tr')).toHaveCount(1);
    await dialog.locator('#exampleSearch').fill('no-such-circuit');
    await expect(dialog.locator('.example-empty')).toContainText('No examples match');
    await dialog.locator('#exampleSearch').fill('');
    await expect(dialog.locator('tbody tr')).toHaveCount(3);
    expect(await page.evaluate(() => JSON.stringify((window as LabWindow).app.proj))).toBe(original);
    await expect(dialog.locator('[data-example-preview="pico-blink"] [data-preview-type="pico"]')).toBeVisible();
    await page.screenshot({ path: test.info().outputPath(`examples-pico-${width}.png`) });
    const accessibility = await new AxeBuilder({ page }).include('#examplesDialog').withRules([
      'color-contrast', 'button-name', 'label', 'aria-valid-attr-value', 'aria-required-children', 'aria-required-parent',
    ]).analyze();
    expect(accessibility.violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) }))).toEqual([]);
    await dialog.locator('[data-ex="pico-blink"]').click();
    await expect(dialog).toBeHidden();
    await expect.poll(() => page.evaluate(() => (window as LabWindow).app.proj.example)).toBe('pico-blink');
    expect(await page.evaluate(() => (window as LabWindow).app.readOnly)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    expect(errors).toEqual([]);
  });
}

for (const ui of ['', '2', '3']) {
  test(`the inline gallery uses the same board-tabbed table in interface ${ui || 'classic'}`, async ({ page }) => {
    const errors = await install(page);
    await page.goto('/?board=esp32&resume=0' + (ui ? '&ui=' + ui : ''));
    await ready(page);
    const gallery = page.locator(ui === '2' ? '#ui2StartGallery' : ui === '3' ? '#ui3Gallery' : '#boardGallery');
    await expect(gallery.locator('tbody tr')).toHaveCount(42);
    await gallery.getByRole('tab', { name: /Raspberry Pi Pico/ }).click();
    await expect(gallery.locator('tbody tr')).toHaveCount(3);
    await expect(gallery.locator('[data-ex="pico-button"]')).toBeVisible();
    await gallery.getByRole('button', { name: 'Advanced', exact: true }).click();
    await expect(gallery.locator('tbody tr:visible')).toHaveCount(0);
    await expect(gallery.locator('.example-empty')).toBeVisible();
    await gallery.getByRole('button', { name: 'All levels', exact: true }).click();
    await expect(gallery.locator('tbody tr:visible')).toHaveCount(3);
    expect(errors).toEqual([]);
  });
}

test('2D and 3D board artwork share real component faces and preserve both board models', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  for (const [example, type] of [['blink', 'esp32'], ['pico-blink', 'pico']] as const) {
    await page.goto('/?ex=' + example + '&resume=0');
    await ready(page);
    await expect(page.locator(`#lParts [data-board-component="${type === 'esp32' ? 'cp2102' : 'rp2040'}"]`)).toBeVisible();
    await page.screenshot({ path: test.info().outputPath(`board-${type}-2d.png`) });
    const artwork = await page.evaluate(boardType => (window as LabWindow).Boards.art(boardType), type);
    const origin = new URL(page.url()).origin;
    const detail = await page.context().newPage();
    try {
      await detail.setViewportSize({ width: 1100, height: 650 });
      await detail.setContent('<!doctype html><html data-theme="light"><head><link rel="stylesheet" href="' + origin +
        '/css/app.css?v=41"><link rel="stylesheet" href="' + origin + '/css/workbench.css?v=12"></head>' +
        '<body style="display:grid;place-items:center;padding:32px"><main style="width:100%;height:100%;display:flex;flex-direction:column">' +
        '<h1 style="font:500 28px Georgia,serif;margin:0 0 12px">' + (type === 'esp32' ? 'ESP32 DevKit V1' : 'Raspberry Pi Pico') +
        ' — component artwork</h1><div style="flex:1;display:grid;place-items:center;min-height:0">' + artwork +
        '</div></main></body></html>');
      await detail.locator('.board-art').evaluate(element => {
        element.setAttribute('style', 'width:100%;height:100%;max-height:530px;transform:none');
      });
      await detail.screenshot({ path: test.info().outputPath(`hardware-${type}-detail.png`) });
    } finally { await detail.close(); }
    await page.evaluate(() => (window as LabWindow).app.cmd.view3d());
    await expect.poll(() => page.evaluate(() => !!(window as LabWindow).app.view3d?.active), { timeout: 30000 }).toBe(true);
    await expect.poll(() => page.evaluate(boardType => {
      const view = (window as LabWindow).app.view3d;
      return !!view?.arts.some(art => art.part.type === boardType && !art.busy);
    }, type), { timeout: 30000 }).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`board-${type}-3d.png`) });
    await page.evaluate(() => (window as LabWindow).app.cmd.view2d());
  }
  expect(errors).toEqual([]);
});

test('a locked circuit keeps the current project and opens the existing sign-in flow', async ({ page }) => {
  const errors = await install(page);
  await page.route('**/*', async route => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const response = await route.fetch();
    let body = await response.text();
    body = body.replace('<head>', '<head><meta name="cl-auth" content="1"><meta name="guestparts" content="esp32,breadboard,led,resistor,pushbutton,potentiometer,buzzer,ground,vcc33,vcc5,label">')
      .replace('<script src="js/app.js', '<script src="js/guestparts.js?v=5"></script><script src="js/app.js');
    await route.fulfill({ response, body });
  });
  await page.route('**/auth/session', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ signed_in: false, providers: { google: true, github: true }, csrf: '', display_name: '' }),
  }));
  await page.goto('/?ex=blink&resume=0');
  await ready(page);
  await page.locator('#bExamples').click();
  await expect(page.locator('#examplesDialog')).not.toHaveAttribute('aria-busy', 'true');
  const row = page.locator('#examplesDialog tr', { has: page.locator('[data-ex="i2c"]') });
  await expect(row.locator('.example-lock')).toHaveText('Sign in required');
  await row.locator('[data-ex]').click();
  await expect(page.getByRole('dialog', { name: 'Sign in or create an account' })).toBeVisible();
  expect(await page.evaluate(() => (window as LabWindow).app.proj.example)).toBe('blink');
  expect(errors).toEqual([]);
});
