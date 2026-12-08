import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

type LabWindow = Window & {
  Parts: {
    T: Record<string, { pins(part: unknown): { name: string }[] }>;
    pinWorld(part: unknown, pin: unknown): { x: number; y: number };
  };
  app: {
    proj: {
      id?: string; name: string; code: string;
      parts: { id: string; type: string; x: number; y: number }[];
      wires: { id: string; a: { x: number; y: number }; b: { x: number; y: number }; pts?: { x: number; y: number }[] }[];
    };
    editor: {
      svg: SVGSVGElement;
      view: { x: number; y: number; s: number };
      hooks: { changed(topology: boolean): void };
      render(): void;
      fit(): void;
    };
    sim: { partState(part: { id: string; type: string }): { i?: number } };
    store: { get(id: string): { code: string; parts: unknown[]; wires: unknown[] } };
    run?: { kind: string };
    view3d?: { active: boolean; _frames: number; orbit: { goal: object } };
    cmd: { save(): boolean; loadExample(key: string): Promise<boolean>; view3d(): Promise<unknown> };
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

test('the studio resumes the actual saved circuit without replacing it while boards are explored', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?ui=0&ex=pico-blink&resume=0');
  await ready(page);
  const original = await page.evaluate(() => {
    const { app } = window as LabWindow;
    app.cmd.save();
    app.proj.name = 'My light experiment';
    app.cmd.save();
    return JSON.stringify(app.proj);
  });
  await page.getByRole('link', { name: 'Circuit Lab home' }).click();
  const home = page.locator('#boardHome');
  await expect(home.locator('#studioCircuitTitle')).toHaveText('My light experiment');
  await expect(home.locator('.studio-drawing [data-preview-type="pico"]')).toBeVisible();
  await expect(home.locator('[data-open-project]')).toHaveCount(1);
  await home.locator('[data-board="esp32"]').click();
  await expect(home.locator('.studio-runtime')).toContainText('ESP32');
  expect(await page.evaluate(() => JSON.stringify((window as LabWindow).app.proj))).toBe(original);
  await home.locator('[data-open-project]').click();
  await expect(home).toBeHidden();
  expect(await page.evaluate(() => JSON.stringify((window as LabWindow).app.proj))).toBe(original);
  expect(errors).toEqual([]);
});

test('medium-width tools and saved artwork stay clear of circuit content and metadata', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto('/?ui=0&ex=pico-blink&resume=0');
  await ready(page);
  await page.evaluate(() => {
    (window as LabWindow).app.cmd.save();
    const map = document.getElementById('minimap')!;
    if (map.classList.contains('off')) document.getElementById('bMap')!.click();
  });
  await expect(page.locator('.bench-overview #minimap')).toBeVisible();
  const bounds = await page.evaluate(() => ({
    stage: document.getElementById('stage')!.getBoundingClientRect().toJSON(),
    map: document.getElementById('minimap')!.getBoundingClientRect().toJSON(),
    tools: document.querySelector('.canvas-tools')!.getBoundingClientRect().toJSON(),
  }));
  expect(bounds.stage.width).toBeGreaterThan(550);
  expect(bounds.map.left).toBeGreaterThanOrEqual(bounds.stage.right);
  expect(bounds.tools.right).toBeLessThanOrEqual(bounds.stage.right);
  await page.getByRole('link', { name: 'Circuit Lab home' }).click();
  const art = page.locator('.studio-drawing .example-circuit');
  await expect(art).toBeVisible();
  const drawing = await art.boundingBox();
  const label = await page.locator('.studio-stage-heading').boundingBox();
  const caption = await page.locator('.studio-stage figcaption').boundingBox();
  expect(drawing!.y).toBeGreaterThanOrEqual(label!.y + label!.height);
  expect(drawing!.y + drawing!.height).toBeLessThanOrEqual(caption!.y - 8);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('#boardHome > .board-wrap [data-editor]').first().click();
  await expect(page.locator('#stageWrap > #minimap')).toHaveCount(1);
  expect(errors).toEqual([]);
});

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
    await expect(home.locator('.studio-stage')).toBeVisible();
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
    const metrics = await page.evaluate(() => ({
      code: parseFloat(getComputedStyle(document.getElementById('code')!).fontSize),
      line: parseFloat(getComputedStyle(document.getElementById('code')!).lineHeight),
      gutter: document.querySelector('.gutter div')!.getBoundingClientRect().height,
      highlight: parseFloat(getComputedStyle(document.querySelector('.code-hl')!).lineHeight),
    }));
    expect(metrics.code).toBeGreaterThanOrEqual(width === 390 ? 16 : 13);
    expect(metrics.gutter).toBeCloseTo(metrics.line, 1);
    expect(metrics.highlight).toBeCloseTo(metrics.line, 1);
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

for (const width of [1440, 390]) {
  test(`Home connects starter, discovery, and direct-editor paths at ${width}px`, async ({ page }) => {
    const errors = await install(page);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.goto('/?ui=0&resume=0');
    await ready(page);
    const home = page.locator('#boardHome');
    await expect(home).toBeVisible();
    await expect(page.locator('#stage')).toBeHidden();
    await home.locator('[data-home-starter]').click();
    await expect(home).toBeHidden();
    await expect.poll(() => page.evaluate(() => (window as LabWindow).app.proj.parts.some(p => p.type === 'esp32'))).toBe(true);
    await page.getByRole('link', { name: 'Circuit Lab home' }).click();
    await expect(home).toBeVisible();
    await home.locator('[data-browse-examples]').first().click();
    const examples = page.locator('#examplesDialog');
    await expect(examples).not.toHaveAttribute('aria-busy', 'true');
    await examples.locator('[data-ex="button"]').click();
    await expect(examples).toBeHidden();
    await expect(home).toBeHidden();
    if (width === 390) {
      await page.locator('#benchPhone [data-bench="more"]').click();
      await expect(page.locator('#benchHome')).toBeInViewport();
      await page.locator('#benchHome').click();
    } else await page.locator('#bBoards').click();
    await expect(home).toBeVisible();
    const project = await page.evaluate(() => JSON.stringify((window as LabWindow).app.proj));
    await home.locator('[data-editor]').click();
    await expect(page.locator('#stage')).toBeVisible();
    expect(await page.evaluate(() => JSON.stringify((window as LabWindow).app.proj))).toBe(project);
    expect(errors).toEqual([]);
  });

  test(`projects have an accessible, responsive and keyboard-contained workspace at ${width}px`, async ({ page }) => {
    await install(page);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.goto('/?ui=0&ex=blink&resume=0');
    await ready(page);
    await page.evaluate(() => {
      const { app } = window as LabWindow;
      app.cmd.save();
      app.proj.name = 'Environmental monitor with calibrated sensors and a longer project name';
      app.cmd.save();
      document.getElementById('bProjects')!.click();
    });
    const dialog = page.getByRole('dialog', { name: 'My Projects', exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('[data-a="close"]')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(dialog.locator('[data-a="del"]')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(dialog.locator('[data-a="close"]')).toBeFocused();
    await contrast(page, '#projDlg');
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await dialog.locator('[data-a="new"]').click();
    await expect(page.getByRole('dialog', { name: 'New blank project', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });
}

test('a keyboard pick by specification updates the illustrated inventory and its copy export', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?ui=0&ex=blink&resume=0');
  await ready(page);
  const search = page.getByRole('searchbox', { name: 'Search parts' });
  await search.fill('220 Ω');
  const group = page.locator('#palList .pcat[data-cat="Passive"]');
  await expect(group.locator('.pcat-count')).toHaveText('1');
  await group.press('Enter');
  const resistor = page.locator('#palList [data-type="resistor"]');
  await expect(resistor).toBeHidden();
  await group.press('Space');
  await expect(resistor).toBeVisible();
  await page.locator('#tabs [data-tab="bom"]').click();
  const table = page.getByRole('table', { name: /Parts list for Blink/ });
  const row = table.getByRole('row', { name: /Resistor 220Ω/ });
  await expect(row.locator('.bom-qty')).toHaveText('1');
  await resistor.press('Enter');
  await expect(row.locator('.bom-qty')).toHaveText('2');
  expect(await row.locator('.part-sample img').getAttribute('src')).toBe(await resistor.locator('.part-sample img').getAttribute('src'));
  await expect(row.getByRole('link', { name: /Find Resistor .* on Amazon/ })).toHaveAttribute('href', /^https:\/\/www\.amazon\.com\/s\?k=/);
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    writeText: async (value: string) => { document.body.dataset.copied = value; },
  } }));
  await page.getByRole('button', { name: 'Copy list' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-copied', /2 × Resistor 220Ω/);
  await expect(page.locator('#bBomCopy')).toHaveText('Copied');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
    document.execCommand = () => false;
  });
  await page.locator('#bBomCopy').click();
  const manual = page.getByRole('textbox', { name: /Copy the selected list manually/ });
  await expect(manual).toBeFocused();
  await expect(manual).toHaveValue(/2 × Resistor 220Ω/);
  await expect(page.locator('#bBomCopy')).toHaveText('Copy list');
  expect(errors).toEqual([]);
});

test('phone category and search recover from no matches and add once with fallback artwork', async ({ page }) => {
  const errors = await install(page);
  await page.route('**/assets/parts/led.webp', route => route.fulfill({ status: 404, body: '' }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?ui=0&ex=blink&resume=0');
  await ready(page);
  await page.locator('#benchPhone [data-bench="parts"]').click();
  await page.locator('#palette .m-chip[data-c="Passive"]').click();
  await page.getByRole('searchbox', { name: 'Search parts' }).fill('5 mm · red');
  await expect(page.getByText('No matching parts')).toBeVisible();
  await page.locator('#palette .m-chip[data-c="All"]').click();
  await expect(page.getByText('No matching parts')).toBeHidden();
  const led = page.locator('#mTrack [data-type="led"]');
  await expect(led.locator('.part-sample svg')).toBeVisible();
  const count = () => page.evaluate(() => (window as LabWindow).app.proj.parts.filter(p => p.type === 'led').length);
  const before = await count();
  await led.click();
  await expect.poll(count).toBe(before + 1);
  await page.locator('#benchPhone [data-bench="more"]').click();
  await page.locator('#mMore [data-d="bom"]').click();
  const row = page.getByRole('row', { name: /LED 5 mm, red/ });
  await expect(row.locator('.bom-qty')).toHaveText('2');
  await expect(page.getByRole('columnheader', { name: 'Amazon' })).toBeVisible();
  const link = await row.getByRole('link', { name: /Find LED 5 mm, red on Amazon/ }).boundingBox();
  expect(link!.width).toBeGreaterThanOrEqual(44);
  expect(link!.height).toBeGreaterThanOrEqual(44);
  expect(await page.locator('#tab-bom').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(errors).toEqual([]);
});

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
    const wireState = () => page.evaluate(({ id, index }) => {
      const { app, Parts } = window as LabWindow;
      const part = app.proj.parts.find(p => p.id === id)!, wire = app.proj.wires[index];
      return {
        part: { x: part.x, y: part.y },
        pin: Parts.pinWorld(part, Parts.T[part.type].pins(part).find(p => p.name === '1')!),
        wire: { id: wire.id, a: wire.a, b: wire.b, pts: wire.pts || [] },
      };
    }, { id: partId, index: count });
    const beforeMove = await wireState();
    const { x, y } = await page.evaluate(id => {
      const { app, Parts } = window as LabWindow;
      const part = app.proj.parts.find(p => p.id === id)!;
      const pins = Parts.T[part.type].pins(part).map(pin => Parts.pinWorld(part, pin));
      const point = app.editor.svg.createSVGPoint();
      point.x = (pins[0].x + pins[1].x) / 2;
      point.y = (pins[0].y + pins[1].y) / 2;
      const screen = point.matrixTransform(app.editor.svg.getScreenCTM()!);
      return { x: screen.x, y: screen.y };
    }, partId);
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x + 60, y + 40, { steps: 6 });
    const moving = await wireState();
    expect(moving.part).not.toEqual(beforeMove.part);
    expect(moving.wire.b).toEqual(moving.pin);
    expect(moving.wire.a).toEqual(beforeMove.wire.a);
    expect(moving.wire.pts).toEqual(beforeMove.wire.pts);
    await page.mouse.up();
    await page.locator('#bUndo').click();
    expect(await wireState()).toEqual(beforeMove);
    const follow = page.getByRole('checkbox', { name: 'Follow connections' });
    await expect(follow).toBeChecked();
    await follow.uncheck();
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x + 60, y + 40, { steps: 6 }); await page.mouse.up();
    const detached = await wireState();
    expect(detached.part).not.toEqual(beforeMove.part);
    expect(detached.pin).not.toEqual(detached.wire.b);
    expect(detached.wire).toEqual(beforeMove.wire);
    await follow.check();
    expect(await wireState()).toEqual(detached);
    await page.locator('#bUndo').click();
    expect(await wireState()).toEqual(beforeMove);
    await page.locator('#bRedo').click();
    expect(await wireState()).toEqual(detached);
    await page.locator('#bSave').click();
    const download = page.waitForEvent('download');
    await page.locator('#bDownload').click();
    expect((await download).suggestedFilename()).toMatch(/\.json$/);
    expect(errors).toEqual([]);
});

for (const ui of [0, 2, 3, 4]) {
  test(`wire follow is one persistent desktop and phone preference in UI ${ui}`, async ({ page }) => {
    const errors = await install(page);
    const phone = { width: 390, height: 844 }, desktop = { width: 1440, height: 1000 };
    const more = page.locator(ui === 2 ? '#ui2Phone [data-a="more"]' : ui === 3 ? '#ui3tabs [data-phone="more"]' : '#benchPhone [data-bench="more"]');
    const sheet = page.locator(ui === 2 ? '#ui2Pop' : ui === 3 ? '#ui3more' : '#mMore');
    const mobileSetting = sheet.getByRole(ui === 2 ? 'menuitemcheckbox' : 'checkbox', { name: 'Follow connections' });
    const inspectorSetting = page.locator('#side').getByRole('checkbox', { name: 'Follow connections' });
    await page.setViewportSize(phone);
    await page.goto(`/?ui=${ui}&ex=blink&resume=0`);
    await ready(page);
    await expect.poll(() => page.evaluate(() => (window as LabWindow).app.proj?.parts.length || 0)).toBeGreaterThan(0);
    const circuit = () => page.evaluate(() => JSON.stringify((window as LabWindow).app.proj));
    const original = await circuit();
    await more.click();
    await expect(mobileSetting).toBeChecked();
    await mobileSetting.uncheck();
    expect(await circuit()).toBe(original);
    await page.reload();
    await ready(page);
    await more.click();
    await expect(mobileSetting).not.toBeChecked();
    if (ui === 3) await sheet.locator('[data-go="close"]').click();
    await page.setViewportSize(desktop);
    if (ui === 2) await page.locator('#ui2SideTabs [data-side="props"]').click();
    await expect(inspectorSetting).not.toBeChecked();
    await inspectorSetting.focus();
    await page.keyboard.press('Space');
    await expect(inspectorSetting).toBeChecked();
    await page.setViewportSize(phone);
    await more.click();
    await expect(mobileSetting).toBeChecked();
    expect(errors).toEqual([]);
  });
}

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

test('collapsing Parts preserves a running 3D circuit and light/dark camera state', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?ui=0&ex=pico-blink&resume=0');
  await ready(page);
  await page.locator('#bRun').click();
  await expect(page.locator('body')).toHaveClass(/running/);
  await page.evaluate(() => (window as LabWindow).app.cmd.view3d());
  await expect.poll(() => page.evaluate(() => (window as LabWindow).app.view3d?._frames || 0)).toBeGreaterThan(15);
  await expect(page.locator('body')).toHaveClass(/view3d/);
  const center = page.locator('#center');
  const inspector = page.locator('#side');
  const before = await center.evaluate(e => e.getBoundingClientRect().width);
  const inspectorBefore = await inspector.evaluate(e => e.getBoundingClientRect().width);
  await page.locator('[data-collapse="palette"]').click();
  await expect.poll(() => center.evaluate(e => e.getBoundingClientRect().width)).toBeGreaterThan(before + 100);
  expect(await inspector.evaluate(e => e.getBoundingClientRect().width)).toBeCloseTo(inspectorBefore, 1);
  expect(await page.evaluate(() => (window as LabWindow).app.run?.kind)).toBe('js');
  await page.locator('[data-reopen="palette"]').click();
  await expect.poll(() => center.evaluate(e => e.getBoundingClientRect().width)).toBeCloseTo(before, 1);
  const goal = await page.evaluate(() => JSON.stringify((window as LabWindow).app.view3d!.orbit.goal));
  for (const theme of ['dark', 'light']) {
    if (!await page.locator('#bTheme').isVisible()) await page.locator('#bMore').click();
    await page.locator('#bTheme').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect.poll(() => page.evaluate(() => (window as LabWindow).app.view3d!.active)).toBe(true);
    expect(await page.evaluate(() => JSON.stringify((window as LabWindow).app.view3d!.orbit.goal))).toBe(goal);
  }
  if (await page.locator('#tbMore').evaluate(e => e.classList.contains('open'))) await page.locator('#bMore').click();
  await page.screenshot({ path: test.info().outputPath('warm-3d-bench.png') });
  await page.locator('#bStop').click();
  await expect(page.locator('body')).not.toHaveClass(/running/);
  expect(errors).toEqual([]);
});
