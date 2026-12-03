// Glass HUD Phase 3 (?ui=6#quiz): Find the Part on the live 3D board, and Assemble and Solder.
// Static files only. /api and the run socket are mocked.
import fs from 'fs';
import path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

const SHOTS = path.resolve(__dirname, '../../../hud-evidence');
type Q = {
  HudQuiz: { state: () => any; restart: (seed: number) => void; setMode: (m: string) => void; answer: (t: unknown) => void };
  HudAssemble: { state: () => any; sample: () => { ok: boolean; filled: number; total: number }; screenOfPad: (id: string, pad: number) => { x: number; y: number } | null; screenOfItem: (id: string) => { x: number; y: number } | null };
  HudExplorer: { state: () => any; screenOf: (t: unknown) => { x: number; y: number } | null; ringActive: () => boolean; sample: () => { filled: number; total: number } };
  LabStateBridge: { last: (t: string) => any };
  LabDiag: { dump: () => { level: string; msg: string }[] };
  Lab3D: any; app: any;
};
const quiz = (page: Page) => page.evaluate(() => (window as unknown as Q).HudQuiz.state());
const asm = (page: Page) => page.evaluate(() => (window as unknown as Q).HudAssemble.state());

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
async function buildReady(page: Page, o: { keepIntro?: boolean } = {}) {
  await page.locator('#hudQuiz [data-qmode="build"]').click();
  await expect.poll(async () => (await asm(page)).ready, { timeout: 30_000 }).toBe(true);
  await expect.poll(async () => (await asm(page)).stats.frames).toBeGreaterThan(3);
  if (o.keepIntro) return;
  // Most tests start with the kit already in the tray.
  await page.evaluate(() => (window as unknown as Q).HudAssemble.skipIntro());
  await expect.poll(async () => { const s = await asm(page); return s.intro || s.moving > 0; }, { timeout: 15_000 }).toBe(false);
}
async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png') });
}
const errorLog = (page: Page) => page.evaluate(() => (window as unknown as Q).LabDiag.dump().filter((d) => d.level === 'error'));
/** Click the button for a target in the Parts or Pins list: the keyboard and screen-reader route. */
const listButton = (page: Page, t: { kind: string; id: string }) => page.locator(t.kind === 'pin' ? `#hudIndex [data-pin="${t.id}"]` : `#hudIndex [data-comp="${t.id}"]`);
/** Place a part with the kit list and the buttons only, turning it until the rules accept it. */
async function placeWithButtons(page: Page, id: string) {
  await page.locator(`#hudAsmKit [data-item="${id}"]`).focus();
  await page.keyboard.press('Enter');
  expect((await asm(page)).picked).toBe(id);
  for (let i = 0; i < 4; i++) {
    await page.locator('#hudAsmPlace').click();
    if ((await asm(page)).placedIds.includes(id)) return;
    await page.locator('#hudAsmRotate').click();
  }
  throw new Error('could not place ' + id + ': ' + (await asm(page)).message);
}
const at = (page: Page, fn: 'screenOfSlot' | 'screenOfItem', id: string) => page.evaluate(([f, i]) => (window as any).HudAssemble[f](i), [fn, id]) as Promise<{ x: number; y: number }>;
const padAt = (page: Page, id: string, pad: number) => page.evaluate(([i, p]) => (window as any).HudAssemble.screenOfPad(i, p), [id, pad] as [string, number]) as Promise<{ x: number; y: number }>;
const kitIds = (page: Page) => page.evaluate(() => (window as unknown as Q).Lab3D.assembly.items((window as unknown as Q).Lab3D.schema.get('esp32')).map((i: any) => i.id)) as Promise<string[]>;
/** Let the learner's help do every remaining step. */
async function autoAll(page: Page) {
  for (let i = 0; i < 40 && (await asm(page)).step.id; i++) await page.locator('#hudAsmAuto').click();
  expect((await asm(page)).progress.done).toBe(true);
}

test('Find the Part runs on the live 3D board: wrong clicks are explained, right ones score and ring', async ({ page }) => {
  const errors = await install(page);
  await openQuiz(page);
  await findReady(page);
  await expect(page.locator('#hudModes a[aria-current="page"]')).toHaveText('Quiz & Assemble');
  // Nothing on screen names the parts while a round is open.
  await expect(page.locator('.hud-callout').first()).toBeHidden();
  await expect(page.locator('#hudCard')).toBeHidden();
  const s0 = await quiz(page);
  expect(s0).toMatchObject({ mode: 'find', board: 'esp32', round: 0, total: 8, score: 0, streak: 0 });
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

test('Assemble: the finished board is unpacked into a tray on the bench, and parts are placed by keyboard, click, and drag', async ({ page }) => {
  const errors = await install(page);
  await openQuiz(page);
  await buildReady(page, { keepIntro: true });
  const s0 = await asm(page);
  expect(s0.progress).toMatchObject({ placed: 0, parts: 11, soldered: 0, pads: 50 });
  expect(s0.qc).toBe('locked');
  // The unpacking: parts leave the finished board for the tray. The rules already say nothing is placed.
  expect(s0.intro).toBe(true);
  expect(s0.placedIds).toEqual([]);
  await expect(page.locator('#hudAsmStepNo')).toHaveText('Unpacking');
  await shot(page, 'p3-assemble-unpacking-1440x900');
  await expect.poll(async () => (await asm(page)).intro, { timeout: 20_000 }).toBe(false);
  await expect.poll(async () => (await asm(page)).moving).toBe(0);
  const s1 = await asm(page);
  expect(Object.values(s1.where).every((w) => w === 'tray')).toBe(true);
  expect(Object.keys(s1.where)).toHaveLength(11);
  expect(s1.ring).toBe(true);                                 // the next part is ringed in the tray
  expect(s1.step).toMatchObject({ index: 0, total: 11, phase: 'pick', id: 'led-power' });
  await expect(page.locator('#hudAsmStepNo')).toHaveText('Step 1 of 11');
  await expect(page.locator('#hudAsmStep')).toHaveText('Pick the Power LED from the tray.');
  await expect(page.locator('#hudAsmQc')).toBeDisabled();
  const sample = await page.evaluate(() => (window as unknown as Q).HudAssemble.sample());
  expect(sample.filled).toBeGreaterThan(sample.total * 0.2);  // a bench, not a board in a void
  await expect(page.locator('#hudAsmKit [data-item]')).toHaveCount(11);
  await expect(page.locator('#hudAsmKit .is-next')).toHaveAttribute('data-item', 'led-power');
  await expect(page.locator('#hudQuiz')).toContainText('does not run firmware');
  await expect(page.locator('#hudQuiz')).toContainText('come pre-soldered');
  await shot(page, 'p3-assemble-bench-1440x900');

  // Keyboard: pick the LED from the kit list, try it the wrong way round, turn it, place it.
  await page.locator('#hudAsmKit [data-item="led-d2"]').focus();
  await page.keyboard.press('Enter');
  expect(await asm(page)).toMatchObject({ picked: 'led-d2' });
  expect((await asm(page)).where['led-d2']).toBe('hand');
  await expect(page.locator('#hudAsmWhat')).toContainText('blue LED on GPIO2');
  // Picking another part and coming back is not a slip.
  await page.locator('#hudAsmKit [data-item="usb"]').click();
  await page.locator('#hudAsmKit [data-item="led-d2"]').click();
  expect(await asm(page)).toMatchObject({ picked: 'led-d2', placedIds: [] });
  expect((await asm(page)).progress.mistakes).toBe(0);
  expect((await asm(page)).rot).not.toBe(0);
  await page.locator('#hudAsmPlace').click();
  await expect(page.locator('#hudAsmSay')).toContainText('cathode mark');
  expect((await asm(page)).placedIds).toEqual([]);
  while ((await asm(page)).rot !== 0) await page.keyboard.press('r');
  await page.locator('#hudAsmPlace').focus();
  await page.keyboard.press('Enter');
  expect((await asm(page)).placedIds).toEqual(['led-d2']);
  // Place is now disabled, so the keyboard moves on to the joint to solder.
  expect(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.pad)).toBe('led-d2');
  expect((await asm(page)).where['led-d2']).toBe('board');
  await expect(page.locator('#hudAsmKit [data-item="led-d2"]')).toBeDisabled();
  await expect(page.locator('#hudAsmPads button')).toHaveCount(1);
  await expect(page.locator('#hudAsmPads button')).toHaveText('Hold to solder: On-board LED (GPIO2), pad 1 of 2');

  // Pointer: click the part where it lies in the tray, then click a footprint. The wrong one first.
  const usbSlot = await at(page, 'screenOfSlot', 'usb');
  await page.mouse.click(usbSlot.x, usbSlot.y);
  expect(await asm(page)).toMatchObject({ picked: 'usb' });
  while ((await asm(page)).rot !== 0) await page.locator('#hudAsmRotate').click();
  const reg = await at(page, 'screenOfItem', 'regulator');
  await page.mouse.click(reg.x, reg.y);
  await expect(page.locator('#hudAsmSay')).toContainText('That footprint is for the AMS1117');
  expect(await asm(page)).toMatchObject({ picked: 'usb', placedIds: ['led-d2'] });
  const usb = await at(page, 'screenOfItem', 'usb');
  await page.mouse.click(usb.x, usb.y);
  expect((await asm(page)).placedIds.sort()).toEqual(['led-d2', 'usb']);

  // Drag: press on the part in the tray, carry it to its footprint, let go.
  const enSlot = await at(page, 'screenOfSlot', 'en'), en = await at(page, 'screenOfItem', 'en');
  await page.mouse.move(enSlot.x, enSlot.y); await page.mouse.down();
  expect(await asm(page)).toMatchObject({ picked: 'en' });
  expect((await asm(page)).rot % 180).toBe(0);                // the button lies the right way in the tray
  await page.mouse.move(en.x, en.y, { steps: 8 }); await page.mouse.up();
  expect((await asm(page)).placedIds.sort()).toEqual(['en', 'led-d2', 'usb']);

  // A part in hand goes back with a click on the tray, and a click on the mat is not a slip.
  const before = (await asm(page)).progress.mistakes;
  const bootSlot = await at(page, 'screenOfSlot', 'boot');
  await page.mouse.click(bootSlot.x, bootSlot.y);
  expect(await asm(page)).toMatchObject({ picked: 'boot' });
  const far = await page.evaluate(() => (window as any).HudAssemble.screenOf(-60, -16, -30));
  await page.mouse.click(far.x, far.y);
  await expect(page.locator('#hudAsmSay')).toContainText('Click the board to place the part');
  expect(await asm(page)).toMatchObject({ picked: 'boot' });
  await page.mouse.click(bootSlot.x, bootSlot.y);
  await expect(page.locator('#hudAsmSay')).toContainText('Put back in the tray');
  expect((await asm(page)).picked).toBeNull();
  expect((await asm(page)).progress.mistakes).toBe(before);

  // The shield cannot go on before the module.
  await page.locator('#hudAsmKit [data-item="shield"]').click();
  while ((await asm(page)).rot % 180 !== 0) await page.locator('#hudAsmRotate').click();
  await page.locator('#hudAsmPlace').click();
  await expect(page.locator('#hudAsmSay')).toContainText('Place that first');
  await page.keyboard.press('Escape');
  expect((await asm(page)).picked).toBeNull();
  expect((await asm(page)).leds['led-d2'] || 0).toBe(0);      // placed is not powered
  expect((await page.evaluate(() => (window as unknown as Q).LabStateBridge.last('assembly'))).payload).toMatchObject({ board: 'esp32', placed: 3, parts: 11, qc: 'locked' });
  await shot(page, 'p3-assemble-placing-1440x900');
  expect(await errorLog(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('Soldering: a full hold makes a joint with the iron, glow and smoke; a short one does not; a held iron runs along a header', async ({ page }) => {
  const errors = await install(page);
  await openQuiz(page);
  await buildReady(page);
  await placeWithButtons(page, 'regulator');
  // An empty footprint cannot be soldered.
  const empty = await padAt(page, 'usb', 0);
  await page.mouse.move(empty.x, empty.y); await page.mouse.down(); await page.waitForTimeout(150);
  expect((await asm(page)).heating).toBeNull();
  await page.mouse.up();
  await expect(page.locator('#hudAsmSay')).toContainText('Place the Micro-USB first');

  const pad = await padAt(page, 'regulator', 0);
  // Too short: iron, glow and smoke while held, no joint afterwards.
  await page.mouse.move(pad.x, pad.y); await page.mouse.down(); await page.waitForTimeout(350);
  const mid = await asm(page);
  expect(mid.heating).toEqual({ id: 'regulator', pad: 0 });
  expect(mid).toMatchObject({ glow: true, iron: true });
  expect(mid.smoke).toBeGreaterThan(0);
  await shot(page, 'p3-solder-heating-1440x900');
  await page.mouse.up();
  expect(await asm(page)).toMatchObject({ iron: false, heating: null });
  expect((await asm(page)).progress.soldered).toBe(0);
  await expect(page.locator('#hudAsmSay')).toContainText('Lifted too soon');
  // Long enough: the joint is made, and it starts hot.
  await page.mouse.down();
  await expect.poll(async () => (await asm(page)).progress.soldered, { timeout: 10_000 }).toBe(1);
  expect((await asm(page)).heating).toBeNull();
  // The camera does not swing while the button is still down after the joint is made.
  const cam0 = await page.evaluate(() => (window as any).HudAssemble.screenOf(0, 0, 0));
  await page.mouse.move(pad.x + 40, pad.y + 25, { steps: 4 });
  expect(await page.evaluate(() => (window as any).HudAssemble.screenOf(0, 0, 0))).toEqual(cam0);
  await page.mouse.up();
  await expect.poll(async () => (await asm(page)).growing).toBe(0);

  // Keyboard: hold Space on the part's solder button. It always means that part's next joint.
  const btn = page.locator('#hudAsmPads [data-pad="regulator"]');
  await expect(btn).toHaveText('Hold to solder: AMS1117 3.3 V regulator, pad 2 of 2');
  await btn.focus();
  await page.keyboard.down(' '); await page.waitForTimeout(300);
  expect((await asm(page)).heating).toEqual({ id: 'regulator', pad: 1 });
  await page.keyboard.up(' ');
  expect((await asm(page)).progress.soldered).toBe(1);        // released early
  await btn.focus();
  await page.keyboard.down('Enter'); await page.waitForTimeout(1100); await page.keyboard.up('Enter');
  expect((await asm(page)).progress.soldered).toBe(2);
  await expect(page.locator('#hudAsmSay')).toContainText('fully soldered');
  await expect(page.locator('#hudAsmPads')).toBeHidden();
  await expect(page.locator('#hudAsmKit [data-item="regulator"] .hud-kit-state')).toHaveText('Soldered');
  // One part soldered is not a finished board: the test stays locked and no LED is lit.
  expect((await asm(page)).qc).toBe('locked');
  await expect(page.locator('#hudAsmQc')).toBeDisabled();
  expect(Object.values((await asm(page)).leds).every((v) => !v)).toBe(true);

  // A pin header: one joint per pin. Keep the iron down and it moves along the row.
  await placeWithButtons(page, 'header-top');
  await expect(page.locator('#hudAsmPads [data-pad="header-top"]')).toHaveText('Hold to solder: Pin header, top row (15 pins), pin VIN (1 of 15)');
  const pin = await padAt(page, 'header-top', 0);
  await page.mouse.move(pin.x, pin.y); await page.mouse.down();
  await expect.poll(async () => { const h = (await asm(page)).heating; return h && h.id === 'header-top' ? h.pad : -1; }, { timeout: 15_000 }).toBeGreaterThanOrEqual(3);
  // Each joint is drawn at the pad the model soldered, whichever way round the header was held.
  expect(await page.evaluate(() => (window as any).HudAssemble.jointOffsets('header-top'))).toEqual([]);
  await shot(page, 'p3-solder-header-run-1440x900');
  await page.mouse.up();
  const made = (await asm(page)).progress.soldered - 2;
  expect(made).toBeGreaterThanOrEqual(3);
  expect(made).toBeLessThan(15);
  expect((await asm(page)).heating).toBeNull();
  await expect(page.locator('#hudAsmPads [data-pad="header-top"]')).toContainText(`(${made + 1} of 15)`);
  // The same from the keyboard, to the end of the row.
  await page.locator('#hudAsmPads [data-pad="header-top"]').focus();
  await page.keyboard.down('Enter');
  await expect.poll(async () => (await asm(page)).progress.soldered, { timeout: 15_000 }).toBe(17);
  await page.keyboard.up('Enter');
  expect(await page.evaluate(() => (window as any).HudAssemble.jointOffsets('header-top'))).toEqual([]);
  await expect(page.locator('#hudAsmSay')).toContainText('fully soldered');
  expect(errors).toEqual([]);
});

test('the guided build: step card, hint, auto-place, the clock, and challenge mode', async ({ page }) => {
  const errors = await install(page);
  await openQuiz(page);
  await buildReady(page);
  await expect(page.locator('#hudAsmTimer')).toHaveText('0:00');
  expect((await asm(page)).timing).toBe(false);               // the clock waits for the first move
  await page.locator('#hudAsmHint').click();
  await expect(page.locator('#hudAsmSay')).toContainText('ringed in the tray');
  expect((await asm(page)).progress.hints).toBe(1);
  expect((await asm(page)).timing).toBe(true);
  // Auto-place does the whole step and says so.
  await page.locator('#hudAsmAuto').click();
  await expect(page.locator('#hudAsmSay')).toContainText('Power LED was placed and soldered for you');
  let s = await asm(page);
  expect(s.progress).toMatchObject({ placed: 1, soldered: 2, complete: 1, assisted: 1, mistakes: 0 });
  expect(s.step).toMatchObject({ index: 1, phase: 'pick', id: 'led-d2' });
  await expect(page.locator('#hudAsmCount')).toHaveText('1 / 11 parts soldered');
  expect(await page.locator('#hudAsmBar').evaluate((e: HTMLProgressElement) => [e.value, e.max])).toEqual([2, 50]);
  await expect(page.locator('#hudAsmKit [data-item="led-power"]')).toHaveAttribute('data-state', 'soldered');
  await expect.poll(async () => (await asm(page)).where['led-power']).toBe('board');
  // The solder step rings the next pad on the board.
  await placeWithButtons(page, 'led-d2');
  await expect(page.locator('#hudAsmStep')).toHaveText('Solder the On-board LED (GPIO2): 0 of 2 joints made.');
  expect(await asm(page)).toMatchObject({ padRing: true, ring: false });
  await page.locator('#hudAsmHint').click();
  await expect(page.locator('#hudAsmSay')).toContainText('Hold the iron on the lit pad');
  await expect.poll(() => page.locator('#hudAsmTimer').textContent(), { timeout: 5000 }).not.toBe('0:00');

  // Challenge: the board is cleared and the help goes away.
  await page.locator('#hudAsmChallenge').click();
  await expect(page.locator('#hudAsmChallenge')).toHaveAttribute('aria-pressed', 'true');
  s = await asm(page);
  expect(s).toMatchObject({ challenge: true, ring: false, padRing: false, timing: false });
  expect(s.progress).toMatchObject({ placed: 0, soldered: 0, hints: 0, assisted: 0 });
  await expect(page.locator('#hudAsmHint')).toBeDisabled();
  await expect(page.locator('#hudAsmAuto')).toBeDisabled();
  await expect(page.locator('#hudAsmKit .is-next')).toHaveCount(0);
  // Nothing in the panel names the next part either.
  await expect(page.locator('#hudAsmStepNo')).toHaveText('Challenge');
  await expect(page.locator('#hudAsmStep')).not.toContainText('Power LED');
  await expect(page.locator('.hud-asm-what')).toBeHidden();
  await expect(page.locator('#hudAsmTimer')).toHaveText('0:00');
  await expect.poll(async () => (await asm(page)).where['led-power']).toBe('tray');
  await page.locator('#hudAsmChallenge').click();
  expect(await asm(page)).toMatchObject({ challenge: false, ring: true });
  await expect(page.locator('#hudAsmAuto')).toBeEnabled();
  expect(errors).toEqual([]);
});

test('Power On QC unlocks only when every part is placed and soldered, then lights the LEDs', async ({ page }) => {
  const errors = await install(page);
  await openQuiz(page);
  await buildReady(page);
  const ids = await kitIds(page);
  expect(ids).toHaveLength(11);
  // Everything but the last header row.
  for (let i = 0; i < 10; i++) await page.locator('#hudAsmAuto').click();
  let s = await asm(page);
  expect(s.progress).toMatchObject({ placed: 10, complete: 10, soldered: 35 });
  expect(s.step).toMatchObject({ index: 10, id: 'header-bottom' });
  expect(s.qc).toBe('locked');
  await expect(page.locator('#hudAsmQc')).toBeDisabled();
  expect(Object.values(s.leds).every((v) => !v)).toBe(true);  // soldered parts, but no power yet

  await placeWithButtons(page, 'header-bottom');
  expect((await asm(page)).qc).toBe('locked');               // placed but not soldered
  await page.locator('#hudAsmAuto').click();
  s = await asm(page);
  expect(s.progress).toMatchObject({ placed: 11, soldered: 50, done: true });
  expect(s.qc).toBe('ready');
  await expect(page.locator('#hudAsmStep')).toHaveText('Every part is soldered. Run Power On QC.');
  await expect(page.locator('#hudAsmQc')).toBeEnabled();
  await expect(page.locator('#hudAsmAuto')).toBeDisabled();
  expect(Object.values(s.leds).every((v) => !v)).toBe(true);
  await expect.poll(async () => (await asm(page)).moving).toBe(0);
  expect(Object.values((await asm(page)).where).every((w) => w === 'board')).toBe(true);

  await page.locator('#hudAsmQc').click();
  await expect(page.locator('#hudAsmQcText')).toContainText('Every part is on the board (11 of 11)');
  await expect(page.locator('#hudAsmQcText')).toContainText('Every joint is soldered (50 of 50)');
  await expect.poll(async () => (await asm(page)).leds['led-power']).toBe(1);
  expect((await asm(page)).qc).toBe('ready');                 // still testing: not a pass until the sequence ends
  await expect(page.locator('#hudAsmQc')).toBeDisabled();
  await expect.poll(async () => (await asm(page)).qcRunning, { timeout: 8000 }).toBe(false);
  s = await asm(page);
  expect(s.qc).toBe('passed');
  expect(s.timing).toBe(false);                               // the clock stops on a pass
  expect(s.leds).toMatchObject({ 'led-power': 1, 'led-d2': 1 });
  await expect(page.locator('#hudAsmQcText')).toContainText('QC passed');
  await expect(page.locator('#hudAsmQcText')).toContainText('11 steps done for you');   // the summary is honest about the help
  await expect(page.locator('#hudAsmStepNo')).toHaveText('Complete');
  expect((await page.evaluate(() => (window as unknown as Q).LabStateBridge.last('assembly'))).payload).toMatchObject({ placed: 11, soldered: 50, qc: 'passed' });
  expect(s.stats.calls).toBeLessThan(60);
  await shot(page, 'p3-assemble-qc-passed-1440x900');

  await page.locator('#hudAsmReset').click();
  s = await asm(page);
  expect(s.progress).toMatchObject({ placed: 0, soldered: 0 });
  expect(s.placedIds).toEqual([]);
  expect(Object.values(s.leds).every((v) => !v)).toBe(true);
  expect(s.qc).toBe('locked');
  await expect(page.locator('#hudAsmTimer')).toHaveText('0:00');
  expect(errors).toEqual([]);
});

test('with reduced motion there is no unpacking, no travel, no smoke and no growth, and the joint is still made', async ({ page }) => {
  const errors = await install(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openQuiz(page);
  await buildReady(page, { keepIntro: true });
  expect(await asm(page)).toMatchObject({ intro: false, moving: 0 });
  await expect(page.locator('#hudAsmStepNo')).toHaveText('Step 1 of 11');
  await placeWithButtons(page, 'en');
  await page.waitForTimeout(80);
  expect(await asm(page)).toMatchObject({ moving: 0 });       // the part is simply there
  const pad = await padAt(page, 'en', 0);
  await page.mouse.move(pad.x, pad.y); await page.mouse.down(); await page.waitForTimeout(400);
  const mid = await asm(page);
  expect(mid.heating).not.toBeNull();
  expect(mid.glow).toBe(true);                               // the glow is a state, not a motion
  expect(mid.smoke).toBe(0);
  await page.waitForTimeout(700);
  const done = await asm(page);
  expect(done.progress.soldered).toBe(1);
  expect(done.growing).toBe(0);
  await page.mouse.up();
  expect(errors).toEqual([]);
});

test('hygiene: switching exercises and tabs releases the assembly view, and resetting does not grow GPU resources', async ({ page }) => {
  const errors = await install(page);
  await openQuiz(page);
  await buildReady(page);
  expect((await asm(page)).listeners).toBeGreaterThan(5);
  // One warm-up round first: a part's buffers are uploaded the first time it is drawn.
  const round = async () => { for (let i = 0; i < 3; i++) await page.locator('#hudAsmAuto').click(); await page.waitForTimeout(250); await page.locator('#hudAsmReset').click(); };
  await round();
  await page.waitForTimeout(300);
  const base = (await asm(page)).stats;
  for (let i = 0; i < 4; i++) await round();
  await page.waitForTimeout(300);
  const after = (await asm(page)).stats;
  expect({ g: after.geometries, t: after.textures }).toEqual({ g: base.geometries, t: base.textures });

  // Back to Find the Part: the assembly view lets go of everything. Keep hold of its canvas to ask the browser directly.
  await page.evaluate(() => { (window as any).__asmCanvas = document.getElementById('hudAsmCanvas'); });
  await page.locator('#hudQuiz [data-qmode="find"]').click();
  expect(await page.evaluate(() => { const c = (window as any).__asmCanvas as HTMLCanvasElement; return { attached: c.isConnected, lost: c.getContext('webgl2')!.isContextLost() }; })).toEqual({ attached: false, lost: true });
  let s = await asm(page);
  expect(s).toMatchObject({ active: false, ready: false, listeners: 0, pieces: 0, stats: null, progress: null });
  expect(await page.locator('#hudAssemble').evaluate((e) => e.childElementCount)).toBe(0);
  await expect.poll(() => page.evaluate(() => (window as unknown as Q).HudExplorer.state().stats?.running)).toBe(true);

  // In and out several times, then off to another tab mid-hold.
  for (let i = 0; i < 3; i++) { await buildReady(page, { keepIntro: true }); await page.locator('#hudQuiz [data-qmode="find"]').click(); }
  await buildReady(page);
  await placeWithButtons(page, 'en');
  const pad = await padAt(page, 'en', 0);
  await page.mouse.move(pad.x, pad.y); await page.mouse.down(); await page.waitForTimeout(200);
  await page.evaluate(() => { location.hash = '#boards'; });
  await page.mouse.up();
  await expect(page.locator('#hudQuiz')).toBeHidden();
  s = await asm(page);
  expect(s).toMatchObject({ active: false, listeners: 0, pieces: 0, stats: null, heating: null });
  expect((await quiz(page)).active).toBe(false);
  // The explorer is intact afterwards.
  const sample = await page.evaluate(() => (window as unknown as Q).HudExplorer.sample());
  expect(sample.filled).toBeGreaterThan(sample.total * 0.04);
  expect(await errorLog(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('a lost graphics context keeps the build: the bench comes back with the same parts placed', async ({ page }) => {
  const errors = await install(page);
  await openQuiz(page);
  await buildReady(page);
  for (let i = 0; i < 3; i++) await page.locator('#hudAsmAuto').click();
  await placeWithButtons(page, 'en');
  const before = (await asm(page)).progress;
  await page.evaluate(() => {
    const gl = (document.getElementById('hudAsmCanvas') as HTMLCanvasElement).getContext('webgl2')!, ext = gl.getExtension('WEBGL_lose_context')!;
    (window as any).__lose = ext; ext.loseContext();
  });
  await expect(page.locator('#hudAsmSay')).toContainText('Your progress is kept');
  await page.evaluate(() => (window as any).__lose.restoreContext());
  await expect.poll(async () => { const s = await asm(page); return s.ready && s.pieces === 11; }, { timeout: 15_000 }).toBe(true);
  const s = await asm(page);
  expect(s.progress).toMatchObject({ placed: before.placed, soldered: before.soldered });
  expect(s.where.en).toBe('board');
  expect(s.intro).toBe(false);                                // no second unpacking
  expect(s.fallback).toBe('');
  const sample = await page.evaluate(() => (window as unknown as Q).HudAssemble.sample());
  expect(sample.filled).toBeGreaterThan(sample.total * 0.2);
  expect(errors.filter((e) => !/context|CONTEXT_LOST/i.test(e))).toEqual([]);
});

test('without WebGL2 both exercises still work from the lists and buttons', async ({ page }) => {
  const errors = await install(page);
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind: string, ...rest: unknown[]) {
      if (kind === 'webgl2') return null;
      return (real as any).call(this, kind, ...rest);
    } as any;
  });
  await openQuiz(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as Q).HudExplorer.state().fallback)).toBe('webgl2-unavailable');
  await page.evaluate(() => (window as unknown as Q).HudQuiz.restart(7));
  const cur = (await quiz(page)).current.accept[0];
  await listButton(page, cur).click();
  await expect(page.locator('#hudQuizFeedback')).toContainText('Correct, first try. +100.');

  await page.locator('#hudQuiz [data-qmode="build"]').click();
  await expect.poll(async () => (await asm(page)).fallback).toBe('webgl2-unavailable');
  await expect(page.locator('#hudAsmLoading')).toContainText('You can still do the whole exercise');
  await expect(page.locator('#hudAsmStepNo')).toHaveText('Step 1 of 11');
  for (const id of await kitIds(page)) await placeWithButtons(page, id);
  expect((await asm(page)).progress.placed).toBe(11);
  // One joint by holding the keyboard, the rest with the helper.
  const btn = page.locator('#hudAsmPads button').first();
  await btn.focus();
  await page.keyboard.down('Enter'); await page.waitForTimeout(200); await page.keyboard.up('Enter');
  expect((await asm(page)).progress.soldered).toBe(0);        // let go too soon
  await btn.focus();
  await page.keyboard.down('Enter'); await page.waitForTimeout(1200); await page.keyboard.up('Enter');
  expect((await asm(page)).progress.soldered).toBe(1);        // a timer keeps time when there is no 3D frame loop
  await expect.poll(() => page.locator('#hudAsmTimer').textContent()).not.toBe('0:00');
  await autoAll(page);
  await page.locator('#hudAsmQc').click();
  await expect(page.locator('#hudAsmQcText')).toContainText('Every joint is soldered (50 of 50)');
  await expect.poll(async () => (await asm(page)).qc, { timeout: 8000 }).toBe('passed');
  await expect(page.locator('#hudAsmQcText')).toContainText('QC passed');
  await page.locator('#hudQuiz [data-qmode="find"]').click();
  expect((await asm(page)).ticking).toBe(false);
  expect(errors).toEqual([]);
});

test('the Pico has its own kit, and its bench builds to a passing board', async ({ page }) => {
  const errors = await install(page);
  await openQuiz(page);
  await page.evaluate(() => (window as any).HudShell.setBoard('pico'));
  await buildReady(page);
  const s0 = await asm(page);
  expect(s0.board).toBe('pico');
  expect(s0.progress).toMatchObject({ parts: 9, pads: 54 });   // seven parts, and two rows of twenty pins
  await autoAll(page);
  await page.locator('#hudAsmQc').click();
  await expect.poll(async () => (await asm(page)).qc, { timeout: 8000 }).toBe('passed');
  expect((await asm(page)).leds.led).toBe(1);
  expect((await asm(page)).stats.calls).toBeLessThan(60);
  await shot(page, 'p3-assemble-pico-built-1440x900');
  expect(errors).toEqual([]);
});

for (const vp of [{ name: 'desktop', w: 1440, h: 900 }, { name: 'laptop', w: 1280, h: 720 }, { name: 'tablet', w: 1024, h: 768 }]) {
  test(`${vp.name} ${vp.w}x${vp.h}: quiz and assembly panels do not overlap and stay on screen`, async ({ page }) => {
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
    await buildReady(page);
    await placeWithButtons(page, 'usb');
    const build = await measure(['#hudBar', '#hudQuiz', '#hudAsmCanvas']);
    await shot(page, `p3-responsive-${vp.name}-${vp.w}x${vp.h}`);
    expect(build.seen).toEqual(['#hudBar', '#hudQuiz', '#hudAsmCanvas']);
    expect(build.overlaps).toEqual([]); expect(build.off).toEqual([]); expect(build.scrollX).toBe(false);
    // The board and the tray are both in the picture: every tray slot and every footprint projects inside the canvas.
    const outside = await page.evaluate(() => {
      const A = (window as any).HudAssemble, r = document.getElementById('hudAsmCanvas')!.getBoundingClientRect();
      const ids: string[] = (window as any).Lab3D.assembly.items((window as any).Lab3D.schema.get('esp32')).map((i: any) => i.id);
      return ids.flatMap((id) => [['slot', A.screenOfSlot(id)], ['item', A.screenOfItem(id)]].filter(([, p]: any) => p.x < r.left || p.x > r.right || p.y < r.top || p.y > r.bottom).map(([k]) => k + ':' + id));
    });
    expect(outside).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('frame rate and draw calls of the assembly bench, measured with every part placed', async ({ page }, info) => {
  await install(page);
  await openQuiz(page);
  await buildReady(page);
  await autoAll(page);
  await expect.poll(async () => (await asm(page)).moving).toBe(0);
  const a = (await asm(page)).stats, t0 = Date.now();
  await page.waitForTimeout(3000);
  const b = (await asm(page)).stats;
  const fps = (b.frames - a.frames) / ((Date.now() - t0) / 1000);
  const report = { view: 'assembly bench, ESP32 fully built', renderer: 'software GL (headless)', fps: Math.round(fps * 10) / 10, frameMs: Math.round(b.ms * 10) / 10, drawCalls: b.calls, triangles: b.triangles };
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.writeFileSync(path.join(SHOTS, 'performance-assembly.json'), JSON.stringify(report, null, 2));
  await info.attach('performance', { body: JSON.stringify(report), contentType: 'application/json' });
  console.log('HUD assembly performance: ' + JSON.stringify(report));
  expect(fps).toBeGreaterThan(process.env.CI ? 5 : 15);
  expect(b.calls).toBeLessThan(60);
});

for (const mode of ['find', 'build']) {
  for (const theme of ['dark', 'light']) {
    test(`axe: no critical or serious violations in the quiz, ${mode}, ${theme}`, async ({ page }) => {
      await install(page);
      await page.addInitScript((t) => { try { localStorage.setItem('esp32lab.theme', t); } catch (e) { /* private mode */ } }, theme);
      await openQuiz(page);
      if (mode === 'find') { await findReady(page); await page.locator('#hudQuizHintBtn').click(); await page.evaluate(() => (window as unknown as Q).HudQuiz.answer({ kind: 'component', id: 'usb' })); }
      else { await buildReady(page); await page.locator('#hudAsmAuto').click(); await placeWithButtons(page, 'regulator'); await page.locator('#hudAsmKit [data-item="usb"]').click(); }
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
      const results = await new AxeBuilder({ page }).analyze();
      const bad = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
        .map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 4).map((n) => n.target.join(' ')) }));
      expect(bad).toEqual([]);
    });
  }
}
