// Places a Raspberry Pi Pico, runs Pico Blink, and watches the onboard LED.
// Pico is on unless the page uses ?pico=0. The static server adds no meta tag.
import { test, expect, type Page } from '@playwright/test';
import { inherited } from './inherited';

async function install(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    return host === '127.0.0.1' || host === 'localhost' ? route.fallback() : route.abort();
  });
  await page.route('**/api/**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '{"ok":true}',
  }));
  await page.routeWebSocket(/\/api\//, (ws) => { ws.onMessage(() => {}); });
  return errors;
}

test('the Pico board stays out of the page when the flag is off', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?pico=0&ex=blink&resume=0');
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { app?: { cmd?: unknown } }).app?.cmd)).toBe(true);
  const off = await page.evaluate(() => {
    const w = window as unknown as { PicoBoards?: unknown; Examples?: { LIST?: string[][] } };
    const keys = (w.Examples && w.Examples.LIST || []).map((row) => row[0]);
    return { loaded: w.PicoBoards != null, keys };
  });
  expect(off.loaded).toBe(false);
  expect(off.keys).not.toContain('pico-blink');
  await expect(page.locator('.pitem[data-type="pico"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Pico Blink places a Pico and the GP25 LED turns on and off', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?pico=1&ex=pico-blink&resume=0');
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { app?: { cmd?: unknown } }).app?.cmd)).toBe(true);
  await expect.poll(() => page.evaluate(() => {
    const app = (window as unknown as { app?: { proj?: { board?: string; mode?: string; parts?: { type: string }[] } } }).app;
    const types = (app && app.proj && app.proj.parts || []).map((p) => p.type);
    return !!(app && app.proj && app.proj.board === 'pico' && app.proj.mode === 'js' && types.includes('pico') && types.includes('breadboard'));
  })).toBe(true);
  const tile = page.locator('.pitem[data-type="pico"]');
  await tile.scrollIntoViewIfNeeded();
  await expect(tile).toBeVisible();
  const led = page.locator('#stage g[data-id="pico"] .pico-led');
  await expect(led).toHaveAttribute('data-on', '0');
  await page.locator('#bRun').click();
  await expect.poll(() => page.evaluate(() => {
    const app = (window as unknown as { app?: { run?: { kind?: string } } }).app;
    return app && app.run ? app.run.kind : '';
  })).toBe('js');
  const seen = new Set<string>();
  await expect.poll(async () => {
    const on = await led.getAttribute('data-on');
    if (on) seen.add(on);
    return [...seen].sort().join('');
  }, { timeout: 12_000 }).toBe('01');
  expect(errors).toEqual([]);
});

test('Studio Dark lists the Pico and can start a blank Pico project', async ({ page }) => {
  inherited('html data-theme is light where the test expects dark');
  const errors = await install(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?ui=3&pico=1&ex=pico-blink&resume=0');
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { app?: { proj?: { board?: string } } }).app?.proj)).toBe(true);
  await expect(page.locator('html')).toHaveAttribute('data-ui', '3');
  await expect(page.locator('#ui3Board')).toHaveText('Raspberry Pi Pico');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('body')).toHaveClass(/viewsch/);
  await expect(page.locator('#schLayTidy')).toHaveAttribute('aria-pressed', 'true');
  const tile = page.locator('.pitem[data-type="pico"]');
  await tile.scrollIntoViewIfNeeded();
  await expect(tile).toBeVisible();
  await expect(tile).toHaveAttribute('data-cat', 'Starter');
  await page.locator('#ui3Name').click();
  await page.locator('.ui3-menu').getByRole('menuitem', { name: 'New' }).click();
  const choice = page.locator('#newBlankDlg [data-k="pico"]');
  await expect(choice).toBeVisible();
  await choice.click();
  await expect.poll(() => page.evaluate(() => {
    const app = (window as unknown as { app?: { proj?: { board?: string; mode?: string; name?: string; parts?: { type: string }[] } } }).app;
    const types = (app && app.proj && app.proj.parts || []).map((p) => p.type);
    return !!(app && app.proj && app.proj.board === 'pico' && app.proj.mode === 'js' && types.includes('pico') && app.proj.name === 'New Pico project');
  })).toBe(true);
  expect(errors).toEqual([]);
});

test('Studio Dark phone parts sheet lists the Pico', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?ui=3&pico=1&ex=pico-blink&resume=0');
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { app?: { proj?: { board?: string } } }).app?.proj)).toBe(true);
  await page.locator('#ui3tabs [data-phone="parts"]').click();
  const tile = page.locator('.pitem[data-type="pico"]');
  await expect(tile).toBeVisible();
  await expect(page.locator('body')).toHaveClass(/ui3-parts/);
  expect(errors).toEqual([]);
});

test('Studio Dark at 390px snaps a tapped Pico onto the breadboard holes', async ({ page }) => {
  const errors = await install(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?ui=3&pico=1&ex=blink&view=2d&resume=0');
  await expect.poll(() => page.evaluate(() => {
    const app = (window as unknown as { app?: { proj?: { parts?: { type: string }[] } } }).app;
    return !!(app && app.proj && app.proj.parts && app.proj.parts.some((p) => p.type === 'breadboard'));
  })).toBe(true);
  await expect(page.locator('html')).toHaveAttribute('data-ui', '3');
  await page.evaluate(() => (window as unknown as { app: { cmd: { view2d: () => void } } }).app.cmd.view2d());
  await expect(page.locator('body')).not.toHaveClass(/viewsch/);
  await expect.poll(() => page.evaluate(() => {
    const stage = document.getElementById('stage');
    return stage ? stage.getBoundingClientRect().width : 0;
  })).toBeGreaterThan(200);
  await page.locator('#ui3tabs [data-phone="parts"]').click();
  const tile = page.locator('.pitem[data-type="pico"]');
  await tile.scrollIntoViewIfNeeded();
  await tile.click();
  const seat = await page.evaluate(() => {
    const w = window as unknown as {
      Parts: { pinWorld: (p: { x: number; y: number }, pin: { x: number; y: number; name: string }) => { x: number; y: number }; T: { breadboard: { pins: (p: unknown) => { name: string; x: number; y: number }[] }; pico: { pins: (p: unknown) => { x: number; y: number; name: string }[] } } };
      app: { proj: { parts: { id: string; type: string; x: number; y: number }[] } };
    };
    const picos = w.app.proj.parts.filter((p) => p.type === 'pico');
    const pico = picos[picos.length - 1];
    const bb = w.app.proj.parts.find((p) => p.type === 'breadboard');
    if (!pico || !bb) return { count: picos.length, pins: 0, missed: -1, top: 0, bot: 0 };
    const holes = new Set(w.Parts.T.breadboard.pins(bb).filter((h) => /^[a-j]\d+$/.test(h.name)).map((h) => Math.round(h.x) + ',' + Math.round(h.y)));
    const pins = w.Parts.T.pico.pins(pico).map((pin) => w.Parts.pinWorld(pico, pin));
    let missed = 0, top = 0, bot = 0;
    for (const pin of pins) {
      if (!holes.has(Math.round(pin.x) + ',' + Math.round(pin.y))) missed++;
      const y = Math.round(pin.y - bb.y);
      if (y >= 40 && y <= 80) top++;
      else if (y >= 110 && y <= 150) bot++;
    }
    return { count: picos.length, pins: pins.length, missed, top, bot };
  });
  expect(seat.count).toBe(1);
  expect(seat.pins).toBe(40);
  expect(seat.missed).toBe(0);
  expect(seat.top).toBe(20);
  expect(seat.bot).toBe(20);
  expect(errors).toEqual([]);
});

test('a Pico example loads the board without the flag', async ({ page }) => {
  const errors = await install(page);
  const picoReqs: string[] = [];
  page.on('request', (req) => { if (req.url().includes('pico.js')) picoReqs.push(req.url()); });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?ex=pico-blink&resume=0');
  await expect.poll(() => page.evaluate(() => {
    const app = (window as unknown as { app?: { proj?: { board?: string; example?: string } } }).app;
    return !!(app && app.proj && app.proj.board === 'pico' && app.proj.example === 'pico-blink' && document.querySelector('#stage g[data-id="pico"]'));
  })).toBe(true);
  expect(picoReqs.length).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

const GUEST_ALLOW = 'esp32,breadboard,led,resistor,pushbutton,potentiometer,buzzer,ground,vcc33,vcc5,label,pico,key';

async function installGuest(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    return host === '127.0.0.1' || host === 'localhost' ? route.fallback() : route.abort();
  });
  await page.route('**/*', async (route) => {
    const req = route.request();
    const pathName = new URL(req.url()).pathname;
    if (req.resourceType() !== 'document' || (pathName !== '/' && !pathName.endsWith('/index.html'))) return route.fallback();
    const res = await route.fetch();
    let body = await res.text();
    if (!body.includes('name="cl-auth"')) body = body.replace('<head>', '<head>\n<meta name="cl-auth" content="1">');
    if (!body.includes('name="guestparts"')) body = body.replace('<head>', '<head>\n<meta name="guestparts" content="' + GUEST_ALLOW + '">');
    if (!body.includes('guestparts.js')) body = body.replace('<script src="js/app.js', '<script src="js/guestparts.js?v=6"></script>\n<script src="js/app.js');
    await route.fulfill({ response: res, body });
  });
  await page.route('**/auth/session', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ signed_in: false, providers: { google: true, github: true }, csrf: '', display_name: '' }),
  }));
  await page.route('**/api/**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '{"ok":true}',
  }));
  await page.routeWebSocket(/\/api\//, (ws) => { ws.onMessage(() => {}); });
  return errors;
}

test('a signed-out guest can place a Pico and run the Pico examples', async ({ page }) => {
  const errors = await installGuest(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?pico=1&ex=blink&resume=0');
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { app?: { cmd?: unknown } }).app?.cmd)).toBe(true);
  const tile = page.locator('.pitem[data-type="pico"]');
  await tile.scrollIntoViewIfNeeded();
  await expect(tile).toBeVisible();
  await expect(tile).not.toHaveClass(/pitem-locked/);
  const servo = page.locator('.pitem[data-type="servo"]');
  await servo.scrollIntoViewIfNeeded();
  await expect(servo).toHaveClass(/pitem-locked/);
  await tile.click();
  await expect(page.locator('#authDlg')).toBeHidden();
  await expect.poll(() => page.evaluate(() => {
    const app = (window as unknown as { app?: { proj?: { parts?: { type: string }[] } } }).app;
    return (app && app.proj && app.proj.parts || []).some((p) => p.type === 'pico');
  })).toBe(true);
  for (const key of ['pico-blink', 'pico-button', 'pico-pot']) {
    const option = page.locator('#selExample option[value="' + key + '"]');
    await expect(option).toHaveCount(1);
    await expect(option).not.toHaveAttribute('data-locked', '1');
    await page.locator('#selExample').selectOption(key);
    await expect.poll(() => page.evaluate(() => {
      const app = (window as unknown as { app?: { proj?: { example?: string } } }).app;
      return app && app.proj ? app.proj.example : '';
    })).toBe(key);
    await expect(page.locator('#authDlg')).toBeHidden();
    await page.locator('#bRun').click();
    await expect.poll(() => page.evaluate(() => {
      const app = (window as unknown as { app?: { run?: { kind?: string } } }).app;
      return app && app.run ? app.run.kind : '';
    })).toBe('js');
    await expect(page.locator('#authDlg')).toBeHidden();
  }
  expect(errors).toEqual([]);
});

test('a saved Pico project draws the board without the flag', async ({ page }) => {
  const errors = await install(page);
  await page.addInitScript(() => {
    const proj = {
      name: 'Saved Pico', mode: 'js', board: 'pico',
      code: 'function setup() {\n}\n\nfunction loop() {\n}\n',
      parts: [
        { id: 'b', type: 'breadboard', x: 0, y: 0, rot: 0, props: {} },
        { id: 'pico', type: 'pico', x: 20, y: 60, rot: 0, props: { power: 'usb', variant: 'pico' } },
      ],
      wires: [],
    };
    localStorage.setItem('esp32lab.projects.v1', JSON.stringify({
      savedpico: { id: 'savedpico', name: proj.name, updated: 1, from: '', proj },
    }));
    localStorage.setItem('esp32lab.current.v1', 'savedpico');
  });
  const picoReqs: string[] = [];
  page.on('request', (req) => { if (req.url().includes('pico.js')) picoReqs.push(req.url()); });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?resume=0');
  await expect.poll(() => page.evaluate(() => {
    const app = (window as unknown as { app?: { proj?: { board?: string } } }).app;
    return !!(app && app.proj && app.proj.board === 'pico' && document.querySelector('#stage g[data-id="pico"]'));
  })).toBe(true);
  expect(picoReqs.length).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
