import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

type LabWindow = Window & {
  app: {
    proj: { id?: string; name: string; code: string; parts: { id: string; type: string }[]; wires: unknown[] };
    editor: {
      svg: SVGSVGElement;
      view: { x: number; y: number; s: number };
      hooks: { changed(topology: boolean): void };
      render(): void;
      fit(): void;
    };
    sim: { partState(part: { id: string; type: string }): { i?: number } };
    store: { get(id: string): { code: string; parts: unknown[]; wires: unknown[] } };
    cmd: { save(): boolean; loadExample(key: string): Promise<boolean> };
  };
};

async function install(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return route.abort();
    return route.fallback();
  });
  await page.route('**/api/**', route => route.fulfill({
    contentType: 'application/json',
    body: route.request().method() === 'POST'
      ? JSON.stringify({ ok: true, id: '0123456789abcdef', cached: true, log: 'cached' })
      : '{"ok":true}',
  }));
  await page.routeWebSocket(/\/api\/run\//, socket => {
    socket.onMessage(() => {});
    socket.send(JSON.stringify({ t: 'session', sid: 'warm-test', grace_s: 30 }));
  });
  return errors;
}

async function ready(page: Page) {
  await expect.poll(() => page.evaluate(() => !!(window as LabWindow).app?.cmd)).toBe(true);
}

async function contrast(page: Page, selector: string) {
  const results = await new AxeBuilder({ page }).include(selector).withRules([
    'color-contrast', 'button-name', 'label', 'aria-valid-attr-value',
  ]).analyze();
  expect(results.violations.map(v => ({
    id: v.id, nodes: v.nodes.map(n => ({ target: n.target, summary: n.failureSummary })),
  }))).toEqual([]);
}

for (const width of [1440, 390]) {
  test(`warm entry and real browser simulation remain usable at ${width}px`, async ({ page }) => {
    const errors = await install(page);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.goto('/?resume=0&lessons=1&quiz=1&compare=1&missions=1');
    await ready(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    const home = page.locator('#boardHome');
    await expect(home).toBeVisible();
    await expect(home.locator('[data-board="esp32"] .board-render')).toBeVisible();
    await expect(home.locator('[data-board="pico"] .board-render')).toBeVisible();
    await page.screenshot({ path: test.info().outputPath(`after-entry-${width}.png`) });
    await contrast(page, '#boardHome');
    await home.locator('[data-board="esp32"]').click();
    await expect(home.locator('.board-focus-art')).toBeVisible();
    await home.getByRole('button', { name: 'Open Blink', exact: false }).first().click();
    await expect(home).toBeHidden();
    await expect.poll(() => page.evaluate(() => (window as LabWindow).app.proj.parts.length)).toBeGreaterThan(2);
    await expect(page.locator('#stage')).toBeVisible();
    if (width >= 720) await expect(page.locator('#code')).toBeVisible();

    // Code editing must use the original textarea and preserve copy-on-edit/local save.
    const sketch = 'function setup(){pinMode(2,OUTPUT)}\nfunction loop(){digitalWrite(2,HIGH);delay(120);digitalWrite(2,LOW);delay(120)}\n// warm workflow';
    if (width < 720) await page.evaluate(() => {
      const mobile = window as Window & { Mobile: { openDock(tab: string): void } };
      mobile.Mobile.openDock('code');
    });
    await page.locator('#selMode').selectOption('js');
    await page.locator('#code').fill(sketch);
    await page.keyboard.press('Control+s');
    const saved = await page.evaluate(() => {
      const app = (window as LabWindow).app;
      app.cmd.save();
      return { id: app.proj.id!, copy: app.store.get(app.proj.id!) };
    });
    expect(saved.copy.code).toContain('warm workflow');
    expect(saved.copy.wires.length).toBeGreaterThan(1);
    await page.evaluate(() => (document.getElementById('bRun') as HTMLButtonElement).click());
    await expect(page.locator('body')).toHaveClass(/running/);
    await expect.poll(() => page.evaluate(() => {
      const app = (window as LabWindow).app;
      const led = app.proj.parts.find(p => p.type === 'led')!;
      return Number(app.sim.partState(led).i || 0);
    })).toBeGreaterThan(0.0001);
    await page.evaluate(() => (document.getElementById('bStop') as HTMLButtonElement).click());
    await expect(page.locator('body')).not.toHaveClass(/running/);
    if (width < 720) await page.evaluate(() => {
      const mobile = window as Window & { Mobile: { setSheet(sheet: string): void } };
      mobile.Mobile.setSheet('');
    });
    await page.screenshot({ path: test.info().outputPath(`after-workbench-${width}.png`) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.reload();
    await ready(page);
    expect(await page.evaluate(id => (window as LabWindow).app.store.get(id).code, saved.id)).toContain('warm workflow');
    expect(errors).toEqual([]);
  });

}

test('parts search, pin-to-pin wiring, undo, and export use the actual editor', async ({ page }) => {
    const errors = await install(page);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/?ex=blank&resume=0');
    await ready(page);
    await page.locator('#palSearch').fill('resistor');
    await page.locator('#palList .pitem[data-type="resistor"]').click();
    await expect.poll(() => page.evaluate(() => (window as LabWindow).app.proj.parts.filter(p => p.type === 'resistor').length)).toBe(1);
    const partId = await page.evaluate(() => {
      const app = (window as LabWindow).app;
      app.editor.fit();
      return app.proj.parts.find(p => p.type === 'resistor')!.id;
    });
    const pins = await page.evaluate(id => {
      const app = (window as LabWindow).app;
      const extra = window as Window & {
        Parts: { T: Record<string, { pins(p: unknown): { name: string }[] }>; pinWorld(p: unknown, pin: unknown): { x: number; y: number } };
      };
      const esp = app.proj.parts.find(p => p.type === 'esp32')!;
      const resistor = app.proj.parts.find(p => p.id === id)!;
      const pin = (p: { type: string }, name: string) => {
        const world = extra.Parts.pinWorld(p, extra.Parts.T[p.type].pins(p).find(x => x.name === name)!);
        const rect = app.editor.svg.getBoundingClientRect();
        return { x: rect.left + (world.x - app.editor.view.x) * app.editor.view.s, y: rect.top + (world.y - app.editor.view.y) * app.editor.view.s };
      };
      return [pin(esp, 'D2'), pin(resistor, '1')];
    }, partId);
    const count = await page.evaluate(() => (window as LabWindow).app.proj.wires.length);
    await page.mouse.click(pins[0].x, pins[0].y);
    await page.mouse.click(pins[1].x, pins[1].y);
    await expect.poll(() => page.evaluate(() => (window as LabWindow).app.proj.wires.length)).toBe(count + 1);
    await page.locator('#bUndo').click();
    await expect.poll(() => page.evaluate(() => (window as LabWindow).app.proj.wires.length)).toBe(count);
    await page.locator('#bRedo').click();
    await expect.poll(() => page.evaluate(() => (window as LabWindow).app.proj.wires.length)).toBe(count + 1);
    await page.locator('#bSave').click();
    const download = page.waitForEvent('download');
    await page.locator('#bDownload').click();
    expect((await download).suggestedFilename()).toMatch(/\.json$/);
    expect(errors).toEqual([]);
});

test('theme preferences survive reload and learning views share the warm system', async ({ page }) => {
  await install(page);
  await page.goto('/?resume=0&lessons=1&quiz=1&compare=1');
  await ready(page);
  await page.locator('#boardHome [data-learn="esp32"]').click();
  await expect(page.locator('#learnPanel')).toBeVisible();
  await contrast(page, '#learnPanel');
  await page.screenshot({ path: test.info().outputPath('after-lesson-desktop.png') });
  await page.locator('#learnClose').click();
  await page.evaluate(() => (document.getElementById('bTheme') as HTMLButtonElement).click());
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await contrast(page, '#boardHome');
  await page.screenshot({ path: test.info().outputPath('after-dark-entry.png') });
});

test('workbench shell exposes output and keyboard resizing without changing saved layouts', async ({ page }) => {
  const errors = await install(page);
  await page.goto('/?ui=2&ex=blink&resume=0');
  await ready(page);
  await expect(page.locator('#ui2top')).toBeVisible();
  await expect(page.locator('#ui2DockBar [data-tab="net"]')).toBeVisible();
  await page.locator('#ui2DockBar [data-tab="net"]').click();
  await expect(page.locator('#tab-net')).toHaveClass(/on/);
  await page.evaluate(() => (window as LabWindow).app.cmd.loadExample('remote'));
  await page.locator('#ui2More').click();
  await page.locator('#ui2Pop [data-go="panel:dev"]').click();
  await expect(page.locator('#tab-dev')).toHaveClass(/on/);
  await page.locator('#ui2DockBar [data-tab="net"]').click();
  const grip = page.locator('#ui2DockGrip');
  const before = await page.locator('#dock').evaluate(e => e.getBoundingClientRect().height);
  await grip.focus();
  await page.keyboard.press('ArrowUp');
  expect(await page.locator('#dock').evaluate(e => e.getBoundingClientRect().height)).toBeGreaterThan(before);
  await page.locator('#ui2Boards').click();
  await expect(page.locator('#ui2Start')).toBeVisible();
  await page.getByRole('button', { name: /Open editor/ }).click();
  await expect(page.locator('#ui2Start')).toBeHidden();
  expect(errors).toEqual([]);
});

test('switching back keeps More and the interface choice reachable at desktop widths', async ({ page }) => {
  const errors = await install(page);
  for (const width of [1440, 1280, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/?ui=3&ex=blink&resume=0');
    await ready(page);
    await expect(page.locator('#ui3top')).toBeVisible();
    if (width > 1080) await page.locator('#uiSwitch').click();
    else {
      await page.locator('#ui3tabs [data-phone="more"]').click();
      await page.locator('#ui3more [data-go="classic"]').click();
    }
    await ready(page);
    await expect(page.locator('html')).not.toHaveAttribute('data-ui', '3');
    const more = page.locator('#bMore');
    await expect(more).toBeVisible();
    await more.click();
    await expect(page.locator('#tbMore')).toHaveClass(/open/);
    const switcher = page.locator('#uiSwitch');
    await expect(switcher).toBeVisible();
    await expect(switcher).toBeInViewport();
    if (width === 1440) await page.screenshot({ path: test.info().outputPath('more-after-switch-back.png') });
    await switcher.click();
    await ready(page);
    await expect(page.locator('html')).toHaveAttribute('data-ui', '3');
  }
  expect(errors).toEqual([]);
});

test('phone More still offers the interface choice after switching back', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?ui=3&resume=0');
  await ready(page);
  await page.locator('#ui3Classic').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-ui', '3');
  await page.locator('#mMenu').click();
  await expect(page.locator('#mMore')).toBeVisible();
  await page.locator('#mTryUi').click();
  await expect(page.locator('html')).toHaveAttribute('data-ui', '3');
  expect(errors).toEqual([]);
});
