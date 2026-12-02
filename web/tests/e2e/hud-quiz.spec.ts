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
async function buildReady(page: Page) {
  await page.locator('#hudQuiz [data-qmode="build"]').click();
  await expect.poll(async () => (await asm(page)).ready, { timeout: 30_000 }).toBe(true);
  await expect.poll(async () => (await asm(page)).stats.frames).toBeGreaterThan(3);
}
async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png') });
}
const errorLog = (page: Page) => page.evaluate(() => (window as unknown as Q).LabDiag.dump().filter((d) => d.level === 'error'));
/** Click the button for a target in the Parts or Pins list: the keyboard and screen-reader route. */
const listButton = (page: Page, t: { kind: string; id: string }) => page.locator(t.kind === 'pin' ? `#hudIndex [data-pin="${t.id}"]` : `#hudIndex [data-comp="${t.id}"]`);
/** Place the part in hand with the buttons only, turning it until the rules accept it. */
async function placeWithButtons(page: Page, id: string) {
  await page.locator(`#hudTray [data-item="${id}"]`).focus();
  await page.keyboard.press('Enter');
  expect((await asm(page)).picked).toBe(id);
  for (let i = 0; i < 4; i++) {
    await page.locator('#hudAsmPlace').click();
    if ((await asm(page)).visible.includes(id)) return;
    await page.locator('#hudAsmRotate').click();
  }
  throw new Error('could not place ' + id + ': ' + (await asm(page)).message);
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

test('Assemble: a bare board, a tray with rendered thumbnails, and placement by keyboard, click, and drag', async ({ page }) => {
  const errors = await install(page);
  await openQuiz(page);
  await buildReady(page);
  const s0 = await asm(page);
  expect(s0.progress).toMatchObject({ placed: 0, parts: 14, soldered: 0, pads: 34 });
  expect(s0.visible).toEqual([]);                             // nothing is on the board
  expect(s0.qc).toBe('locked');
  await expect(page.locator('#hudAsmQc')).toBeDisabled();
  const sample = await page.evaluate(() => (window as unknown as Q).HudAssemble.sample());
  expect(sample.filled).toBeGreaterThan(sample.total * 0.04);
  await expect(page.locator('#hudTray [data-item]')).toHaveCount(14);
  expect(await page.locator('#hudTray .hud-tray-thumb img').count()).toBe(14);
  expect(await page.locator('#hudTray .hud-tray-thumb img').first().evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(96);
  // Every picture actually shows its part: none is an empty frame.
  const blank = await page.locator('#hudTray [data-item]').evaluateAll(async (els) => {
    const out: string[] = [];
    for (const el of els) {
      const img = el.querySelector('img') as HTMLImageElement;
      await img.decode();
      const c = document.createElement('canvas'); c.width = c.height = 96;
      const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, 96, 96).data;
      let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 8) n++;
      if (n < 96 * 96 * 0.03) out.push((el as HTMLElement).dataset.item + ':' + n);
    }
    return out;
  });
  expect(blank).toEqual([]);
  await expect(page.locator('#hudQuiz')).toContainText('it does not run firmware');
  await shot(page, 'p3-assemble-bare-1440x900');

  // Keyboard: pick the LED, try it the wrong way round, turn it, place it.
  await page.locator('#hudTray [data-item="led-d2"]').focus();
  await page.keyboard.press('Enter');
  expect(await asm(page)).toMatchObject({ picked: 'led-d2' });
  // Picking with the mouse is not a drop: no slip is counted and the part stays in hand.
  await page.locator('#hudTray [data-item="usb"]').click();
  await page.locator('#hudTray [data-item="led-d2"]').click();
  expect(await asm(page)).toMatchObject({ picked: 'led-d2', visible: [] });
  expect((await asm(page)).progress.mistakes).toBe(0);
  const rot0 = (await asm(page)).rot;
  expect(rot0).not.toBe(0);
  await page.locator('#hudAsmPlace').click();
  await expect(page.locator('#hudAsmSay')).toContainText('cathode mark');
  expect((await asm(page)).visible).toEqual([]);
  while ((await asm(page)).rot !== 0) await page.keyboard.press('r');
  await page.locator('#hudAsmPlace').click();
  expect((await asm(page)).visible).toEqual(['led-d2']);
  await expect(page.locator('#hudTray [data-item="led-d2"]')).toBeDisabled();
  await expect(page.locator('#hudAsmPads button')).toHaveCount(2);

  // Drag from the tray: onto the wrong footprint first, then onto its own.
  const usbBtn = (await page.locator('#hudTray [data-item="usb"]').boundingBox())!;
  await page.locator('#hudTray [data-item="usb"]').click();
  while ((await asm(page)).rot !== 0) await page.locator('#hudAsmRotate').click();
  const reg = (await page.evaluate(() => (window as unknown as Q).HudAssemble.screenOfItem('regulator')))!;
  await page.mouse.move(usbBtn.x + 20, usbBtn.y + 20); await page.mouse.down(); await page.mouse.move(reg.x, reg.y, { steps: 6 }); await page.mouse.up();
  await expect(page.locator('#hudAsmSay')).toContainText('That footprint is for the AMS1117');
  expect((await asm(page)).visible).toEqual(['led-d2']);
  const usb = (await page.evaluate(() => (window as unknown as Q).HudAssemble.screenOfItem('usb')))!;
  await page.mouse.move(usbBtn.x + 20, usbBtn.y + 20); await page.mouse.down(); await page.mouse.move(usb.x, usb.y, { steps: 6 }); await page.mouse.up();
  expect((await asm(page)).visible.sort()).toEqual(['led-d2', 'usb']);

  // Click-to-place: pick, then click the footprint in the 3D view.
  await page.locator('#hudTray [data-item="en"]').click();
  while ((await asm(page)).rot % 180 !== 0) await page.locator('#hudAsmRotate').click();
  const en = (await page.evaluate(() => (window as unknown as Q).HudAssemble.screenOfItem('en')))!;
  await page.mouse.click(en.x, en.y);
  expect((await asm(page)).visible.sort()).toEqual(['en', 'led-d2', 'usb']);
  // The shield cannot go on before the module.
  await page.locator('#hudTray [data-item="shield"]').click();
  while ((await asm(page)).rot % 180 !== 0) await page.locator('#hudAsmRotate').click();
  await page.locator('#hudAsmPlace').click();
  await expect(page.locator('#hudAsmSay')).toContainText('Place that first');
  await page.keyboard.press('Escape');
  expect((await asm(page)).picked).toBeNull();
  expect((await asm(page)).leds['led-d2'] || 0).toBe(0);      // placed is not powered
  expect((await page.evaluate(() => (window as unknown as Q).LabStateBridge.last('assembly'))).payload).toMatchObject({ board: 'esp32', placed: 3, parts: 14, qc: 'locked' });
  await shot(page, 'p3-assemble-placing-1440x900');
  expect(await errorLog(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('Soldering: a full hold makes a joint with glow and smoke, a short one does not, and the keyboard works too', async ({ page }) => {
  const errors = await install(page);
  await openQuiz(page);
  await buildReady(page);
  await placeWithButtons(page, 'regulator');
  // An empty footprint cannot be soldered.
  const empty = (await page.evaluate(() => (window as unknown as Q).HudAssemble.screenOfPad('usb', 0)))!;
  await page.mouse.move(empty.x, empty.y); await page.mouse.down(); await page.waitForTimeout(150);
  expect((await asm(page)).heating).toBeNull();
  await page.mouse.up();
  await expect(page.locator('#hudAsmSay')).toContainText('Place the Micro-USB first');

  const pad = (await page.evaluate(() => (window as unknown as Q).HudAssemble.screenOfPad('regulator', 0)))!;
  // Too short: glow and smoke while held, no joint afterwards.
  await page.mouse.move(pad.x, pad.y); await page.mouse.down(); await page.waitForTimeout(350);
  const mid = await asm(page);
  expect(mid.heating).toEqual({ id: 'regulator', pad: 0 });
  expect(mid.glow).toBe(true);
  expect(mid.smoke).toBeGreaterThan(0);
  await shot(page, 'p3-solder-heating-1440x900');
  await page.mouse.up();
  expect((await asm(page)).progress.soldered).toBe(0);
  await expect(page.locator('#hudAsmSay')).toContainText('Lifted too soon');
  // Long enough: the joint is made.
  await page.mouse.down(); await page.waitForTimeout(1100);
  expect((await asm(page)).progress.soldered).toBe(1);
  expect((await asm(page)).heating).toBeNull();
  await page.mouse.up();
  await expect(page.locator('#hudAsmPads [data-pad="regulator:0"]')).toBeDisabled();
  await expect(page.locator('#hudAsmPads [data-pad="regulator:0"]')).toHaveAttribute('aria-label', /^Soldered:/);

  // Keyboard: hold Space on the pad's button.
  const btn = page.locator('#hudAsmPads [data-pad="regulator:1"]');
  await expect(btn).toHaveAttribute('aria-label', /^Hold to solder: AMS1117/);
  await btn.focus();
  await page.keyboard.down(' '); await page.waitForTimeout(300);
  expect((await asm(page)).heating).toEqual({ id: 'regulator', pad: 1 });
  await page.keyboard.up(' ');
  expect((await asm(page)).progress.soldered).toBe(1);        // released early
  await btn.focus();
  await page.keyboard.down('Enter'); await page.waitForTimeout(1100); await page.keyboard.up('Enter');
  expect((await asm(page)).progress.soldered).toBe(2);
  await expect(page.locator('#hudAsmSay')).toContainText('fully soldered');
  // One part soldered is not a finished board: the test stays locked and no LED is lit.
  expect((await asm(page)).qc).toBe('locked');
  await expect(page.locator('#hudAsmQc')).toBeDisabled();
  expect(Object.values((await asm(page)).leds).every((v) => !v)).toBe(true);
  await shot(page, 'p3-solder-joint-1440x900');
  expect(errors).toEqual([]);
});

test('Power On QC unlocks only when every part is placed and soldered, then lights the LEDs', async ({ page }) => {
  const errors = await install(page);
  await openQuiz(page);
  await buildReady(page);
  const ids: string[] = await page.evaluate(() => (window as unknown as Q).Lab3D.assembly.items((window as unknown as Q).Lab3D.schema.get('esp32')).map((i: any) => i.id));
  for (const id of ids.filter((i) => i !== 'header-bottom')) await placeWithButtons(page, id);
  await page.locator('#hudAsmRest').click();
  let s = await asm(page);
  expect(s.progress.placed).toBe(13);
  expect(s.progress.soldered).toBe(s.progress.pads - 4);      // everything placed is soldered; one header row is still in the tray
  expect(s.qc).toBe('locked');
  await expect(page.locator('#hudAsmQc')).toBeDisabled();
  expect(Object.values(s.leds).every((v) => !v)).toBe(true);  // soldered parts, but no power yet

  await placeWithButtons(page, 'header-bottom');
  expect((await asm(page)).qc).toBe('locked');               // placed but not soldered
  await page.locator('#hudAsmRest').click();
  s = await asm(page);
  expect(s.progress).toMatchObject({ placed: 14, soldered: 34, done: true });
  expect(s.qc).toBe('ready');
  await expect(page.locator('#hudAsmQc')).toBeEnabled();
  expect(Object.values(s.leds).every((v) => !v)).toBe(true);

  await page.locator('#hudAsmQc').click();
  await expect(page.locator('#hudAsmQcText')).toContainText('Every part is on the board (14 of 14)');
  await expect(page.locator('#hudAsmQcText')).toContainText('Every joint is soldered (34 of 34)');
  await expect.poll(async () => (await asm(page)).leds['led-power']).toBe(1);
  expect((await asm(page)).qc).toBe('ready');                 // still testing: not a pass until the sequence ends
  await expect(page.locator('#hudAsmQc')).toBeDisabled();
  await expect.poll(async () => (await asm(page)).qcRunning, { timeout: 8000 }).toBe(false);
  s = await asm(page);
  expect(s.qc).toBe('passed');
  expect(s.leds).toMatchObject({ 'led-power': 1, 'led-d2': 1 });
  await expect(page.locator('#hudAsmQcText')).toContainText('QC passed');
  expect((await page.evaluate(() => (window as unknown as Q).LabStateBridge.last('assembly'))).payload).toMatchObject({ placed: 14, soldered: 34, qc: 'passed' });
  expect(s.stats.calls).toBeLessThan(60);
  await shot(page, 'p3-assemble-qc-passed-1440x900');

  await page.locator('#hudAsmReset').click();
  s = await asm(page);
  expect(s.progress).toMatchObject({ placed: 0, soldered: 0 });
  expect(s.visible).toEqual([]);
  expect(Object.values(s.leds).every((v) => !v)).toBe(true);
  expect(s.qc).toBe('locked');
  expect(errors).toEqual([]);
});

test('with reduced motion there is no smoke and no growth animation, and the joint is still made', async ({ page }) => {
  const errors = await install(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openQuiz(page);
  await buildReady(page);
  await placeWithButtons(page, 'en');
  const pad = (await page.evaluate(() => (window as unknown as Q).HudAssemble.screenOfPad('en', 0)))!;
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
  await placeWithButtons(page, 'boot');
  await page.locator('#hudAsmRest').click();
  await page.locator('#hudAsmReset').click();
  await page.waitForTimeout(300);
  const base = (await asm(page)).stats;
  for (let i = 0; i < 4; i++) {
    await placeWithButtons(page, 'boot');
    await page.locator('#hudAsmRest').click();
    await page.locator('#hudAsmReset').click();
  }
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
  for (let i = 0; i < 3; i++) { await buildReady(page); await page.locator('#hudQuiz [data-qmode="find"]').click(); }
  await buildReady(page);
  await placeWithButtons(page, 'en');
  const pad = (await page.evaluate(() => (window as unknown as Q).HudAssemble.screenOfPad('en', 0)))!;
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
  const ids: string[] = await page.evaluate(() => (window as unknown as Q).Lab3D.assembly.items((window as unknown as Q).Lab3D.schema.get('esp32')).map((i: any) => i.id));
  for (const id of ids) {
    await page.locator(`#hudTray [data-item="${id}"]`).focus();
    await page.keyboard.press('Enter');
    for (let i = 0; i < 4 && (await asm(page)).picked === id; i++) { await page.locator('#hudAsmPlace').click(); if ((await asm(page)).picked === id) await page.locator('#hudAsmRotate').click(); }
  }
  expect((await asm(page)).progress.placed).toBe(14);
  // One joint by holding the keyboard, the rest with the helper.
  const btn = page.locator('#hudAsmPads button:not([disabled])').first();
  await btn.focus();
  await page.keyboard.down('Enter'); await page.waitForTimeout(200); await page.keyboard.up('Enter');
  expect((await asm(page)).progress.soldered).toBe(0);        // let go too soon
  await btn.focus();
  await page.keyboard.down('Enter'); await page.waitForTimeout(1200); await page.keyboard.up('Enter');
  expect((await asm(page)).progress.soldered).toBe(1);        // a timer keeps time when there is no 3D frame loop
  await page.locator('#hudAsmRest').click();
  expect((await asm(page)).progress.done).toBe(true);
  await page.locator('#hudAsmQc').click();
  await expect(page.locator('#hudAsmQcText')).toContainText('Every joint is soldered (34 of 34)');
  await expect.poll(async () => (await asm(page)).qc, { timeout: 8000 }).toBe('passed');
  await expect(page.locator('#hudAsmQcText')).toContainText('QC passed');
  await page.locator('#hudQuiz [data-qmode="find"]').click();
  expect((await asm(page)).ticking).toBe(false);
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
    const build = await measure(['#hudBar', '#hudQuiz', '#hudTray']);
    await shot(page, `p3-responsive-${vp.name}-${vp.w}x${vp.h}`);
    expect(build.seen).toEqual(['#hudBar', '#hudQuiz', '#hudTray']);
    expect(build.overlaps).toEqual([]); expect(build.off).toEqual([]); expect(build.scrollX).toBe(false);
    expect(errors).toEqual([]);
  });
}

test('frame rate and draw calls of the assembly view, measured with every part placed', async ({ page }, info) => {
  await install(page);
  await openQuiz(page);
  await buildReady(page);
  const ids: string[] = await page.evaluate(() => (window as unknown as Q).Lab3D.assembly.items((window as unknown as Q).Lab3D.schema.get('esp32')).map((i: any) => i.id));
  for (const id of ids) await placeWithButtons(page, id);
  await page.locator('#hudAsmRest').click();
  const a = (await asm(page)).stats, t0 = Date.now();
  await page.waitForTimeout(3000);
  const b = (await asm(page)).stats;
  const fps = (b.frames - a.frames) / ((Date.now() - t0) / 1000);
  const report = { view: 'assembly, ESP32 fully built', renderer: 'software GL (headless)', fps: Math.round(fps * 10) / 10, frameMs: Math.round(b.ms * 10) / 10, drawCalls: b.calls, triangles: b.triangles };
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.writeFileSync(path.join(SHOTS, 'performance-assembly.json'), JSON.stringify(report, null, 2));
  await info.attach('performance', { body: JSON.stringify(report), contentType: 'application/json' });
  console.log('HUD assembly performance: ' + JSON.stringify(report));
  expect(fps).toBeGreaterThan(process.env.CI ? 5 : 20);
  expect(b.calls).toBeLessThan(60);
});

for (const mode of ['find', 'build']) {
  for (const theme of ['dark', 'light']) {
    test(`axe: no critical or serious violations in the quiz, ${mode}, ${theme}`, async ({ page }) => {
      await install(page);
      await page.addInitScript((t) => { try { localStorage.setItem('esp32lab.theme', t); } catch (e) { /* private mode */ } }, theme);
      await openQuiz(page);
      if (mode === 'find') { await findReady(page); await page.locator('#hudQuizHintBtn').click(); await page.evaluate(() => (window as unknown as Q).HudQuiz.answer({ kind: 'component', id: 'usb' })); }
      else { await buildReady(page); await placeWithButtons(page, 'regulator'); await page.locator('#hudTray [data-item="usb"]').click(); }
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
      const results = await new AxeBuilder({ page }).analyze();
      const bad = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
        .map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 4).map((n) => n.target.join(' ')) }));
      expect(bad).toEqual([]);
    });
  }
}
