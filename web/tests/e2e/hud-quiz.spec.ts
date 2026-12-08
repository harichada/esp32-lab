// Glass HUD Phase 3 (?ui=6#quiz): Find the Part on the live 3D board.
// Static files only. /api and the run socket are mocked.
import fs from 'fs';
import path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

const SHOTS = path.resolve(__dirname, '../../../hud-evidence');
type Q = {
  HudQuiz: { state: () => any; restart: (seed: number) => void; answer: (t: unknown) => void };
  HudExplorer: { state: () => any; screenOf: (t: unknown) => { x: number; y: number } | null; ringActive: () => boolean; sample: () => { filled: number; total: number } };
  LabStateBridge: { last: (t: string) => any };
  LabDiag: { dump: () => { level: string; msg: string }[] };
  Lab3D: any; app: any;
};
const quiz = (page: Page) => page.evaluate(() => (window as unknown as Q).HudQuiz.state());

async function install(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push('pageerror: ' + String(err)));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push('console: ' + msg.text()); });
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    if (host === '127.0.0.1' || host === 'localhost') return route.fallback();
    return route.abort();
  });
  await page.route('**/auth/session', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ signed_in: false, providers: { google: true, github: true }, csrf: '', display_name: '' }),
  }));
  await page.route('**/api/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  await page.routeWebSocket(/\/api\//, (ws) => { ws.onMessage(() => {}); });
  return errors;
}
async function openQuiz(page: Page, size = { width: 1440, height: 900 }) {
  await page.setViewportSize(size);
  await page.goto('/?ui=6&resume=0#quiz');
  await expect.poll(() => page.evaluate(() => !!(window as unknown as Q).app?.cmd && !!(window as unknown as Q).HudQuiz?.state().active)).toBe(true);
  await expect(page.locator('#hudQuiz')).toBeVisible();
}
async function findReady(page: Page, seed = 7) {
  await expect.poll(() => page.evaluate(() => (window as unknown as Q).HudExplorer.state().ready), { timeout: 30_000 }).toBe(true);
  await page.evaluate((s) => (window as unknown as Q).HudQuiz.restart(s), seed);
}
async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png') });
}
const errorLog = (page: Page) => page.evaluate(() => (window as unknown as Q).LabDiag.dump().filter((d) => d.level === 'error'));
/** Click the button for a target in the Parts or Pins list: the keyboard and screen-reader route. */
const listButton = (page: Page, t: { kind: string; id: string }) => page.locator(t.kind === 'pin' ? `#hudIndex [data-pin="${t.id}"]` : `#hudIndex [data-comp="${t.id}"]`);
/** Place a part with the kit list and the buttons only, turning it until the rules accept it. */
test('Find the Part runs on the live 3D board: wrong clicks are explained, right ones score and ring', async ({ page }) => {
  const errors = await install(page);
  await openQuiz(page);
  await findReady(page);
  await expect(page.locator('#hudModes a[aria-current="page"]')).toHaveText('Quiz');
  // Nothing on screen names the parts while a round is open.
  await expect(page.locator('.hud-callout').first()).toBeHidden();
  await expect(page.locator('#hudCard')).toBeHidden();
  const s0 = await quiz(page);
  expect(s0).toMatchObject({ board: 'esp32', round: 0, total: 8, score: 0, streak: 0 });
  await expect(page.locator('#hudQuizPrompt')).toHaveText(s0.current.prompt);
  await expect(page.locator('#hudQuizRound')).toHaveText('Round 1 of 8');

  // A wrong part, clicked in 3D: the feedback says what that part really is, from the board's own data.
  const right = s0.current.accept[0];
  // A part that nothing sits on top of, so the click cannot land on a neighbour.
  const wrongId = right.id === 'usb' ? 'regulator' : 'usb';
  const wrongTitle = await page.evaluate((id) => (window as unknown as Q).Lab3D.schema.get('esp32').components.find((c: any) => c.id === id).callout.title, wrongId);
  await page.locator('[data-view="top"]').click();
  await page.waitForTimeout(900);
  const w = (await page.evaluate((id) => (window as unknown as Q).HudExplorer.screenOf({ kind: 'component', id }), wrongId))!;
  await page.mouse.click(w.x, w.y + 12);
  await expect(page.locator('#hudQuizFeedback')).toContainText('Not that one. That is the ' + wrongTitle);
  await expect(page.locator('#hudQuizFeedback')).toHaveAttribute('data-state', 'wrong');
  expect(await quiz(page)).toMatchObject({ wrong: 1, streak: 0, answered: false, score: 0 });
  await expect(page.locator('#hudCard')).toBeHidden();         // the info card stays shut during a round

  // The right answer after one slip: 40 points, no streak.
  await listButton(page, right).click();
  await expect(page.locator('#hudQuizFeedback')).toHaveAttribute('data-state', 'right');
  await expect(page.locator('#hudQuizFeedback')).toContainText('Correct. +40.');
  expect(await quiz(page)).toMatchObject({ score: 40, streak: 0, answered: true });
  await expect(page.locator('#hudQuizNext')).toBeFocused();
  await page.keyboard.press('Enter');

  // Round 2, first try, clicked in 3D: +100, streak 1, an emerald ring, and the camera moves in.
  const s1 = await quiz(page);
  expect(s1.round).toBe(1);
  const t = s1.current.accept[0];
  await page.locator('[data-view="top"]').click();
  await page.waitForTimeout(900);
  const at = (await page.evaluate((x) => (window as unknown as Q).HudExplorer.screenOf(x), t))!;
  await page.mouse.click(at.x, at.y + (t.kind === 'component' ? 12 : 0));
  await expect(page.locator('#hudQuizFeedback')).toContainText('Correct, first try. +100.');
  expect(await quiz(page)).toMatchObject({ score: 140, streak: 1, answered: true });
  expect(await page.evaluate(() => (window as unknown as Q).HudExplorer.ringActive())).toBe(true);
  expect((await page.evaluate(() => (window as unknown as Q).HudExplorer.state())).selected).toEqual(t);
  expect((await page.evaluate(() => (window as unknown as Q).LabStateBridge.last('quiz'))).payload).toMatchObject({ board: 'esp32', round: 2, total: 8, score: 140, streak: 1, done: false });
  await shot(page, 'p3-find-correct-1440x900');
  expect(await errorLog(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('hints give more each time, Show me gives no points, and the whole game can be played from the lists', async ({ page }) => {
  const errors = await install(page);
  await openQuiz(page);
  await findReady(page, 11);
  // Three hints, each longer; the third marks the answer on the board.
  for (let i = 1; i <= 3; i++) {
    await page.locator('#hudQuizHintBtn').click();
    expect((await quiz(page)).hints).toBe(i);
  }
  const hintText = await page.locator('#hudQuizHint').innerText();
  expect(hintText.split('. ').length).toBeGreaterThanOrEqual(3);
  await expect(page.locator('#hudQuizHintBtn')).toBeDisabled();
  const cur = (await quiz(page)).current.accept[0];
  expect((await page.evaluate(() => (window as unknown as Q).HudExplorer.state())).selected).toEqual(cur);
  await listButton(page, cur).click();
  expect((await quiz(page)).score).toBe(15);                 // right, but with three hints
  await page.locator('#hudQuizNext').click();

  await page.locator('#hudQuizSkip').click();
  await expect(page.locator('#hudQuizFeedback')).toHaveAttribute('data-state', 'shown');
  await expect(page.locator('#hudQuizFeedback')).toContainText('No points for this one.');
  expect((await quiz(page)).score).toBe(15);
  await page.locator('#hudQuizNext').click();

  // The remaining rounds, answered only with the keyboard on the Parts and Pins lists.
  for (let guard = 0; guard < 10; guard++) {
    const s = await quiz(page);
    if (s.done) break;
    const b = listButton(page, s.current.accept[0]);
    await b.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#hudQuizNext')).toBeFocused();
    await page.keyboard.press('Enter');
  }
  const end = await quiz(page);
  expect(end.done).toBe(true);
  expect(end.score).toBe(15 + 6 * 100);
  expect(end.best).toBe(6);
  await expect(page.locator('#hudQuizRound')).toHaveText('Finished');
  await expect(page.locator('#hudQuizPrompt')).toContainText('You scored 615 of 800');
  expect((await page.evaluate(() => (window as unknown as Q).LabStateBridge.last('quiz'))).payload.done).toBe(true);
  await page.locator('#hudQuizRestart').click();
  expect(await quiz(page)).toMatchObject({ round: 0, score: 0, done: false });
  expect(errors).toEqual([]);
});

test('the Pico has its own rounds, and leaving the quiz gives the explorer back', async ({ page }) => {
  const errors = await install(page);
  await openQuiz(page);
  await findReady(page);
  await page.locator('#hudBoard').selectOption('pico');
  await expect.poll(async () => (await quiz(page)).board).toBe('pico');
  await expect.poll(() => page.evaluate(() => (window as unknown as Q).HudExplorer.state().board)).toBe('pico');
  const s = await quiz(page);
  const ok = await page.evaluate((r) => { const b = (window as unknown as Q).Lab3D.schema.get('pico'); return r.accept.every((t: any) => t.kind === 'pin' ? b.pins.some((p: any) => p.name === t.id) : b.components.some((c: any) => c.id === t.id)); }, s.current);
  expect(ok).toBe(true);
  // Leave for the Boards tab: clicking a part opens its card again and its badge is back.
  await page.locator('#hudModes a', { hasText: 'Boards' }).click();
  await expect(page.locator('#hudQuiz')).toBeHidden();
  expect((await quiz(page)).active).toBe(false);
  await expect(page.locator('.hud-callout').first()).toBeVisible();
  await page.locator('.hud-callout', { hasText: 'RP2040' }).click();
  await expect(page.locator('#hudCardTitle')).toHaveText('RP2040 microcontroller');
  expect(errors).toEqual([]);
});

for (const vp of [{ name: 'desktop', w: 1440, h: 900 }, { name: 'laptop', w: 1280, h: 720 }, { name: 'tablet', w: 1024, h: 768 }]) {
  test(`${vp.name} ${vp.w}x${vp.h}: the quiz panel does not overlap anything and stay on screen`, async ({ page }) => {
    const errors = await install(page);
    await openQuiz(page, { width: vp.w, height: vp.h });
    await findReady(page);
    const measure = (sels: string[]) => page.evaluate((list) => {
      const vis = (el: Element | null) => { if (!el) return false; const s = getComputedStyle(el), r = el.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
      const boxes = list.map((sel) => { const el = document.querySelector(sel); if (!vis(el)) return null; const r = el!.getBoundingClientRect(); return { id: sel, l: r.left, t: r.top, r: r.right, b: r.bottom }; }).filter(Boolean) as any[];
      const hit = (a: any, b: any) => a.l < b.r - 1 && a.r > b.l + 1 && a.t < b.b - 1 && a.b > b.t + 1;
      const overlaps: string[] = [];
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (hit(boxes[i], boxes[j])) overlaps.push(boxes[i].id + ' x ' + boxes[j].id);
      return { seen: boxes.map((b) => b.id), overlaps, off: boxes.filter((b) => b.l < -1 || b.r > innerWidth + 1 || b.b > innerHeight + 1).map((b) => b.id), scrollX: document.documentElement.scrollWidth > innerWidth + 1 };
    }, sels);
    const find = await measure(['#hudBar', '#hudIndex', '#hudQuiz', '.hud-views']);
    expect(find.seen).toEqual(['#hudBar', '#hudIndex', '#hudQuiz', '.hud-views']);
    expect(find.overlaps).toEqual([]); expect(find.off).toEqual([]); expect(find.scrollX).toBe(false);
    await shot(page, `p3-responsive-${vp.name}-${vp.w}x${vp.h}`);
    expect(errors).toEqual([]);
  });
}

for (const mode of ['find']) {
  for (const theme of ['dark', 'light']) {
    test(`axe: no critical or serious violations in the quiz, ${mode}, ${theme}`, async ({ page }) => {
      await install(page);
      await page.addInitScript((t) => { try { localStorage.setItem('esp32lab.theme', t); } catch (e) { /* private mode */ } }, theme);
      await openQuiz(page);
      await findReady(page); await page.locator('#hudQuizHintBtn').click(); await page.evaluate(() => (window as unknown as Q).HudQuiz.answer({ kind: 'component', id: 'usb' }));
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
      const results = await new AxeBuilder({ page }).analyze();
      const bad = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
        .map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 4).map((n) => n.target.join(' ')) }));
      expect(bad).toEqual([]);
    });
  }
}

test('the quiz has one exercise: no Assemble control, and it still works from the lists without WebGL2', async ({ page }) => {
  const errors = await install(page);
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind: string, ...rest: unknown[]) {
      if (kind === 'webgl2') return null;
      return (real as any).call(this, kind, ...rest);
    } as any;
  });
  await openQuiz(page);
  await expect(page.locator('#hudQuizTitle')).toHaveText('Quiz: find the part');
  await expect(page.locator('#hudQuiz [data-qmode], #hudAssemble, #hudBuild')).toHaveCount(0);
  await expect(page.locator('#hudQuiz')).not.toContainText('Assemble');
  expect(await page.evaluate(() => 'HudAssemble' in window)).toBe(false);
  await expect.poll(() => page.evaluate(() => (window as unknown as Q).HudExplorer.state().fallback)).toBe('webgl2-unavailable');
  await page.evaluate(() => (window as unknown as Q).HudQuiz.restart(7));
  const cur = (await quiz(page)).current.accept[0];
  await listButton(page, cur).click();
  await expect(page.locator('#hudQuizFeedback')).toContainText('Correct, first try. +100.');
  expect(errors).toEqual([]);
});
