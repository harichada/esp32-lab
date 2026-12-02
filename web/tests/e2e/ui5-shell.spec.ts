// Blueprint Paper shell: top bar, dock, phone sheets, clean routes. The run stays up across routes.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function install(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.stack || String(err)));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.addInitScript(() => {
    try { localStorage.clear(); } catch { /* storage off */ }
  });
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    if (host === '127.0.0.1' || host === 'localhost') return route.fallback();
    return route.abort();
  });
  await page.route('**/auth/session', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ signed_in: false, providers: { google: true, github: true }, csrf: '', display_name: '' }),
  }));
  await page.route('**/api/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/api/compile') && !url.includes('/progress') && route.request().method() === 'POST') {
      const body = route.request().postDataJSON() as { job?: string } | null;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          id: 'run-e2e',
          cached: true,
          job: body && body.job ? body.job : '',
          log: '[0.2s] cached sketch\n',
        }),
      });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
  });
  await page.routeWebSocket(/\/api\/run\//, (socket) => {
    const sockets = (page as unknown as { __runs?: typeof socket[] }).__runs || [];
    sockets.push(socket);
    (page as unknown as { __runs?: typeof socket[] }).__runs = sockets;
    socket.onMessage(() => { /* the lab sends sync; the run stays open */ });
    socket.send(JSON.stringify({ t: 'session', sid: 's1', grace_s: 60, _n: 1 }));
    socket.send(JSON.stringify({ t: 'uart', d: 'hello from blink\n', _n: 2 }));
  });
  return errors;
}

async function ready(page: Page) {
  await expect.poll(() => page.evaluate(() => {
    const app = (window as unknown as { app?: { cmd?: unknown } }).app;
    return !!(app && app.cmd && document.getElementById('ui5-top'));
  })).toBe(true);
}

test('flag off leaves the current top bar', async ({ page }) => {
  const errors = await install(page);
  await page.goto('/?resume=0');
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { app?: { cmd?: unknown } }).app?.cmd)).toBe(true);
  await expect(page.locator('#ui5-top')).toHaveCount(0);
  await expect(page.locator('header#top')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the shell shows the top bar and every existing panel', async ({ page }) => {
  const errors = await install(page);
  await page.goto('/?ui=5&ex=blink&resume=0');
  await ready(page);
  await expect(page.locator('#ui5-logo')).toContainText('Open Source Box Lab');
  await expect(page.locator('#ui5-run')).toBeVisible();
  await expect(page.locator('header#top')).toBeHidden();
  for (const id of ['code', 'build', 'serial', 'scope', 'net', 'dev', 'bom', 'about']) {
    await page.locator('#ui5-dockhead [data-tab="' + id + '"]').click();
    await expect(page.locator('#tab-' + id)).toBeVisible();
  }
  await page.locator('#ui5-dockhead [data-tab="code"]').click();
  await expect(page.locator('#code')).toBeVisible();
  await expect(page.locator('#netLog')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('Blink runs from the pill and Ctrl+Enter, and the run survives route changes', async ({ page }) => {
  const errors = await install(page);
  await page.goto('/?ui=5&ex=blink&resume=0');
  await ready(page);
  await page.evaluate(() => {
    const live = (window as unknown as { app: { cmd: { stop: () => void }; _ui5Stops?: number } }).app;
    const orig = live.cmd.stop;
    live._ui5Stops = 0;
    live.cmd.stop = () => {
      live._ui5Stops = (live._ui5Stops || 0) + 1;
      return orig();
    };
  });
  await page.locator('#ui5-run').click();
  await expect(page.locator('.pill')).toHaveAttribute('data-phase', 'running');
  await expect(page.locator('#serial')).toContainText('hello from blink');
  await expect(page.locator('.cached')).toBeVisible();
  await page.evaluate(() => (window as unknown as { __UI5: { navigate: (path: string) => void } }).__UI5.navigate('/learn'));
  await expect(page).toHaveURL(/\/learn\?ui=5/);
  await page.evaluate(() => (window as unknown as { __UI5: { navigate: (path: string) => void } }).__UI5.navigate('/lab'));
  await expect(page).toHaveURL(/\/lab\?ui=5/);
  const still = await page.evaluate(() => {
    const live = (window as unknown as { app: { run?: unknown; _ui5Stops?: number } }).app;
    return { running: !!live.run, stops: live._ui5Stops || 0 };
  });
  expect(still.running).toBe(true);
  expect(still.stops).toBe(0);
  const socket = (page as unknown as { __runs?: { send: (data: string) => void }[] }).__runs?.[0];
  expect(socket).toBeTruthy();
  socket.send(JSON.stringify({ t: 'uart', d: 'still streaming\n', _n: 3 }));
  await expect(page.locator('#serial')).toContainText('still streaming');
  await page.locator('#ui5-stop').click();
  await expect(page.locator('#ui5-run')).toBeVisible();
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('.pill')).toHaveAttribute('data-phase', 'running');
  await page.goBack();
  await expect(page).toHaveURL(/\/learn\?ui=5/);
  expect(await page.evaluate(() => !!(window as unknown as { app: { run?: unknown } }).app.run)).toBe(true);
  expect(errors).toEqual([]);
});

test('unknown paths toast and hash routes redirect when clean paths are on', async ({ page }) => {
  const errors = await install(page);
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const response = await route.fetch();
    const body = (await response.text()).replace('<head>', '<head><meta name="cleanpaths" content="1">');
    await route.fulfill({ status: response.status(), contentType: 'text/html', body });
  });
  await page.goto('/?ui=5&resume=0#/missions');
  await ready(page);
  await expect(page).toHaveURL(/\/missions\?ui=5/);
  expect(await page.evaluate(() => location.hash)).toBe('');
  await page.evaluate(() => (window as unknown as { __UI5: { navigate: (path: string) => void } }).__UI5.navigate('/not-a-page'));
  await expect(page.getByText("That page doesn't exist.")).toBeVisible();
  await expect(page).toHaveURL(/\/\?ui=5/);
  expect(errors).toEqual([]);
});

test('a hard reload of /missions boots the lab when the server falls back', async ({ page }) => {
  const errors = await install(page);
  await page.route((url) => url.pathname === '/missions', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const index = await page.request.get('/index.html');
    const body = (await index.text()).replace(
      '<head>',
      '<head><meta name="cleanpaths" content="1"><meta name="ui5" content="1"><base href="/">',
    );
    await route.fulfill({ status: 200, contentType: 'text/html', body });
  });
  await page.goto('/missions?resume=0');
  await ready(page);
  await expect(page.locator('#ui5-top')).toBeVisible();
  await expect(page.locator('#stage')).toBeVisible();
  expect(errors).toEqual([]);
});

test('keyboard focus runs from the top bar through the canvas to the dock', async ({ page }) => {
  const errors = await install(page);
  await page.goto('/?ui=5&resume=0');
  await ready(page);
  await page.locator('#ui5-logo').focus();
  expect(await page.evaluate(() => !!document.activeElement?.closest('#ui5-top'))).toBe(true);
  const order = await page.evaluate(() => {
    const sel = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';
    const region = (el: Element) => el.closest('#ui5-top') ? 'top' : el.closest('#dock, #ui5-dockhead') ? 'dock' : el.closest('#stageWrap, #stage') ? 'canvas' : 'other';
    return [...document.querySelectorAll(sel)].filter((el) => {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      return style.visibility !== 'hidden' && style.display !== 'none' && box.width > 0 && box.height > 0;
    }).map(region);
  });
  const top = order.indexOf('top');
  const canvas = order.indexOf('canvas');
  const dock = order.indexOf('dock');
  expect(top, order.slice(0, 8).join(',')).toBe(0);
  expect(canvas, order.slice(0, 20).join(',')).toBeGreaterThan(top);
  expect(dock, order.slice(0, 40).join(',')).toBeGreaterThan(canvas);
  const placed = await page.evaluate(() => {
    const bar = document.querySelector('#ui5-top');
    const stage = document.querySelector('#stage');
    const panels = document.querySelector('#ui5-dockhead');
    const after = Node.DOCUMENT_POSITION_FOLLOWING;
    if (!bar || !stage || !panels) return { topBeforeCanvas: false, canvasBeforeDock: false };
    return {
      topBeforeCanvas: !!(bar.compareDocumentPosition(stage) & after),
      canvasBeforeDock: !!(stage.compareDocumentPosition(panels) & after),
    };
  });
  expect(placed.topBeforeCanvas).toBe(true);
  expect(placed.canvasBeforeDock).toBe(true);
  await page.locator('#stage').focus();
  let reached = false;
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    reached = await page.evaluate(() => !!document.activeElement?.closest('#dock'));
    if (reached) break;
  }
  expect(reached).toBe(true);
  expect(errors).toEqual([]);
});

test('phone sheets fit a 390px screen and close with Esc and a swipe', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?ui=5&ex=blink&resume=0');
  await ready(page);
  const scroll = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
  expect(scroll).toBe(true);
  await expect(page.locator('#ui5-phone')).toBeVisible();
  await expect(page.locator('#ui5-logo .short')).toBeVisible();
  await expect(page.locator('#ui5-run')).toBeVisible();
  const small = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll('#ui5-phone button, #ui5-top button, #ui5-top a, #ui5-top input')];
    return nodes.filter((el) => {
      const box = el.getBoundingClientRect();
      return box.width > 0 && (box.width < 44 || box.height < 44);
    }).map((el) => (el.id || el.textContent || el.tagName).trim());
  });
  expect(small).toEqual([]);
  await page.locator('#ui5-phone [data-phone="code"]').click();
  await expect(page.locator('#ui5-sheet')).toBeVisible();
  await expect(page.locator('#code')).toBeVisible();
  const sheetSmall = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll('#ui5-sheet button, #ui5-sheet .grab')];
    return nodes.filter((el) => {
      const box = el.getBoundingClientRect();
      return box.width > 0 && (box.width < 44 || box.height < 44);
    }).map((el) => (el.id || el.textContent || 'grab').trim());
  });
  expect(sheetSmall).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.locator('#ui5-sheet')).toHaveCount(0);
  await page.locator('#ui5-phone [data-phone="observe"]').click();
  const handle = page.locator('#ui5-sheet .grab');
  const box = await handle.boundingBox();
  expect(box).toBeTruthy();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + 220, { steps: 8 });
    await page.mouse.up();
  }
  await expect(page.locator('#ui5-sheet')).toHaveCount(0);
  await page.locator('#ui5-phone [data-phone="parts"]').click();
  await expect(page.locator('#ui5-sheet')).toHaveAttribute('data-snap', 'peek');
  const up = await page.locator('#ui5-sheet .grab').boundingBox();
  if (up) {
    await page.mouse.move(up.x + up.width / 2, up.y + 20);
    await page.mouse.down();
    await page.mouse.move(up.x + up.width / 2, up.y - 140, { steps: 8 });
    await page.mouse.up();
  }
  await expect(page.locator('#ui5-sheet')).toHaveAttribute('data-snap', 'full');
  await page.locator('#ui5-sheet button', { hasText: 'Back' }).click();
  await expect(page.locator('#ui5-sheet')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('axe finds no serious or critical issues on the lab in either theme', async ({ page }) => {
  const errors = await install(page);
  await page.goto('/?ui=5&resume=0');
  await ready(page);
  async function serious() {
    const results = await new AxeBuilder({ page }).analyze();
    return results.violations
      .filter((item) => item.impact === 'serious' || item.impact === 'critical')
      .map((item) => item.impact + ' ' + item.id + ' ' + item.nodes.slice(0, 8).map((node) => node.target.join(' ') + ' :: ' + (node.failureSummary || '')).join(' || '));
  }
  expect(await serious()).toEqual([]);
  await page.evaluate(() => (window as unknown as { __UI5: { setTheme: (name: string) => void } }).__UI5.setTheme('dark'));
  expect(await serious()).toEqual([]);
  expect(errors).toEqual([]);
});
