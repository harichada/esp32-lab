// Schematic editing, phase 1, behind the "schedit" switch (SCHEMATIC_EDIT), which is off by default.
// On: in the Tidy schematic a part can be selected, dragged, nudged and turned; the position is kept on the
// part (part.sch), undone by the editor's Undo, saved with the project, and "Re-tidy" removes it again.
// Off: the schematic is the view-only one and nothing is written.
// Static files only: /api and the run socket are mocked, and every other host is blocked.
import fs from 'fs';
import path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page, type Route } from '@playwright/test';

const SHOTS = path.resolve(__dirname, '../../../hud-evidence');
type Sym = { id: string; kind: string; x: number; y: number; w: number; h: number; rot?: number };
type Lab = { app: any; Schematic: any };

async function open(page: Page, url: string, o: { switches?: string; size?: { width: number; height: number } } = {}) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    if (host === '127.0.0.1' || host === 'localhost') return route.fallback();
    return route.abort();
  });
  if (o.switches) await page.route(/127\.0\.0\.1:\d+\/(index\.html)?(\?[^#]*)?$/, async (route: Route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace('<head>', '<head>\n<meta name="features" content="' + o.switches + '">') });
  });
  await page.route('**/auth/session', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ signed_in: false, providers: {}, csrf: '', display_name: '' }) }));
  await page.route('**/api/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  await page.routeWebSocket(/\/api\//, (ws) => { ws.onMessage(() => {}); });
  await page.setViewportSize(o.size || { width: 1440, height: 900 });
  await page.goto(url);
  await expect.poll(() => page.evaluate(() => !!(window as any).app?.cmd)).toBe(true);
  return { errors };
}
/** Open the schematic in its Tidy arrangement and wait until it is drawn. */
async function schematic(page: Page) {
  const hud = await page.evaluate(() => document.documentElement.getAttribute('data-ui') === '6');
  if (hud) await page.locator('#hudViewSwitch [data-hview="sch"]').click();
  else await page.locator('#bViewSch').click();
  await expect(page.locator('body')).toHaveClass(/\bviewsch\b/);
  await expect.poll(() => page.evaluate(() => ((window as unknown as Lab).app.schematic?.model?.symbols || []).length)).toBeGreaterThan(1);
  await frames(page);
}
const frames = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))));
const symbols = (page: Page) => page.evaluate(() => ((window as unknown as Lab).app.schematic.model.symbols as Sym[]).map((s) => ({ id: s.id, kind: s.kind, x: s.x, y: s.y, w: s.w, h: s.h, rot: s.rot || 0 })));
const positions = (page: Page) => page.evaluate(() => Object.fromEntries(((window as unknown as Lab).app.proj.parts as any[]).filter((p) => p.sch).map((p) => [p.id, p.sch])));
const board = (page: Page) => page.evaluate(() => {
  const proj = (window as unknown as Lab).app.proj;
  return JSON.stringify({ parts: proj.parts.map((p: any) => [p.id, p.type, p.x, p.y, p.rot, p.props]), wires: proj.wires });
});
const scale = (page: Page) => page.evaluate(() => (window as unknown as Lab).app.schematic.view.s as number);
const hit = (page: Page, id: string) => page.locator(`#stageSch .sch-sym[data-pid="${id}"] .sch-hit`);
async function centre(page: Page, id: string) {
  const b = (await hit(page, id).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
/** Drag a symbol by a number of sheet units. */
async function drag(page: Page, id: string, dx: number, dy: number, opts: { shift?: boolean } = {}) {
  const c = await centre(page, id), s = await scale(page);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + (dx * s) / 2, c.y + (dy * s) / 2, { steps: 3 });
  await page.mouse.move(c.x + dx * s, c.y + dy * s, { steps: 3 });
  await page.mouse.up();
  await frames(page);
}
async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png') });
}
const byId = (list: Sym[], id: string) => list.find((s) => s.id === id)!;
const ON = '/?ui=6&ex=blink&resume=0#workbench';

test('off (the default): the schematic is view-only; a drag pans, R does nothing, and nothing is written', async ({ page }) => {
  const { errors } = await open(page, ON);
  await schematic(page);
  const before = await symbols(page), wasBoard = await board(page);
  const r = before.find((s) => s.kind === 'R')!;
  await expect(page.locator('#stageSch')).toHaveAttribute('aria-label', 'Electronic schematic, view only');
  await expect(page.locator('#schRetidy')).toHaveCount(0);
  await expect(page.locator('#stageSch')).not.toHaveClass(/sch-edit/);
  const view0 = await page.evaluate(() => ({ ...(window as unknown as Lab).app.schematic.view }));
  await drag(page, r.id, 80, 40);
  const view1 = await page.evaluate(() => ({ ...(window as unknown as Lab).app.schematic.view }));
  expect(view1.x).not.toBe(view0.x);                         // the sheet moved under the pointer, as it always has
  await hit(page, r.id).click();
  await page.keyboard.press('r');
  await page.keyboard.press('ArrowRight');
  await frames(page);
  expect(await symbols(page)).toEqual(before);
  expect(await positions(page)).toEqual({});
  expect(await board(page)).toBe(wasBoard);
  expect(await page.evaluate(() => (window as unknown as Lab).app.editor.undoS.length)).toBe(0);
  await hit(page, r.id).hover();
  await expect(page.locator('#tip')).toContainText('Schematic is view-only');
  expect(errors).toEqual([]);
});

test('off: a project that carries hand-set positions still opens in the Tidy layout', async ({ page }) => {
  await open(page, ON);
  await schematic(page);
  const tidy = await symbols(page);
  await page.evaluate(() => {
    const lab = window as unknown as Lab;
    for (const p of lab.app.proj.parts) p.sch = { x: 900, y: 900, r: 1 };
    lab.app.schematic.invalidate();
  });
  await frames(page); await frames(page);
  expect(await symbols(page)).toEqual(tidy);
});

test('on: drag a part and it stays there; the breadboard is untouched; Undo, Redo and Re-tidy work', async ({ page }) => {
  const { errors } = await open(page, ON, { switches: 'schedit=1' });
  await schematic(page);
  const tidy = await symbols(page), wasBoard = await board(page);
  const r = tidy.find((s) => s.kind === 'R')!;
  await expect(page.locator('#stageSch')).toHaveClass(/sch-edit/);
  await expect(page.locator('#stageSch')).toHaveAttribute('aria-label', /Drag a part to move it/);
  await expect(page.locator('#schRetidy')).toBeHidden();      // nothing has been moved yet
  expect(await positions(page)).toEqual({});

  await drag(page, r.id, 120, -60);
  const moved = await symbols(page);
  expect([byId(moved, r.id).x, byId(moved, r.id).y]).toEqual([r.x + 120, r.y - 60]);
  for (const s of tidy) if (s.id !== r.id) expect([byId(moved, s.id).x, byId(moved, s.id).y], s.id).toEqual([s.x, s.y]);
  expect(Object.keys(await positions(page)).sort()).toEqual(tidy.map((s) => s.id).sort());   // every symbol is pinned by the first move
  expect(await board(page)).toBe(wasBoard);                    // the breadboard view's parts and wires did not move
  await expect(page.locator(`#stageSch .sch-sym[data-pid="${r.id}"]`)).toHaveClass(/\bsel\b/);
  await expect(page.locator('#schRetidy')).toBeVisible();
  await shot(page, 'schedit-moved-1440');

  // One undo stack with the breadboard editor.
  await page.keyboard.press('Control+z');
  await frames(page);
  expect(await positions(page)).toEqual({});
  expect(await symbols(page)).toEqual(tidy);
  await page.keyboard.press('Control+y');
  await frames(page);
  expect(await symbols(page)).toEqual(moved);

  // Arrow keys nudge the selection one grid step; Shift makes it five.
  await hit(page, r.id).click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await frames(page);
  const nudged = byId(await symbols(page), r.id);
  expect([nudged.x, nudged.y]).toEqual([r.x + 130, r.y - 10]);

  // Re-tidy: back to the automatic sheet, in one undoable step.
  await page.locator('#schRetidy').click();
  await frames(page);
  expect(await positions(page)).toEqual({});
  expect(await symbols(page)).toEqual(tidy);
  await expect(page.locator('#schRetidy')).toBeHidden();
  await page.keyboard.press('Control+z');
  await frames(page);
  expect(byId(await symbols(page), r.id).x).toBe(r.x + 130);
  expect(await board(page)).toBe(wasBoard);
  expect(errors).toEqual([]);
});

test('on: R turns the selected symbol only, never the physical part; a board is not turned', async ({ page }) => {
  await open(page, ON, { switches: 'schedit=1' });
  await schematic(page);
  const tidy = await symbols(page), wasBoard = await board(page);
  const r = tidy.find((s) => s.kind === 'R')!, esp = tidy.find((s) => s.kind === 'ESP')!;
  await hit(page, r.id).click();
  await page.keyboard.press('r');
  await frames(page);
  const turned = byId(await symbols(page), r.id);
  expect([turned.w, turned.h, turned.rot]).toEqual([r.h, r.w, 1]);
  expect([turned.x + turned.w / 2, turned.y + turned.h / 2]).toEqual([r.x + r.w / 2, r.y + r.h / 2]);
  await expect(page.locator(`#stageSch .sch-sym[data-pid="${r.id}"] g[transform^="rotate(90"]`)).toHaveCount(1);
  expect(await board(page)).toBe(wasBoard);
  await shot(page, 'schedit-turned-1440');

  await page.evaluate((id) => (window as unknown as Lab).app.schedit.select([id], id), esp.id);   // the open Inspector covers part of the board
  await page.keyboard.press('r');
  await expect(page.locator('.toast').filter({ hasText: 'not turned here' })).toBeVisible();
  const still = byId(await symbols(page), esp.id);
  expect([still.w, still.h, still.rot]).toEqual([esp.w, esp.h, 0]);
  expect(await board(page)).toBe(wasBoard);
});

test('on: Shift-click and a Shift-drag box select several, and they move together', async ({ page }) => {
  await open(page, ON, { switches: 'schedit=1' });
  await schematic(page);
  const tidy = await symbols(page);
  const r = tidy.find((s) => s.kind === 'R')!, led = tidy.find((s) => s.kind === 'LED')!;
  await hit(page, r.id).click();
  await hit(page, led.id).click({ modifiers: ['Shift'] });
  expect((await page.evaluate(() => (window as unknown as Lab).app.schedit.selection())).sort()).toEqual([r.id, led.id].sort());
  await expect(page.locator('#stageSch .sch-sym.sel')).toHaveCount(2);
  await drag(page, r.id, 40, 80);                               // by either one; the open Inspector may cover the other
  const moved = await symbols(page);
  expect([byId(moved, r.id).x, byId(moved, r.id).y]).toEqual([r.x + 40, r.y + 80]);
  expect([byId(moved, led.id).x, byId(moved, led.id).y]).toEqual([led.x + 40, led.y + 80]);
  await expect(page.locator('#stageSch .sch-sym.sel')).toHaveCount(2);   // the selection survives the redraw

  // Shift-click again takes one out; Escape clears; a Shift-drag box picks up what it touches.
  await hit(page, r.id).click({ modifiers: ['Shift'] });
  expect(await page.evaluate(() => (window as unknown as Lab).app.schedit.selection())).toEqual([led.id]);
  await page.keyboard.press('Escape');
  await expect(page.locator('#stageSch .sch-sym.sel')).toHaveCount(0);
  const a = (await hit(page, r.id).boundingBox())!, b = (await hit(page, led.id).boundingBox())!;
  const x0 = Math.min(a.x, b.x) - 24, y0 = Math.min(a.y, b.y) - 24, x1 = Math.max(a.x + a.width, b.x + b.width) + 24, y1 = Math.max(a.y + a.height, b.y + b.height) + 24;
  await page.keyboard.down('Shift');
  await page.mouse.move(x0, y0); await page.mouse.down();
  await page.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 3 });
  await expect(page.locator('#stageSch .sch-marquee')).toHaveCount(1);
  await page.mouse.move(x1, y1, { steps: 3 }); await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(page.locator('#stageSch .sch-marquee')).toHaveCount(0);
  const picked = await page.evaluate(() => (window as unknown as Lab).app.schedit.selection());
  expect(picked).toEqual(expect.arrayContaining([r.id, led.id]));
});

test('on: positions are saved with the project and come back when it is opened again', async ({ page }) => {
  await open(page, ON, { switches: 'schedit=1' });
  await schematic(page);
  const tidy = await symbols(page);
  const r = tidy.find((s) => s.kind === 'R')!;
  await drag(page, r.id, 100, 100);                              // the example becomes the visitor's own copy
  const saved = await page.evaluate(() => { const lab = window as unknown as Lab; lab.app.flushAutosave(); return { id: lab.app.proj.id, example: lab.app.proj.example || '' }; });
  expect(saved.id).toBeTruthy();
  expect(saved.example).toBe('');
  const want = await positions(page), drawn = await symbols(page);
  await page.goto('/?ui=6&schedit=1#workbench');
  await expect.poll(() => page.evaluate(() => !!(window as any).app?.cmd)).toBe(true);
  await page.evaluate((id) => (window as unknown as Lab).app.openProject(id), saved.id);
  await expect.poll(() => page.evaluate(() => (window as unknown as Lab).app.proj?.id)).toBe(saved.id);
  expect(await positions(page)).toEqual(want);
  await schematic(page);
  expect(await symbols(page)).toEqual(drawn);
});

test('on: the "Like breadboard" arrangement is not editable and ignores hand-set positions', async ({ page }) => {
  await open(page, '/?ex=blink&resume=0', { switches: 'schedit=1' });
  await schematic(page);
  const tidy = await symbols(page);
  const r = tidy.find((s) => s.kind === 'R')!;
  await drag(page, r.id, 100, 0);
  await expect(page.locator('#schRetidy')).toBeVisible();
  const boardBtn = page.locator('#schLayBoard');
  test.skip(!(await boardBtn.isVisible()), 'this build does not offer the breadboard arrangement');
  await boardBtn.click();
  await frames(page); await frames(page);
  await expect(page.locator('#stageSch')).not.toHaveClass(/sch-edit/);
  await expect(page.locator('#schRetidy')).toBeHidden();
  await page.locator('#schLayTidy').click();
  await frames(page); await frames(page);
  expect(byId(await symbols(page), r.id).x).toBe(r.x + 100);
});

test('on: the schematic passes the accessibility scan and Re-tidy has a visible focus ring', async ({ page }) => {
  await open(page, ON, { switches: 'schedit=1' });
  await schematic(page);
  const r = (await symbols(page)).find((s) => s.kind === 'R')!;
  await drag(page, r.id, 60, 60);
  const btn = page.locator('#schRetidy');
  await btn.focus();
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
  expect(await btn.evaluate((el) => { const cs = getComputedStyle(el); return el.matches(':focus-visible') && cs.outlineStyle === 'solid' && parseFloat(cs.outlineWidth) >= 2; })).toBe(true);
  const res = await new AxeBuilder({ page }).include('#stageWrap').analyze();
  expect(res.violations.map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', '))).toEqual([]);
});

test('on: a duplicated part takes its own place beside the sheet, can be moved, and a no-op adds no undo step', async ({ page }) => {
  await open(page, ON, { switches: 'schedit=1' });
  await schematic(page);
  const r = (await symbols(page)).find((s) => s.kind === 'R')!;
  await drag(page, r.id, 60, 0);
  const copyId = await page.evaluate((id) => {
    const lab = window as unknown as Lab;
    lab.app.editor.select({ part: id });
    lab.app.editor.duplicateSel();
    const made = lab.app.proj.parts[lab.app.proj.parts.length - 1];
    return made.sch === undefined ? made.id : '';
  }, r.id);
  expect(copyId).toBeTruthy();                                   // the copy did not inherit the original's place
  await frames(page); await frames(page);
  const all = await symbols(page);
  const copy = byId(all, copyId);
  for (const s of all) if (s.id !== copyId) expect(copy.x, s.id).toBeGreaterThanOrEqual(s.x + s.w + 60);
  await page.evaluate((id) => (window as unknown as Lab).app.schedit.select([id], id), copyId);
  const depth = () => page.evaluate(() => (window as unknown as Lab).app.editor.undoS.length);
  const d0 = await depth();
  await page.keyboard.press('ArrowLeft');
  await frames(page);
  expect(byId(await symbols(page), copyId).x).toBe(copy.x - 10);
  expect(await depth()).toBe(d0 + 1);

  // R twice in the same frame turns twice about the same centre.
  await page.evaluate((id) => (window as unknown as Lab).app.schedit.select([id], id), r.id);
  const was = byId(await symbols(page), r.id);
  await page.evaluate(() => { for (let i = 0; i < 2; i++) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true })); });
  await frames(page);
  const twice = byId(await symbols(page), r.id);
  expect([twice.rot, twice.w, twice.h, twice.x + twice.w / 2, twice.y + twice.h / 2]).toEqual([2, was.w, was.h, was.x + was.w / 2, was.y + was.h / 2]);

  // Opening another project drops the selection.
  await page.evaluate(() => (window as unknown as Lab).app.cmd.loadExample('button'));
  await expect.poll(() => page.evaluate(() => (window as unknown as Lab).app.schedit.selection().length)).toBe(0);
});
