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
async function schematic(page: Page, least = 2) {
  const hud = await page.evaluate(() => document.documentElement.getAttribute('data-ui') === '6');
  if (hud) await page.locator('#hudViewSwitch [data-hview="sch"]').click();
  else await page.locator('#bViewSch').click();
  await expect(page.locator('body')).toHaveClass(/\bviewsch\b/);
  await expect.poll(() => page.evaluate(() => ((window as unknown as Lab).app.schematic?.model?.symbols || []).length)).toBeGreaterThanOrEqual(least);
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

// ---- phase 2: wiring ----
type Pin = { pid: string; pin: string };
const pinHit = (page: Page, at: Pin) => page.locator(`#stageSch .sch-pinhit[data-pid="${at.pid}"][data-pin="${at.pin}"]`);
/** Press a schematic pin. The Inspector can lie over part of the sheet, so the press goes to the pin itself. */
async function pressPin(page: Page, at: Pin) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());   // a real press on the sheet takes focus off the toolbar
  await pinHit(page, at).dispatchEvent('pointerdown', { button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true });
  await frames(page);
}
const netOf = (page: Page, at: Pin) => page.evaluate((q) => {
  const sym = (window as unknown as Lab).app.schematic.model.symbols.find((s: any) => s.id === q.pid);
  return sym.terms.find((t: any) => t.name === q.pin).net as number;
}, at);
const wires = (page: Page) => page.evaluate(() => (window as unknown as Lab).app.proj.wires.length as number);
const wiring = (page: Page) => page.evaluate(() => !!document.querySelector('#stageSch.sch-wiring'));
const D2: Pin = { pid: 'esp', pin: 'D2' }, R1A: Pin = { pid: 'R1', pin: '1' }, R1B: Pin = { pid: 'R1', pin: '2' }, LEDA: Pin = { pid: 'LED1', pin: 'A' };

test('off: the schematic has no pin targets and a press on a pin starts nothing', async ({ page }) => {
  await open(page, ON);
  await schematic(page);
  expect(await page.locator('#stageSch .sch-pinhit').count()).toBe(0);
  expect(await page.locator('#stageSch .sch-rubber').count()).toBe(0);
  expect(await wiring(page)).toBe(false);
});

test('on: a pin starts a wire with a rubber band and ringed targets; Esc cancels and nothing is written', async ({ page }) => {
  const { errors } = await open(page, ON, { switches: 'schedit=1' });
  await schematic(page);
  const before = await board(page);
  expect(await page.locator('#stageSch .sch-pinhit').count()).toBeGreaterThan(4);
  await pressPin(page, R1A);
  expect(await wiring(page)).toBe(true);
  await expect(pinHit(page, R1A)).toHaveClass(/\bfrom\b/);
  await expect(pinHit(page, D2)).toHaveClass(/\bno\b/);          // already on the same net
  await expect(pinHit(page, LEDA)).toHaveClass(/\bok\b/);
  await expect(page.locator('.hint').filter({ hasText: 'Esc cancels' }).first()).toContainText('Esc cancels');
  // The band follows the pointer.
  const box = (await page.locator('#stageSch').boundingBox())!;
  await page.locator('#stageSch').dispatchEvent('pointermove', { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, pointerId: 1, bubbles: true });
  await expect(page.locator('#stageSch .sch-rubber')).toHaveCount(1);
  expect(await page.locator('#stageSch .sch-rubber').getAttribute('d')).toMatch(/^M[-\d. ]+ H[-\d.]+ V[-\d.]+/);
  // A press on a pin that is already connected explains itself and keeps the wire in hand.
  await pressPin(page, D2);
  expect(await wiring(page)).toBe(true);
  await page.keyboard.press('Escape');
  expect(await wiring(page)).toBe(false);
  await expect(page.locator('#stageSch .sch-rubber')).toHaveCount(0);
  expect(await board(page)).toBe(before);
  expect(await page.evaluate(() => document.body.classList.contains('viewsch'))).toBe(true);   // Esc did not leave the schematic
  expect(errors).toEqual([]);
});

test('on: take the wires off a pin, connect it again pin to pin, undo and redo; the breadboard view and the netlist follow', async ({ page }) => {
  const { errors } = await open(page, ON, { switches: 'schedit=1' });
  await schematic(page);
  expect(await netOf(page, D2)).toBe(await netOf(page, R1A));
  const n0 = await wires(page);

  await pressPin(page, R1A);
  await page.keyboard.press('Delete');
  await frames(page);
  expect(await wires(page)).toBe(n0 - 1);
  expect(await netOf(page, D2)).not.toBe(await netOf(page, R1A));
  expect(await netOf(page, R1B)).toBe(await netOf(page, LEDA));      // the row joint is untouched

  await pressPin(page, D2);
  await expect(pinHit(page, R1A)).toHaveClass(/\bok\b/);
  await pressPin(page, R1A);
  await frames(page);
  expect(await wiring(page)).toBe(false);
  expect(await wires(page)).toBe(n0);
  expect(await netOf(page, D2)).toBe(await netOf(page, R1A));
  // One model: the wire is a project wire on the two pins, drawn in the breadboard view, and in the stored netlist.
  const made = await page.evaluate(() => {
    const lab = window as unknown as Lab, proj = lab.app.proj, w = proj.wires[proj.wires.length - 1];
    const net = (proj.netlist.nets as any[]).find((n) => n.pins.includes('esp:D2'));
    return { id: w.id as string, drawn: !!document.querySelector('#stage .wire[data-wid="' + w.id + '"]'), together: !!net && net.pins.includes('R1:1') };
  });
  expect(made.drawn).toBe(true);
  expect(made.together).toBe(true);
  await shot(page, 'schedit-wired-1440');

  await page.evaluate(() => (window as unknown as Lab).app.editor.undo());
  await frames(page);
  expect(await wires(page)).toBe(n0 - 1);
  expect(await netOf(page, D2)).not.toBe(await netOf(page, R1A));
  await page.evaluate(() => (window as unknown as Lab).app.editor.redo());
  await frames(page);
  expect(await netOf(page, D2)).toBe(await netOf(page, R1A));
  expect(errors).toEqual([]);
});

test('on: a click on a drawn wire selects its net, Delete removes its wires, Esc drops the selection', async ({ page }) => {
  await open(page, ON, { switches: 'schedit=1' });
  await schematic(page);
  const net = await netOf(page, D2);
  const line = page.locator(`#stageSch .sch-hitnet[data-net="${net}"]`).first();
  const press = async () => {
    await line.dispatchEvent('pointerdown', { button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, clientX: 10, clientY: 10 });
    await page.locator('#stageSch').dispatchEvent('pointerup', { button: 0, pointerId: 1, pointerType: 'mouse', bubbles: true, clientX: 10, clientY: 10 });
  };
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await press();
  await expect(line).toHaveClass(/\bsel\b/);
  await page.keyboard.press('Escape');
  await expect(line).not.toHaveClass(/\bsel\b/);
  const n0 = await wires(page);
  await press();
  await page.keyboard.press('Delete');
  await frames(page);
  expect(await wires(page)).toBe(n0 - 1);
  expect(await netOf(page, D2)).not.toBe(await netOf(page, R1A));
  await page.evaluate(() => (window as unknown as Lab).app.editor.undo());
  await frames(page);
  expect(await wires(page)).toBe(n0);
});

for (const on of [true, false]) {
  test(`breadboard view, switch ${on ? 'on' : 'off'}: a wire that ends on a loose part's pin ${on ? 'goes with the part' : 'stays where it was'} when the part is dragged`, async ({ page }) => {
    await open(page, ON, on ? { switches: 'schedit=1' } : {});
    // Lift the resistor off the breadboard and join its first leg to D2 with a wire that ends on the leg.
    const start = await page.evaluate(() => {
      const lab = window as unknown as Lab, app = lab.app, P = (window as any).Parts;
      app.cmd.makeCopy();
      const proj = app.proj, r = proj.parts.find((p: any) => p.id === 'R1'), y0 = r.y;
      const holes = new Set<string>();
      for (const q of proj.parts) if (q.type === 'breadboard') for (const pin of P.T.breadboard.pins(q)) { const w = P.pinWorld(q, pin); holes.add(w.x + ',' + w.y); }
      for (const dy of [-260, -220, -180, 220, 260, 300]) {
        r.y = y0 + dy;
        const at = P.pinWorld(r, P.T.resistor.pins(r)[0]);
        if (holes.has(at.x + ',' + at.y)) continue;
        app.editor.setProject(proj);
        const bb = document.querySelector('#stage .part[data-id="R1"]')!.getBoundingClientRect();
        for (let i = 1; i < 8; i++) for (let j = 1; j < 4; j++) {
          const x = bb.x + (bb.width * i) / 8, y = bb.y + (bb.height * j) / 4, top = document.elementFromPoint(x, y);
          if (!top || !top.closest('#stage .part[data-id="R1"]') || y > innerHeight - 120) continue;
          proj.wires.push({ id: 'wt', a: { x: 50, y: 150 }, b: { x: at.x, y: at.y }, pts: [], color: 'green' });
          app.editor.setProject(proj);
          return { x: at.x as number, y: at.y as number, gx: x, gy: y };
        }
      }
      return null;
    });
    expect(start).not.toBeNull();
    await frames(page);
    const b = { x: start!.gx, y: start!.gy, width: 0, height: 0 };
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + 30, b.y + b.height / 2 + 45, { steps: 6 });
    await page.mouse.move(b.x + b.width / 2 + 60, b.y + b.height / 2 + 90, { steps: 6 });
    await page.mouse.up();
    await frames(page);
    const end = await page.evaluate(() => {
      const lab = window as unknown as Lab, proj = lab.app.proj, r = proj.parts.find((p: any) => p.id === 'R1');
      const P = (window as any).Parts, at = P.pinWorld(r, P.T.resistor.pins(r)[0]);
      const w = proj.wires.find((q: any) => q.id === 'wt');
      return { pin: { x: at.x, y: at.y }, wire: w.b };
    });
    const was = { x: start!.x, y: start!.y };
    expect(end.pin).not.toEqual(was);                   // the part did move
    expect(end.wire).toEqual(on ? end.pin : was);
  });
}

test('breadboard view, switch on: two wired parts dragged together keep their wire, and each end moves once', async ({ page }) => {
  await open(page, ON, { switches: 'schedit=1' });
  const out = await page.evaluate(() => {
    const lab = window as unknown as Lab, app = lab.app, P = (window as any).Parts, ed = app.editor;
    app.cmd.makeCopy();
    const proj = app.proj, a = proj.parts.find((p: any) => p.id === 'R1');
    // Two resistors in a line off the board, one pitch apart end to end, joined A.2 - B.1; B.2 also wired to a fixed point.
    a.x = 400; a.y = -300;
    const pinsA = P.T.resistor.pins(a).map((pin: any) => P.pinWorld(a, pin));
    const step = pinsA[1].x - pinsA[0].x;
    const b = { id: 'R9', type: 'resistor', x: a.x + step + 10, y: a.y, rot: 0, props: { ...a.props } };
    proj.parts.push(b);
    const at = (p: any, i: number) => { const w = P.pinWorld(p, P.T.resistor.pins(p)[i]); return { x: w.x, y: w.y }; };
    proj.wires.push({ id: 'wab', a: at(a, 1), b: at(b, 0), pts: [], color: 'green' });
    ed.setProject(proj);
    const before = [a, b].map((p) => ({ part: p, pins: ed._pinWorlds(p) }));
    a.x += 10; b.x += 10;                                   // A's second leg is now where B's first leg was
    const warnings = ed._followGroup(before);
    const w = proj.wires.find((q: any) => q.id === 'wab');
    return { warnings: warnings.length, a: w.a, b: w.b, wantA: at(a, 1), wantB: at(b, 0) };
  });
  expect(out.warnings).toBe(0);
  expect(out.a).toEqual(out.wantA);
  expect(out.b).toEqual(out.wantB);
});

// ---- phase 3: parts ----
const BLANK = '/?ui=6&ex=blank&resume=0#workbench';
const JS_BLINK = 'function setup(){ pinMode(2, OUTPUT); }\nfunction loop(){ digitalWrite(2, HIGH); delay(300); digitalWrite(2, LOW); delay(300); }';
/** A point of the page over the empty sheet, a number of sheet units right of and below a symbol's corner. */
async function sheetPoint(page: Page, id: string, dx: number, dy: number) {
  const b = (await hit(page, id).boundingBox())!, s = await scale(page);
  return { x: b.x + b.width + dx * s, y: b.y + dy * s };
}
/** Click the sheet itself: the Inspector can lie over it, so the press and release go to the drawing. */
async function clickSheet(page: Page, at: { x: number; y: number }) {
  const o = { button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, clientX: at.x, clientY: at.y };
  await page.locator('#stageSch').dispatchEvent('pointerdown', o);
  await page.locator('#stageSch').dispatchEvent('pointerup', o);
  await frames(page);
}
const partIds = (page: Page) => page.evaluate(() => ((window as unknown as Lab).app.proj.parts as any[]).map((p) => p.id as string));
/** Pick a part in the parts list, as a click on its row does. */
const pick = (page: Page, type: string) => page.evaluate((t) => (document.querySelector('.pitem[data-type="' + t + '"]') as HTMLElement).click(), type);
const pressKey = async (page: Page, key: string) => { await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()); await page.keyboard.press(key); await frames(page); };
const circuit = (page: Page) => page.evaluate(() => {
  const m = (window as unknown as Lab).app.schematic.model, nets = new Map<number, string[]>();
  for (const s of m.symbols) for (const t of s.terms) { if (!nets.has(t.net)) nets.set(t.net, []); nets.get(t.net)!.push(s.id + ':' + t.name); }
  return [...nets.values()].filter((g) => g.length > 1).map((g) => g.sort().join(' ')).sort();
});

test('on: Blink built entirely in the schematic runs, the LED toggles, and it is the same circuit after save and reopen', async ({ page }) => {
  test.setTimeout(90_000);
  const { errors } = await open(page, BLANK, { switches: 'schedit=1' });
  await schematic(page, 1);
  // A JavaScript sketch, so the run needs no compiler.
  await page.evaluate((code) => {
    const mode = document.querySelector('#selMode') as HTMLSelectElement;
    mode.value = 'js'; mode.dispatchEvent(new Event('change', { bubbles: true }));
    const box = document.querySelector('#code') as HTMLTextAreaElement;
    box.value = code; box.dispatchEvent(new Event('input', { bubbles: true }));
  }, JS_BLINK);
  expect(await page.evaluate(() => (window as unknown as Lab).app.proj.mode)).toBe('js');
  const had = await partIds(page);

  // Click-to-place: pick the resistor in the parts list, then click the sheet.
  await pick(page, 'resistor');
  await expect(page.locator('#stageSch')).toHaveClass(/\bsch-placing\b/);
  await expect(page.locator('.hint').filter({ hasText: 'Click the sheet to place' }).first()).toBeVisible();
  expect(await partIds(page)).toEqual(had);                         // nothing is added until the sheet is clicked
  await clickSheet(page, await sheetPoint(page, 'esp', 80, 40));
  const rid = (await partIds(page)).find((id) => !had.includes(id))!;
  expect(rid).toBeTruthy();
  await expect(page.locator('#stageSch')).not.toHaveClass(/\bsch-placing\b/);
  expect(await page.evaluate(() => (window as unknown as Lab).app.schedit.selection())).toEqual([rid]);

  // Drag-to-place: the LED is dropped on the sheet from the parts list.
  const drop = await sheetPoint(page, 'esp', 200, 40);
  await page.evaluate((at) => {
    const dt = new DataTransfer(); dt.setData('text/x-part', 'led');
    const svg = document.querySelector('#stageSch')!;
    const over = new DragEvent('dragover', { dataTransfer: dt, clientX: at.x, clientY: at.y, bubbles: true, cancelable: true });
    svg.dispatchEvent(over);
    if (!over.defaultPrevented) throw new Error('the sheet did not accept the drag');
    svg.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: at.x, clientY: at.y, bubbles: true, cancelable: true }));
  }, drop);
  await frames(page);
  const lid = (await partIds(page)).find((id) => !had.includes(id) && id !== rid)!;
  expect(lid).toBeTruthy();
  // Both are real parts in the breadboard view, connected to nothing, and drawn where they were put.
  await expect(page.locator(`#stage .part[data-id="${rid}"]`)).toHaveCount(1);
  await expect(page.locator(`#stage .part[data-id="${lid}"]`)).toHaveCount(1);
  for (const g of await circuit(page)) { expect(g).not.toContain(rid + ':'); expect(g).not.toContain(lid + ':'); }
  const syms = await symbols(page);
  expect(byId(syms, lid).x).toBeGreaterThan(byId(syms, rid).x);

  // Wire it: D2 - resistor - LED - GND.
  for (const [a, b] of [[{ pid: 'esp', pin: 'D2' }, { pid: rid, pin: '1' }], [{ pid: rid, pin: '2' }, { pid: lid, pin: 'A' }], [{ pid: lid, pin: 'C' }, { pid: 'esp', pin: 'GND.1' }]] as Pin[][]) {
    await pressPin(page, a);
    await expect(pinHit(page, b)).toHaveClass(/\bok\b/);
    await pressPin(page, b);
    expect(await netOf(page, a)).toBe(await netOf(page, b));
  }
  expect(await netOf(page, { pid: lid, pin: 'C' })).toBe(0);
  await shot(page, 'schedit-blink-built-1440');

  // Run it: the LED's current goes on, off, and on again.
  const lit = () => page.evaluate((id) => {
    const app = (window as unknown as Lab).app;
    return app.sim.partState(app.proj.parts.find((p: any) => p.id === id)).i > 0.003;
  }, lid);
  await page.evaluate(() => (window as unknown as Lab).app.cmd.run());
  await expect.poll(lit, { timeout: 15_000, intervals: [50] }).toBe(true);
  await expect.poll(lit, { timeout: 15_000, intervals: [50] }).toBe(false);
  await expect.poll(lit, { timeout: 15_000, intervals: [50] }).toBe(true);
  await page.evaluate(() => (window as unknown as Lab).app.cmd.stop());

  // Save, reopen: the same circuit, the same places.
  const want = { circuit: await circuit(page), at: await positions(page), drawn: await symbols(page) };
  expect(want.circuit).toContain(['esp:D2', rid + ':1'].sort().join(' '));
  const id = await page.evaluate(() => { const lab = window as unknown as Lab; lab.app.flushAutosave(); return lab.app.proj.id as string; });
  expect(id).toBeTruthy();
  await page.goto('/?ui=6&schedit=1#workbench');
  await expect.poll(() => page.evaluate(() => !!(window as any).app?.cmd)).toBe(true);
  await page.evaluate((pid) => (window as unknown as Lab).app.openProject(pid), id);
  await expect.poll(() => page.evaluate(() => (window as unknown as Lab).app.proj?.id)).toBe(id);
  await schematic(page);
  expect(await circuit(page)).toEqual(want.circuit);
  expect(await positions(page)).toEqual(want.at);
  expect(await symbols(page)).toEqual(want.drawn);
  expect(errors).toEqual([]);
});

test('on: Esc drops a part in hand; Delete removes the selected part and leaves its wire loose; Undo brings the part back', async ({ page }) => {
  await open(page, BLANK, { switches: 'schedit=1' });
  await schematic(page, 1);
  const had = await partIds(page);
  await pick(page, 'led');
  await expect(page.locator('#stageSch')).toHaveClass(/\bsch-placing\b/);
  await pressKey(page, 'Escape');
  await expect(page.locator('#stageSch')).not.toHaveClass(/\bsch-placing\b/);
  await expect(page.locator('#stageSch .sch-ghost')).toHaveCount(0);
  expect(await partIds(page)).toEqual(had);

  await pick(page, 'resistor');
  await clickSheet(page, await sheetPoint(page, 'esp', 80, 40));
  const rid = (await partIds(page)).find((id) => !had.includes(id))!;
  await pressPin(page, { pid: 'esp', pin: 'D4' });
  await pressPin(page, { pid: rid, pin: '1' });
  const n = await wires(page);
  await page.evaluate((id) => (window as unknown as Lab).app.schedit.select([id], id), rid);
  await pressKey(page, 'Delete');
  expect(await partIds(page)).toEqual(had);
  expect(await wires(page)).toBe(n);                                 // the wire stays, as on the breadboard, and is shown as loose
  await expect(page.locator('#stageSch .sch-loose')).toHaveCount(1);
  await expect(page.locator(`#stage .part[data-id="${rid}"]`)).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as Lab).app.schedit.selection())).toEqual([]);
  await page.evaluate(() => (window as unknown as Lab).app.editor.undo());
  await frames(page);
  expect(await partIds(page)).toContain(rid);
  expect(await wires(page)).toBe(n);
  expect(await netOf(page, { pid: 'esp', pin: 'D4' })).toBe(await netOf(page, { pid: rid, pin: '1' }));
  await expect(page.locator('#stageSch .sch-loose')).toHaveCount(0);
});

test('on: Ctrl+D duplicates the selection beside it, Ctrl+C then Ctrl+V copies it, Ctrl+A selects every symbol', async ({ page }) => {
  await open(page, ON, { switches: 'schedit=1' });
  await schematic(page);
  const had = await partIds(page), before = await circuit(page);
  await page.evaluate(() => (window as unknown as Lab).app.schedit.select(['R1'], 'R1'));
  await pressKey(page, 'Control+d');
  const copy = (await partIds(page)).find((id) => !had.includes(id))!;
  expect(copy).toBeTruthy();
  expect(await page.evaluate(() => (window as unknown as Lab).app.schedit.selection())).toEqual([copy]);
  const syms = await symbols(page);
  expect([byId(syms, copy).x - byId(syms, 'R1').x, byId(syms, copy).y - byId(syms, 'R1').y]).toEqual([20, 20]);
  expect(await circuit(page)).toEqual(before);                      // the copy is connected to nothing
  const props = await page.evaluate((id) => { const ps = (window as unknown as Lab).app.proj.parts; return [ps.find((p: any) => p.id === 'R1').props, ps.find((p: any) => p.id === id).props]; }, copy);
  expect(props[1]).toEqual(props[0]);

  await page.evaluate(() => (window as unknown as Lab).app.schedit.select(['LED1'], 'LED1'));
  await pressKey(page, 'Control+c');
  await pressKey(page, 'Control+v');
  expect((await partIds(page)).length).toBe(had.length + 2);
  await pressKey(page, 'Control+a');
  expect((await page.evaluate(() => (window as unknown as Lab).app.schedit.selection())).length).toBe((await symbols(page)).length);
  // One Undo per copy.
  await page.evaluate(() => { const ed = (window as unknown as Lab).app.editor; ed.undo(); ed.undo(); });
  await frames(page);
  expect(await partIds(page)).toEqual(had);
});

test('on: the Inspector edits a part selected in the schematic, and the symbol shows the new value', async ({ page }) => {
  await open(page, ON, { switches: 'schedit=1' });
  await schematic(page);
  await page.evaluate(() => (window as unknown as Lab).app.schedit.select(['R1'], 'R1'));
  await page.locator(`#stageSch .sch-sym[data-pid="R1"] .sch-hit`).dispatchEvent('pointerdown', { button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true });
  await page.locator('#stageSch').dispatchEvent('pointerup', { button: 0, pointerId: 1, pointerType: 'mouse', bubbles: true });
  const field = page.locator('#insp [data-k="r"]').first();
  await expect(field).toBeVisible();
  await field.fill('4700');
  await field.dispatchEvent('change');
  await frames(page); await frames(page);
  expect(await page.evaluate(() => String((window as unknown as Lab).app.proj.parts.find((p: any) => p.id === 'R1').props.r))).toBe('4700');
  await expect(page.locator('#stageSch .sch-sym[data-pid="R1"]')).toContainText('4.7k');
});

test('off: picking a part in the parts list while the schematic is open adds it on the breadboard as before', async ({ page }) => {
  await open(page, BLANK);
  await schematic(page, 1);
  const had = await partIds(page);
  await pick(page, 'resistor');
  await frames(page);
  expect((await partIds(page)).length).toBe(had.length + 1);
  await expect(page.locator('#stageSch')).not.toHaveClass(/\bsch-placing\b/);
  expect(await page.evaluate(() => ((window as unknown as Lab).app.proj.parts as any[]).some((p) => p.sch))).toBe(false);
});

test('on: a part in hand is placed even when the click lands on a pin, picking a part drops a wire in progress, and the shortcuts leave an empty selection alone', async ({ page }) => {
  await open(page, ON, { switches: 'schedit=1' });
  await schematic(page);
  const had = await partIds(page);
  // With nothing selected Ctrl+D does nothing here, so the browser keeps it (Ctrl+C and Ctrl+V go on to the breadboard editor, as before).
  const kept = await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    return ['d'].map((key) => { const e = new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
  });
  expect(kept).toEqual([false]);
  expect(await partIds(page)).toEqual(had);

  await pressPin(page, R1A);
  expect(await wiring(page)).toBe(true);
  await pick(page, 'led');
  expect(await wiring(page)).toBe(false);
  await expect(page.locator('#stageSch')).toHaveClass(/\bsch-placing\b/);
  const pin = (await pinHit(page, LEDA).boundingBox())!;
  const o = { button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, clientX: pin.x + pin.width / 2, clientY: pin.y + pin.height / 2 };
  await pinHit(page, LEDA).dispatchEvent('pointerdown', o);
  await page.locator('#stageSch').dispatchEvent('pointerup', o);
  await frames(page);
  expect((await partIds(page)).length).toBe(had.length + 1);
  expect(await wiring(page)).toBe(false);
  await expect(page.locator('#stageSch')).not.toHaveClass(/\bsch-placing\b/);
});

// ---- phase 4: keyboard, screen reader, touch ----
const symEl = (page: Page, id: string) => page.locator(`#stageSch .sch-sym[data-pid="${id}"]`);
const focused = (page: Page) => page.evaluate(() => {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return '';
  const pin = el.closest('.sch-pinhit') as HTMLElement | null;
  if (pin) return pin.dataset.pid + ':' + pin.dataset.pin;
  const sym = el.closest('.sch-sym') as HTMLElement | null;
  return sym ? String(sym.dataset.pid) : el.tagName;
});
const selection = (page: Page) => page.evaluate(() => (window as unknown as Lab).app.schedit.selection() as string[]);

test('on, keyboard only: select, move, turn, disconnect and connect without a pointer; focus stays put through redraws', async ({ page }) => {
  const { errors } = await open(page, ON, { switches: 'schedit=1' });
  await schematic(page);
  // Every symbol is a named Tab stop; pins are named buttons.
  const names = await page.evaluate(() => [...document.querySelectorAll('#stageSch .sch-sym')].map((g) => [g.getAttribute('tabindex'), g.getAttribute('role'), g.getAttribute('aria-label') || '']));
  expect(names.length).toBeGreaterThan(2);
  for (const [tab, role, name] of names) { expect(tab).toBe('0'); expect(role).toBe('group'); expect(name.length).toBeGreaterThan(0); }
  await expect(pinHit(page, R1A)).toHaveAttribute('role', 'button');
  await expect(pinHit(page, R1A)).toHaveAttribute('aria-label', 'Pin 1 of R1, connected');
  await expect(pinHit(page, R1A)).toHaveAttribute('tabindex', '-1');          // not a Tab stop until its part is selected

  await symEl(page, 'R1').focus();
  await page.keyboard.press('Enter');
  expect(await selection(page)).toEqual(['R1']);
  await expect(page.locator('#schEditLive')).toContainText('R1 selected');
  await expect(pinHit(page, R1A)).toHaveAttribute('tabindex', '0');
  const was = byId(await symbols(page), 'R1');
  await page.keyboard.press('ArrowDown');
  await frames(page);
  expect(byId(await symbols(page), 'R1').y).toBe(was.y + 10);
  expect(await focused(page)).toBe('R1');                                      // the sheet was redrawn; focus is back on the part
  await page.keyboard.press('r');
  await frames(page);
  expect(byId(await symbols(page), 'R1').rot).toBe(1);
  expect(await focused(page)).toBe('R1');

  // Tab reaches the selected part's pins, with a visible ring.
  await page.keyboard.press('Tab');
  const first = await focused(page);
  expect(first).toMatch(/^R1:[12]$/);
  const ring = await page.evaluate(() => { const cs = getComputedStyle(document.activeElement as Element); return { w: parseFloat(cs.strokeWidth), stroke: cs.stroke }; });
  expect(ring.w).toBeGreaterThanOrEqual(2);
  expect(ring.stroke).not.toBe('none');

  // Delete on a pin takes its wires off; Enter starts a wire; Enter on another pin connects.
  await pinHit(page, R1A).focus();
  const n0 = await wires(page);
  await page.keyboard.press('Delete');
  await frames(page);
  expect(await wires(page)).toBe(n0 - 1);
  expect(await netOf(page, D2)).not.toBe(await netOf(page, R1A));
  expect(await focused(page)).toBe('R1:1');
  await page.keyboard.press('Enter');
  expect(await wiring(page)).toBe(true);
  await expect(page.locator('#schEditLive')).toContainText('Wire started from pin 1 of R1');
  await expect(pinHit(page, D2)).toHaveAttribute('tabindex', '0');           // a pin the wire may end on is now a Tab stop
  await page.keyboard.press('Escape');
  expect(await wiring(page)).toBe(false);
  await page.keyboard.press('Enter');
  await pinHit(page, D2).focus();
  await page.keyboard.press('Enter');
  await frames(page);
  expect(await wiring(page)).toBe(false);
  expect(await netOf(page, D2)).toBe(await netOf(page, R1A));
  await expect(page.locator('#schEditLive')).toContainText('Connected pin 1 of R1 to pin D2 of esp');
  expect(await focused(page)).toBe('esp:D2');

  // Shift+Enter adds a part to the selection.
  await symEl(page, 'R1').focus();
  await page.keyboard.press('Enter');
  await symEl(page, 'LED1').focus();
  await page.keyboard.press('Shift+Enter');
  expect((await selection(page)).sort()).toEqual(['LED1', 'R1']);
  expect(errors).toEqual([]);
});

test('on: the action bar offers what the keys do, and the sheet passes the accessibility scan with it open and with a wire in hand', async ({ page }) => {
  await open(page, ON, { switches: 'schedit=1' });
  await schematic(page);
  const bar = page.locator('#schEditBar');
  await expect(bar).toBeHidden();
  await page.evaluate(() => (window as unknown as Lab).app.schedit.select(['R1'], 'R1'));
  await expect(bar).toBeVisible();
  await expect(bar).toHaveAttribute('role', 'toolbar');
  expect(await bar.locator('.sch-act:visible').allTextContents()).toEqual(['Turn', 'Duplicate', 'Delete', 'Multi-select']);
  let scan = await new AxeBuilder({ page }).include('#stageSch').include('#schEditBar').analyze();
  expect(scan.violations.map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).join(', '))).toEqual([]);

  await bar.locator('[data-act="turn"]').click();
  await frames(page);
  expect(byId(await symbols(page), 'R1').rot).toBe(1);
  const had = await partIds(page);
  await bar.locator('[data-act="dup"]').click();
  await frames(page);
  expect((await partIds(page)).length).toBe(had.length + 1);
  await bar.locator('[data-act="del"]').click();
  await frames(page);
  expect(await partIds(page)).toEqual(had);
  await expect(bar).toBeHidden();

  await pressPin(page, R1A);
  expect(await bar.locator('.sch-act:visible').allTextContents()).toEqual(['Disconnect', 'Cancel']);
  scan = await new AxeBuilder({ page }).include('#stageSch').include('#schEditBar').analyze();
  expect(scan.violations.map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).join(', '))).toEqual([]);
  await bar.locator('[data-act="cancel"]').focus();
  await page.keyboard.press('Enter');
  expect(await wiring(page)).toBe(false);
  await expect(bar).toBeHidden();
  expect(await focused(page), 'focus went back to the sheet when the button went away').toMatch(/^(R1|LED1|esp)(:.+)?$/);
  // Each button's name is the words on it (voice control says what it sees).
  await page.evaluate(() => (window as unknown as Lab).app.schedit.select(['R1'], 'R1'));
  for (const b of await bar.locator('.sch-act').all()) expect(await b.getAttribute('aria-label')).toBeNull();
  // Deleting the focused part moves focus to one that is still there, and says so.
  await symEl(page, 'R1').focus();
  await page.keyboard.press('Delete');
  await frames(page);
  await expect(page.locator('#schEditLive')).toContainText('Deleted R1');
  expect(await focused(page)).toMatch(/^(LED1|esp)$/);
});

test('off: symbols are not Tab stops and there is no action bar or live region', async ({ page }) => {
  await open(page, ON);
  await schematic(page);
  expect(await page.locator('#stageSch .sch-sym[tabindex="0"]').count()).toBe(0);      // fully labelled symbols are not Tab stops, as before
  expect(await page.locator('#schEditBar:visible').count()).toBe(0);
  expect(await page.locator('.hint').filter({ hasText: 'click a pin' }).count()).toBe(0);
  // Changing view and coming back mounts nothing either.
  await page.evaluate(() => (window as unknown as Lab).app.cmd.view2d());
  await page.evaluate(() => (window as unknown as Lab).app.cmd.viewSch());
  await frames(page);
  await expect(page.locator('#schEditBar')).toHaveCount(0);
  await expect(page.locator('#schEditLive')).toHaveCount(0);
  expect(await page.locator('#stageSch [aria-roledescription="schematic part"]').count()).toBe(0);
});

test.describe('phone, 360 px, touch', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  const PHONE = { width: 360, height: 740 };
  async function phoneSchematic(page: Page, url = ON) {
    const out = await open(page, url, { switches: 'schedit=1', size: PHONE });
    await page.evaluate(() => (window as unknown as Lab).app.cmd.viewSch());
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('#stageSch .sch-pinhit').length)).toBeGreaterThan(4);
    await frames(page);
    await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
    return out;
  }
  /** A finger down and up on the sheet at a page point. */
  async function tap(page: Page, x: number, y: number) {
    const o = { button: 0, pointerId: 7, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: x, clientY: y };
    await page.evaluate(([px, py, ev]) => {
      // The app's own messages ("your change is in a copy") sit over the middle of a phone screen for a few seconds.
      document.querySelectorAll('.toast:not(.sch-toast)').forEach((t) => t.remove());
      const el = document.elementFromPoint(px as number, py as number)!;
      el.dispatchEvent(new PointerEvent('pointerdown', ev as PointerEventInit));
      document.querySelector('#stageSch')!.dispatchEvent(new PointerEvent('pointerup', ev as PointerEventInit));
    }, [x, y, o] as const);
    await frames(page);
  }
  const pinAt = async (page: Page, at: Pin) => { const b = (await pinHit(page, at).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };

  test('the hint speaks of taps, nothing overflows, and the action bar fits with full-size buttons clear of the toolbar', async ({ page }) => {
    const { errors } = await phoneSchematic(page);
    await expect(page.locator('.hint').filter({ hasText: 'Tap a pin, then another pin' }).first()).toBeAttached();
    await page.evaluate(() => (window as unknown as Lab).app.schedit.select(['R1'], 'R1'));
    await frames(page);
    const m = await page.evaluate(() => {
      const bar = document.querySelector('#schEditBar') as HTMLElement, r = bar.getBoundingClientRect();
      const btns = [...bar.querySelectorAll<HTMLElement>('.sch-act')].filter((b) => !b.hidden).map((b) => {
        const q = b.getBoundingClientRect(), top = document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2);
        return { text: b.textContent, w: q.width, h: q.height, left: q.left, right: q.right, clear: top === b, cut: b.scrollWidth > b.clientWidth + 1 };
      });
      return { bar: { left: r.left, right: r.right, top: r.top, bottom: r.bottom }, btns, page: document.documentElement.scrollWidth, vw: innerWidth, vh: innerHeight };
    });
    expect(m.page).toBeLessThanOrEqual(m.vw);
    expect(m.bar.left).toBeGreaterThanOrEqual(0);
    expect(m.bar.right).toBeLessThanOrEqual(m.vw);
    expect(m.bar.bottom).toBeLessThanOrEqual(m.vh);
    expect(m.btns.map((b) => b.text)).toEqual(['Turn', 'Duplicate', 'Delete', 'Multi-select']);
    for (const b of m.btns) {
      expect(b.h, b.text!).toBeGreaterThanOrEqual(44);
      expect(b.w, b.text!).toBeGreaterThanOrEqual(44);
      expect(b.clear, b.text + ' is not covered').toBe(true);
      expect(b.cut, b.text + ' is not cut off').toBe(false);
    }
    await shot(page, 'schedit-phone-selected-360');
    expect(errors).toEqual([]);
  });

  test('tap a pin, tap another pin: connected; a tap beside a pin still finds it; Disconnect and Cancel are buttons', async ({ page }) => {
    await phoneSchematic(page);
    const bar = page.locator('#schEditBar');
    // Take the wire off R1's first pin with the bar.
    const r = await pinAt(page, R1A);
    await tap(page, r.x, r.y);
    expect(await wiring(page)).toBe(true);
    expect(await bar.locator('.sch-act:visible').allTextContents()).toEqual(['Disconnect', 'Cancel']);
    const n0 = await wires(page);
    await bar.locator('[data-act="off"]').tap();
    await frames(page);
    expect(await wires(page)).toBe(n0 - 1);
    expect(await wiring(page)).toBe(false);
    // Connect again: a tap a few pixels off the pin, on the empty sheet, then a tap on the board pin.
    const r2 = await pinAt(page, R1A);
    const beside = { x: r2.x + 8, y: r2.y - 5 };                    // a finger is rarely dead centre
    await tap(page, beside!.x, beside!.y);
    expect(await wiring(page)).toBe(true);
    const d = await pinAt(page, D2);
    await tap(page, d.x, d.y);
    await frames(page);
    expect(await wiring(page)).toBe(false);
    expect(await wires(page)).toBe(n0);
    expect(await netOf(page, D2)).toBe(await netOf(page, R1A));
    // Cancel is a button too.
    await tap(page, r2.x, r2.y);
    expect(await wiring(page)).toBe(true);
    await bar.locator('[data-act="cancel"]').tap();
    expect(await wiring(page)).toBe(false);
    await shot(page, 'schedit-phone-wired-360');
  });

  test('a finger drags a part, Multi-select adds a second one, Turn and Delete work, and a part is placed with a tap', async ({ page }) => {
    await phoneSchematic(page);
    const bar = page.locator('#schEditBar');
    const c = await centre(page, 'R1'), s = await scale(page), was = byId(await symbols(page), 'R1');
    await page.evaluate(([x, y, dx]) => {
      const o = (cx: number, cy: number): PointerEventInit => ({ button: 0, pointerId: 9, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: cx, clientY: cy });
      const svg = document.querySelector('#stageSch')!;
      document.elementFromPoint(x, y)!.dispatchEvent(new PointerEvent('pointerdown', o(x, y)));
      for (let i = 1; i <= 4; i++) svg.dispatchEvent(new PointerEvent('pointermove', o(x + (dx * i) / 4, y - (dx * i) / 4)));
      svg.dispatchEvent(new PointerEvent('pointerup', o(x + dx, y - dx)));
    }, [c.x, c.y, 40 * s] as const);
    await frames(page);
    const now = byId(await symbols(page), 'R1');
    expect([now.x - was.x, now.y - was.y]).toEqual([40, -40]);
    expect(await selection(page)).toEqual(['R1']);

    await bar.locator('[data-act="more"]').tap();
    await expect(bar.locator('[data-act="more"]')).toHaveAttribute('aria-pressed', 'true');
    const l = await centre(page, 'LED1');
    await tap(page, l.x, l.y);
    expect((await selection(page)).sort()).toEqual(['LED1', 'R1']);
    await bar.locator('[data-act="turn"]').tap();
    await frames(page);
    const syms = await symbols(page);
    expect([byId(syms, 'R1').rot, byId(syms, 'LED1').rot]).toEqual([1, 1]);
    const had = await partIds(page);
    await bar.locator('[data-act="del"]').tap();
    await frames(page);
    expect((await partIds(page)).sort()).toEqual(had.filter((id) => id !== 'R1' && id !== 'LED1').sort());
    await expect(bar).toBeHidden();

    // Place a part: pick it in the parts list, then tap the sheet.
    await pick(page, 'led');
    await expect(page.locator('#stageSch')).toHaveClass(/\bsch-placing\b/);
    expect(await bar.locator('.sch-act:visible').allTextContents()).toEqual(['Cancel']);
    const box = (await page.locator('#stageSch').boundingBox())!;
    const free = await page.evaluate(([x0, y0, w, h]) => {
      for (let y = y0 + 40; y < y0 + h - 40; y += 24) for (let x = x0 + 24; x < x0 + w - 24; x += 24) {
        const el = document.elementFromPoint(x, y);
        if (el && el.id === 'stageSch') return { x, y };
      }
      return null;
    }, [box.x, box.y, box.width, box.height] as const);
    expect(free).not.toBeNull();
    await tap(page, free!.x, free!.y);
    expect((await partIds(page)).length).toBe(had.length - 1);
    await expect(page.locator('#stageSch')).not.toHaveClass(/\bsch-placing\b/);
  });
  test('a deleted part leaves a red loose wire; a tap selects it and Delete wire removes it', async ({ page }) => {
    const { errors } = await phoneSchematic(page);
    const n = await wires(page);
    await page.evaluate(() => (window as unknown as Lab).app.schedit.select(['R1'], 'R1'));
    await frames(page);
    await page.locator('#schEditBar [data-act="del"]').click();
    await frames(page);
    expect(await wires(page)).toBe(n);
    const loose = page.locator('#stageSch .sch-loose');
    await expect(loose).toHaveCount(1);
    await expect(page.locator('.hint').filter({ hasText: '1 loose wire shown in red: tap one to fix it.' }).first()).toBeAttached();
    await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
    await page.evaluate(() => (window as unknown as Lab).app.schematic.fit());
    await frames(page);
    const ring = (await loose.locator('.sch-loose-end').boundingBox())!;
    await tap(page, ring.x + ring.width / 2, ring.y + ring.height / 2);
    await expect(loose).toHaveClass(/\bsel\b/);
    const bar = page.locator('#schEditBar');
    expect(await bar.locator('.sch-act:visible').allTextContents()).toEqual(['Connect', 'Delete wire', 'Cancel']);
    const fits = await page.evaluate(() => { const r = (document.querySelector('#schEditBar') as HTMLElement).getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth; });
    expect(fits).toBe(true);
    await shot(page, 'schedit-phone-loose-360');
    await bar.locator('[data-act="delloose"]').click();
    await frames(page);
    expect(await wires(page)).toBe(n - 1);
    await expect(loose).toHaveCount(0);
    await expect(bar).toBeHidden();
    expect(errors).toEqual([]);
  });
});

// ---- phase 5: saved wire corners ----
const netLine = (page: Page, at: Pin) => page.evaluate((q) => {
  const m = (window as unknown as Lab).app.schematic.model;
  const net = m.symbols.find((s: any) => s.id === q.pid).terms.find((t: any) => t.name === q.pin).net;
  return (m.polys as any[]).filter((pl) => pl.net === net).map((pl) => pl.pts.map((p: any) => [p.x, p.y]));
}, at);
const pinXY = (page: Page, at: Pin) => page.evaluate((q) => {
  const t = (window as unknown as Lab).app.schematic.model.symbols.find((s: any) => s.id === q.pid).terms.find((x: any) => x.name === q.pin);
  return [t.x, t.y] as number[];
}, at);
/** The page point of a place on the sheet. */
const pagePoint = (page: Page, x: number, y: number) => page.evaluate(([sx, sy]) => {
  const v = (window as unknown as Lab).app.schematic, r = v.svg.getBoundingClientRect();
  return { x: r.left + (sx - v.view.x) * v.view.s, y: r.top + (sy - v.view.y) * v.view.s };
}, [x, y] as const);

test('on: the corners clicked while drawing a wire are kept: drawn through, saved, undone, reopened, and cleared by Re-tidy', async ({ page }) => {
  const { errors } = await open(page, ON, { switches: 'schedit=1' });
  await schematic(page);
  // Free the resistor's first pin, then draw the wire back to D2 with two corners on the way.
  await pressPin(page, R1A);
  await pressKey(page, 'Delete');
  const a = await pinXY(page, R1A), b = await pinXY(page, D2);
  const c1 = { x: Math.round((a[0] + 40) / 10) * 10, y: Math.round((a[1] - 80) / 10) * 10 };
  const c2 = { x: Math.round((b[0] - 60) / 10) * 10, y: Math.round((b[1] + 70) / 10) * 10 };
  await pressPin(page, R1A);
  await clickSheet(page, await pagePoint(page, c1.x, c1.y));
  await clickSheet(page, await pagePoint(page, c2.x, c2.y));
  await pressPin(page, D2);
  await frames(page);
  expect(await netOf(page, D2)).toBe(await netOf(page, R1A));
  const saved = await page.evaluate(() => { const ws = (window as unknown as Lab).app.proj.wires; return ws[ws.length - 1].sch; });
  expect(saved).toEqual([c1, c2]);
  const line = await netLine(page, R1A);
  expect(line.length).toBe(1);
  const pts = line[0];
  expect(pts[0]).toEqual(await pinXY(page, R1A));
  expect(pts[pts.length - 1]).toEqual(await pinXY(page, D2));
  expect(pts).toContainEqual([c1.x, c1.y]);
  expect(pts).toContainEqual([c2.x, c2.y]);
  for (let i = 1; i < pts.length; i++) expect(pts[i][0] === pts[i - 1][0] || pts[i][1] === pts[i - 1][1], 'square corners').toBe(true);
  await shot(page, 'schedit-corners-1440');

  // Moving the part keeps the corners; the end follows the pin.
  await drag(page, 'R1', 0, -30);
  const moved = (await netLine(page, R1A))[0];
  expect(moved[0]).toEqual(await pinXY(page, R1A));
  expect(moved).toContainEqual([c1.x, c1.y]);

  // Undo takes the move back, then the wire; Redo brings the wire and its corners back.
  await page.evaluate(() => { const ed = (window as unknown as Lab).app.editor; ed.undo(); ed.undo(); });
  await frames(page);
  expect(await netOf(page, D2)).not.toBe(await netOf(page, R1A));
  await page.evaluate(() => (window as unknown as Lab).app.editor.redo());
  await frames(page);
  expect((await netLine(page, R1A))[0]).toEqual(pts);

  // Save and reopen: the same line.
  const id = await page.evaluate(() => { const lab = window as unknown as Lab; lab.app.flushAutosave(); return lab.app.proj.id as string; });
  await page.goto('/?ui=6&schedit=1#workbench');
  await expect.poll(() => page.evaluate(() => !!(window as any).app?.cmd)).toBe(true);
  await page.evaluate((pid) => (window as unknown as Lab).app.openProject(pid), id);
  await expect.poll(() => page.evaluate(() => (window as unknown as Lab).app.proj?.id)).toBe(id);
  await schematic(page);
  expect((await netLine(page, R1A))[0]).toEqual(pts);

  // Re-tidy clears the corners with the positions, in one undoable step.
  await page.locator('#schRetidy').click();
  await frames(page);
  expect(await page.evaluate(() => ((window as unknown as Lab).app.proj.wires as any[]).some((w) => w.sch))).toBe(false);
  expect(await positions(page)).toEqual({});
  expect(await netOf(page, D2)).toBe(await netOf(page, R1A));      // still connected, now routed automatically
  await page.evaluate(() => (window as unknown as Lab).app.editor.undo());
  await frames(page);
  expect((await netLine(page, R1A))[0]).toEqual(pts);
  expect(errors).toEqual([]);
});

test('off: a project that carries saved corners is drawn with the automatic routes', async ({ page }) => {
  await open(page, ON);
  await schematic(page);
  const before = await netLine(page, R1A);
  await page.evaluate(() => {
    const lab = window as unknown as Lab, proj = lab.app.proj;
    for (const p of proj.parts) if (p.type !== 'breadboard') p.sch = { x: 100, y: 100 };
    for (const w of proj.wires) w.sch = [{ x: 500, y: -300 }];
    lab.app.schematic.invalidate();
    lab.app.schematic.rebuild(false);
  });
  await frames(page);
  expect(await netLine(page, R1A)).toEqual(before);
});

// ---- phase 6: a wire that leads nowhere is shown in red ----
const looseEls = (page: Page) => page.locator('#stageSch .sch-loose');
/** Contrast ratio of two CSS colours as the browser resolves them. */
const contrast = (page: Page, a: string, b: string) => page.evaluate(([ca, cb]) => {
  const lum = (c: string) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 1;
    const g = cv.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, 1, 1); g.fillStyle = c; g.fillRect(0, 0, 1, 1);
    const [r, gg, bl] = [...g.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); });
    return 0.2126 * r + 0.7152 * gg + 0.0722 * bl;
  };
  const la = lum(ca), lb = lum(cb);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}, [a, b] as const);

test('on: deleting a part leaves its wire loose and red; it can be selected, deleted, undone, and carried to another pin', async ({ page }) => {
  const { errors } = await open(page, ON, { switches: 'schedit=1' });
  await schematic(page);
  await expect(looseEls(page)).toHaveCount(0);
  const n = await wires(page);
  await page.evaluate(() => (window as unknown as Lab).app.schedit.select(['R1'], 'R1'));
  await pressKey(page, 'Delete');
  expect(await wires(page), 'the jumper from D2 stays, as it does on the breadboard').toBe(n);
  await expect(looseEls(page)).toHaveCount(1);
  await expect(looseEls(page)).toHaveAttribute('aria-label', 'Loose wire on pin D2 of esp: its other end is not connected to anything');
  await expect(looseEls(page)).toHaveAttribute('role', 'button');
  await expect(page.locator('.sch-toast').filter({ hasText: 'Deleted R1 · 1 wire is now loose, shown in red' })).toBeVisible();
  await expect(page.locator('#schEditLive')).toContainText('Deleted R1. 1 wire is now loose, shown in red.');
  await expect(page.locator('.hint').filter({ hasText: '1 loose wire shown in red: click one to fix it' }).first()).toBeAttached();

  // It starts on the pin, is red against the sheet, and is dashed and ringed as well.
  const look = await page.evaluate(() => {
    const g = document.querySelector('#stageSch .sch-loose')!, line = g.querySelector('.sch-loose-line')!, cs = getComputedStyle(line);
    const t = (window as any).app.schematic.model.symbols.find((s: any) => s.id === 'esp').terms.find((x: any) => x.name === 'D2');
    return { d: line.getAttribute('d')!, from: 'M' + t.x + ' ' + t.y + ' ', stroke: cs.stroke, dash: cs.strokeDasharray, ring: !!g.querySelector('circle.sch-loose-end'), sheet: getComputedStyle(document.querySelector('#stageSch')!).backgroundColor };
  });
  expect(look.d.startsWith(look.from)).toBe(true);
  expect(look.dash).not.toBe('none');
  expect(look.ring).toBe(true);
  expect(await contrast(page, look.stroke, look.sheet)).toBeGreaterThanOrEqual(3);
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
  await shot(page, 'schedit-loose-1440');

  // A click selects it; the bar offers what can be done; the scan passes.
  const ring = (await looseEls(page).locator('.sch-loose-end').boundingBox())!;
  await page.mouse.click(ring.x + ring.width / 2, ring.y + ring.height / 2);
  await expect(looseEls(page)).toHaveClass(/\bsel\b/);
  const bar = page.locator('#schEditBar');
  expect(await bar.locator('.sch-act:visible').allTextContents()).toEqual(['Connect', 'Delete wire', 'Cancel']);
  const scan = await new AxeBuilder({ page }).include('#stageSch').include('#schEditBar').analyze();
  expect(scan.violations.map((v) => v.id + ': ' + v.nodes.map((x) => x.target.join(' ')).join(', '))).toEqual([]);
  await pressKey(page, 'Escape');
  await expect(looseEls(page)).not.toHaveClass(/\bsel\b/);
  await expect(bar).toBeHidden();

  // Delete removes it in one undoable step.
  await page.mouse.click(ring.x + ring.width / 2, ring.y + ring.height / 2);
  await pressKey(page, 'Delete');
  expect(await wires(page)).toBe(n - 1);
  await expect(looseEls(page)).toHaveCount(0);
  await page.evaluate(() => (window as unknown as Lab).app.editor.undo());
  await frames(page);
  expect(await wires(page)).toBe(n);
  await expect(looseEls(page)).toHaveCount(1);

  // Keyboard: Tab reaches it, Enter selects it, Connect starts a wire from its pin, and the new wire takes its place.
  await looseEls(page).focus();
  await page.keyboard.press('Enter');
  await expect(looseEls(page)).toHaveClass(/\bsel\b/);
  await page.keyboard.press('c');
  expect(await wiring(page)).toBe(true);
  // A key on the loose wire does not drop the wire in hand.
  await looseEls(page).focus();
  await page.keyboard.press('Enter');
  expect(await wiring(page)).toBe(true);
  await expect(pinHit(page, D2)).toHaveClass(/\bfrom\b/);
  await pressPin(page, LEDA);
  await frames(page);
  expect(await netOf(page, D2)).toBe(await netOf(page, LEDA));
  expect(await wires(page), 'the loose wire was replaced, not added to').toBe(n);
  await expect(looseEls(page)).toHaveCount(0);
  await page.evaluate(() => (window as unknown as Lab).app.editor.undo());
  await frames(page);
  await expect(looseEls(page)).toHaveCount(1);
  expect(await netOf(page, D2)).not.toBe(await netOf(page, LEDA));

  // Delete with focus on it removes it, and focus is not lost to the page.
  await looseEls(page).focus();
  await page.keyboard.press('Delete');
  await frames(page);
  await expect(looseEls(page)).toHaveCount(0);
  expect(await wires(page)).toBe(n - 1);
  expect(await focused(page), 'focus stays on the sheet, on the part the wire hung from').toBe('esp');
  // After Undo the stub is back but is not selected, and a press elsewhere is not followed by focus jumping to it.
  await page.evaluate(() => (window as unknown as Lab).app.editor.undo());
  await frames(page);
  await expect(looseEls(page)).toHaveCount(1);
  await expect(looseEls(page)).not.toHaveClass(/\bsel\b/);
  await looseEls(page).focus();
  await drag(page, 'LED1', 20, 0);
  await frames(page);
  expect(await page.evaluate(() => !!document.activeElement?.closest?.('.sch-loose'))).toBe(false);
  expect(errors).toEqual([]);
});

test('off: a project with a loose wire shows no red stub', async ({ page }) => {
  await open(page, ON);
  await schematic(page);
  await page.evaluate(() => {
    const lab = window as unknown as Lab, proj = lab.app.proj;
    proj.parts = proj.parts.filter((p: any) => p.id !== 'R1');
    lab.app.editor.render();
    lab.app.schematic.invalidate();
    lab.app.schematic.rebuild(false);
  });
  await frames(page);
  await expect(page.locator('#stageSch .sch-sym[data-pid="R1"]')).toHaveCount(0);
  await expect(looseEls(page)).toHaveCount(0);
  await expect(page.locator('#schEditLoose')).toHaveCount(0);
});

// ---- wires follow a part while it is dragged ----
test('on: while a part is dragged its wires go with it, nothing is written until it is let go, and a drag back to the start changes nothing', async ({ page }) => {
  const { errors } = await open(page, ON, { switches: 'schedit=1' });
  await schematic(page);
  const state = () => page.evaluate(() => {
    const lab = window as unknown as Lab, m = lab.app.schematic.model;
    const sym = m.symbols.find((s: any) => s.id === 'R1'), t = sym.terms.find((x: any) => x.name === '1');
    const line = (m.polys as any[]).filter((pl) => pl.net === t.net).flatMap((pl) => pl.pts.map((p: any) => p.x + ',' + p.y));
    return { x: sym.x as number, y: sym.y as number, onPin: line.includes(t.x + ',' + t.y), sameNet: t.net === m.symbols.find((s: any) => s.id === 'esp').terms.find((x: any) => x.name === 'D2').net,
      saved: lab.app.proj.parts.find((p: any) => p.id === 'R1').sch || null, undo: lab.app.editor.undoS.length as number, dim: getComputedStyle(document.querySelector('#stageSch .sch-wire')!).opacity };
  });
  const start = await state();
  expect(start.onPin).toBe(true);
  const c = await centre(page, 'R1'), k = await scale(page);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + 30 * k, c.y + 20 * k, { steps: 4 });
  await page.mouse.move(c.x + 80 * k, c.y + 60 * k, { steps: 4 });
  await frames(page);
  const mid = await state();
  expect([mid.x - start.x, mid.y - start.y], 'the part is drawn under the pointer').toEqual([80, 60]);
  expect(mid.onPin, 'its wire ends on its pin, where the pin is now').toBe(true);
  expect(mid.sameNet).toBe(true);
  expect(mid.dim, 'the wires are not dimmed: they are current').toBe('1');
  expect(mid.saved, 'nothing is written while dragging').toBeNull();
  expect(mid.undo).toBe(start.undo);
  await shot(page, 'schedit-drag-live-1440');
  // A key pressed mid-drag waits: it must not act on the preview (R would otherwise turn and pin the part where it is drawn).
  await page.keyboard.press('r');
  await page.keyboard.press('Delete');
  await frames(page);
  const keyed = await state();
  expect(keyed.saved).toBeNull();
  expect(keyed.undo).toBe(start.undo);
  // Something else redraws the sheet mid-drag: the next frame puts the preview back.
  await page.evaluate(() => { const v = (window as unknown as Lab).app.schematic; v._sig = ''; v.rebuild(false); });
  await page.mouse.move(c.x + 80 * k + 1, c.y + 60 * k);
  await frames(page);
  expect((await state()).x - start.x).toBe(80);
  // Back to where it started and let go: no position, no undo step, the sheet as it was.
  await page.mouse.move(c.x, c.y, { steps: 4 });
  await frames(page);
  await page.mouse.up();
  await frames(page);
  const home = await state();
  expect([home.x, home.y]).toEqual([start.x, start.y]);
  expect(home.saved).toBeNull();
  expect(home.undo).toBe(start.undo);
  expect(await positions(page)).toEqual({});
  // A real move: one undo step, the part exactly once where it was dropped.
  await drag(page, 'R1', 80, 60);
  const done = await state();
  expect([done.x - start.x, done.y - start.y]).toEqual([80, 60]);
  expect(done.onPin).toBe(true);
  expect(done.saved).toMatchObject({ x: start.x + 80, y: start.y + 60 });
  await page.evaluate(() => (window as unknown as Lab).app.editor.undo());
  await frames(page);
  expect(await positions(page)).toEqual({});
  expect(errors).toEqual([]);
});

test('on: the action bar belongs to the schematic and is gone in the breadboard view', async ({ page }) => {
  await open(page, ON, { switches: 'schedit=1' });
  await schematic(page);
  await page.evaluate(() => (window as unknown as Lab).app.schedit.select(['R1'], 'R1'));
  await expect(page.locator('#schEditBar')).toBeVisible();
  await page.evaluate(() => (window as unknown as Lab).app.cmd.view2d());
  await expect(page.locator('#schEditBar')).toBeHidden();
  await page.evaluate(() => (window as unknown as Lab).app.cmd.viewSch());
  await frames(page);
  await page.evaluate(() => (window as unknown as Lab).app.schedit.select(['R1'], 'R1'));
  await expect(page.locator('#schEditBar')).toBeVisible();
});
