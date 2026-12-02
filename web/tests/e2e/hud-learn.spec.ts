// Glass HUD Phase 4 (?ui=6#learn and #compare): the board documents beside the live 3D board, and the comparison.
// Static files only. /api and the run socket are mocked.
import fs from 'fs';
import path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

const SHOTS = path.resolve(__dirname, '../../../hud-evidence');
type W = {
  HudLearn: { state: () => any };
  HudCompare: { state: () => any };
  HudQuiz: { state: () => any };
  HudExplorer: { state: () => any; screenOf: (t: unknown) => { x: number; y: number } | null; ringActive: () => boolean };
  HudShell: { board: () => string };
  LabCapabilities: { forBoard: (b: string) => { id: string; label: string; status: string }[]; label: (s: string) => string };
  LabDiag: { dump: () => { level: string; msg: string }[] };
  Boards: { count: (b: string) => number };
  app: any;
};
const learn = (page: Page) => page.evaluate(() => (window as unknown as W).HudLearn.state());
const compare = (page: Page) => page.evaluate(() => (window as unknown as W).HudCompare.state());
const explorer = (page: Page) => page.evaluate(() => (window as unknown as W).HudExplorer.state());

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
async function open(page: Page, hash: 'learn' | 'compare', size = { width: 1440, height: 900 }) {
  await page.setViewportSize(size);
  await page.goto('/?ui=6&resume=0#' + hash);
  await expect.poll(() => page.evaluate((h) => { const w = window as unknown as W; return !!w.app?.cmd && !!(h === 'learn' ? w.HudLearn : w.HudCompare)?.state().active; }, hash)).toBe(true);
}
async function ready3d(page: Page) {
  await expect.poll(async () => (await explorer(page)).ready, { timeout: 30_000 }).toBe(true);
}
async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png') });
}
const errorLog = (page: Page) => page.evaluate(() => (window as unknown as W).LabDiag.dump().filter((d) => d.level === 'error'));
const pinNames = (page: Page) => page.locator('#hudLearnPane-pinout [data-lpin]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.lpin));

test('Learn is a split screen: the board on one side, the documents on the other, and neither covers the other', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'learn');
  await ready3d(page);
  await expect(page.locator('#hudModes a[aria-current="page"]')).toHaveText('Learn');
  await expect(page.locator('#hudLearnTitle')).toHaveText('Learn this board: ESP32-WROOM-32 DevKit V1');
  await expect(page.locator('#hudLearn [role="tab"]')).toHaveText(['Pinout', 'Power', 'What is emulated']);
  await expect(page.locator('#hudLearnTab-pinout')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#learnPanel')).toBeHidden();     // the legacy lesson dialog does not open by itself
  await expect(page.locator('#hudIndex')).toBeHidden();
  const stage = (await page.locator('#hudCanvas').boundingBox())!, panel = (await page.locator('#hudLearn').boundingBox())!;
  expect(stage.x + stage.width).toBeLessThanOrEqual(panel.x);
  expect(stage.width).toBeGreaterThan(600);
  const views = (await page.locator('#hudViews').boundingBox())!;
  expect(views.x + views.width).toBeLessThanOrEqual(panel.x);
  expect(await errorLog(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('the pinout filters show the right pins, and choosing one moves the camera to it and pulses it', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'learn');
  await ready3d(page);
  await expect(page.locator('#hudLearnPane-pinout [data-lfilter]')).toHaveText([/^All\s*30$/, /^Power\s*4$/, /^Digital GPIO\s*25$/, /^ADC\s*15$/, /^PWM\s*21$/, /^I2C\/SPI\/UART\s*10$/, /^Strapping & Boot\s*5$/]);
  expect((await pinNames(page)).length).toBe(30);

  await page.locator('[data-lfilter="power"]').click();
  expect((await pinNames(page)).sort()).toEqual(['3V3', 'GND.1', 'GND.2', 'VIN']);
  await expect(page.locator('#hudLearnCount')).toContainText('4 of 30 pins');
  await expect(page.locator('[data-lfilter="power"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-lfilter="power"]')).toBeFocused();       // focus survives the redraw
  await page.locator('[data-lfilter="boot"]').click();
  expect((await pinNames(page)).sort()).toEqual(['D12', 'D15', 'D2', 'D5', 'EN']);
  await page.locator('[data-lfilter="bus"]').click();
  expect((await pinNames(page)).sort()).toEqual(['D18', 'D19', 'D21', 'D22', 'D23', 'D5', 'RX0', 'RX2', 'TX0', 'TX2']);
  await page.locator('[data-lfilter="adc"]').click();
  expect((await pinNames(page)).length).toBe(15);

  // Choose D34 with the keyboard: the 3D board selects it, the camera goes to it, and a ring pulses on it.
  const before = (await page.evaluate(() => (window as unknown as W).HudExplorer.screenOf({ kind: 'pin', id: 'D34' })))!;
  await page.locator('[data-lpin="D34"]').focus();
  await page.keyboard.press('Enter');
  expect(await learn(page)).toMatchObject({ tab: 'pinout', filter: 'adc', selected: { kind: 'pin', id: 'D34' } });
  expect((await explorer(page)).selected).toEqual({ kind: 'pin', id: 'D34' });
  expect(await page.evaluate(() => (window as unknown as W).HudExplorer.ringActive())).toBe(true);
  await expect(page.locator('[data-lpin="D34"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-lpin="D34"]')).toBeFocused();
  await expect(page.locator('#hudLearnDetail')).toContainText('GPIO34. Input only');
  await expect(page.locator('#hudLearnDetail')).toContainText('ADC: Partially emulated');
  await expect(page.locator('#hudLearnDetail')).toContainText('Digital GPIO: Fully implemented');
  await page.waitForTimeout(900);
  // The camera has moved in on the pin, and the pin is on the board's side of the screen, not under the documents.
  const at = (await page.evaluate(() => (window as unknown as W).HudExplorer.screenOf({ kind: 'pin', id: 'D34' })))!;
  const panel = (await page.locator('#hudLearn').boundingBox())!;
  expect(Math.hypot(at.x - before.x, at.y - before.y)).toBeGreaterThan(40);
  expect(at.x).toBeGreaterThan(0); expect(at.x).toBeLessThan(panel.x);
  await expect(page.locator('#hudCard')).toBeHidden();        // one description, in the documents
  await shot(page, 'p4-learn-pinout-1440x900');
  expect(errors).toEqual([]);
});

test('a pin or part clicked on the 3D board is selected in the documents, even through a filter that hid it', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'learn');
  await ready3d(page);
  await page.locator('[data-lfilter="power"]').click();
  await page.locator('#hudLearnTab-emulated').click();
  await page.locator('[data-view="top"]').click();
  await page.waitForTimeout(900);
  const pin = (await page.evaluate(() => (window as unknown as W).HudExplorer.screenOf({ kind: 'pin', id: 'D23' })))!;
  await page.mouse.click(pin.x, pin.y);
  expect(await learn(page)).toMatchObject({ tab: 'pinout', filter: 'all', selected: { kind: 'pin', id: 'D23' } });
  await expect(page.locator('[data-lpin="D23"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-lpin="D23"]')).toBeInViewport();
  await expect(page.locator('#hudLearnDetail')).toContainText('SPI MOSI');
  // A part, by its badge on the board.
  await page.locator('.hud-callout', { hasText: 'CP2102' }).click();
  expect((await learn(page)).selected).toEqual({ kind: 'component', id: 'usb-uart' });
  await expect(page.locator('#hudLearnDetail')).toContainText('Turns USB into the UART0 serial link');
  await expect(page.locator('#hudLearnDetail')).toContainText('Visual only');
  expect(errors).toEqual([]);
});

test('the power tab shows the path from USB to 3.3 V and each stage finds its part on the board', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'learn');
  await ready3d(page);
  await page.locator('#hudLearnTab-pinout').focus();
  await page.keyboard.press('ArrowRight');                    // tabs move with the arrow keys
  await expect(page.locator('#hudLearnTab-power')).toBeFocused();
  await expect(page.locator('#hudLearnTab-power')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#hudLearnPane-power .hud-power [data-lstage]')).toHaveText([/^Micro-USB$/, /^Protection diode/, /^VIN pin$/, /^AMS1117 regulator$/, /^3V3 pin$/, /^ESP32-WROOM-32 module$/]);
  await expect(page.locator('#hudLearnPane-power .hud-power-rail')).toHaveText([/5 V/, /just under 5 V/, /about 5 V/, /3\.3 V/, /3\.3 V/]);
  await expect(page.locator('#hudLearnPane-power .hud-cap')).toContainText('Visual only');

  await page.locator('[data-lstage="regulator"]').click();
  expect(await learn(page)).toMatchObject({ tab: 'power', stage: 'regulator', selected: { kind: 'component', id: 'regulator' } });
  expect((await explorer(page)).selected).toEqual({ kind: 'component', id: 'regulator' });
  await expect(page.locator('#hudLearnDetail')).toContainText('loses the difference as heat');
  await page.locator('[data-lstage="3v3"]').click();
  expect((await explorer(page)).selected).toEqual({ kind: 'pin', id: '3V3' });
  // A stage that is not on the model says so and selects nothing on the board.
  await page.locator('[data-lstage="diode"]').click();
  await expect(page.locator('[data-lstage="diode"]')).toContainText('not on the model');
  expect((await explorer(page)).selected).toBeNull();
  await expect(page.locator('#hudLearnDetail')).toContainText('too small to pick out');
  await page.locator('[data-lstage="control"]').click();
  expect((await explorer(page)).selected).toEqual({ kind: 'pin', id: 'EN' });
  await expect(page.locator('#hudLearnDetail')).toContainText('does not switch the 3.3 V supply off');
  await shot(page, 'p4-learn-power-1440x900');

  // The Pico has its own path, with its own regulator and control pin.
  await page.locator('#hudBoard').selectOption('pico');
  await expect(page.locator('#hudLearnTitle')).toHaveText('Learn this board: RP2040 Raspberry Pi Pico');
  await expect(page.locator('#hudLearnPane-power .hud-power [data-lstage]')).toHaveText([/^Micro-USB$/, /^VBUS pin$/, /^Schottky diode/, /^VSYS pin$/, /^RT6150 buck-boost regulator$/, /^3V3 pin$/, /^RP2040 microcontroller$/]);
  await expect.poll(async () => (await explorer(page)).board).toBe('pico');
  await page.locator('[data-lstage="control"]').click();
  expect((await explorer(page)).selected).toEqual({ kind: 'pin', id: '3V3_EN' });
  await page.locator('#hudLearnTab-pinout').click();
  await page.locator('[data-lfilter="adc"]').click();
  expect(await pinNames(page)).toEqual(['GP28', 'GP27', 'GP26']);
  expect(errors).toEqual([]);
});

test('What is emulated lists the lab’s own capability records, filters by status, and shows a part on the board', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'learn');
  await ready3d(page);
  await page.locator('#hudLearnTab-emulated').click();
  const records = await page.evaluate(() => { const c = (window as unknown as W).LabCapabilities; return c.forBoard('esp32').map((r) => ({ id: r.id, label: r.label, status: c.label(r.status), raw: r.status })); });
  await expect(page.locator('#hudLearnPane-emulated tbody tr')).toHaveCount(records.length);
  for (const r of records) await expect(page.locator(`#hudLearnPane-emulated tr[data-cap="${r.id}"]`)).toContainText(r.label + r.status);
  const count = (raw: string) => records.filter((r) => r.raw === raw).length;
  await expect(page.locator('[data-lstatus="all"]')).toHaveText(new RegExp('^All\\s*' + records.length + '$'));
  await expect(page.locator('[data-lstatus="unsupported"]')).toHaveText(new RegExp('^Not supported\\s*' + count('unsupported') + '$'));

  await page.locator('[data-lstatus="unsupported"]').click();
  await expect(page.locator('#hudLearnPane-emulated tbody tr')).toHaveCount(count('unsupported'));
  await expect(page.locator('#hudLearnPane-emulated tbody')).toContainText('Bluetooth is not modelled.');
  await expect(page.locator('#hudLearnPane-emulated tbody')).not.toContainText('Fully implemented');
  await page.locator('[data-lstatus="partially_emulated"]').click();
  await expect(page.locator('#hudLearnPane-emulated tr[data-cap="esp32.wifi"]')).toContainText('The 802.11 radio is not emulated');
  // "Show" finds the part that the record is about.
  await page.locator('#hudLearnPane-emulated tr[data-cap="esp32.wifi"] [data-lcomp]').click();
  expect((await explorer(page)).selected?.kind).toBe('component');
  await expect(page.locator('#hudLearnDetail')).toContainText('Wi-Fi: Partially emulated');
  await shot(page, 'p4-learn-emulated-1440x900');

  // The Pico is honest about its runtime.
  await page.locator('#hudBoard').selectOption('pico');
  await page.locator('[data-lstatus="all"]').click();
  await expect(page.locator('#hudLearnPane-emulated tr[data-cap="pico.firmware"]')).toContainText('It is not compiled to RP2040 code and does not run in QEMU.');
  await expect(page.locator('#hudLearnPane-emulated tr[data-cap="pico.pio"]')).toContainText('Not supported');
  await expect(page.locator('#hudLearnPane-emulated tr[data-cap^="esp32."]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('leaving Learn gives the explorer back, and without WebGL2 the documents still work', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'learn');
  await ready3d(page);
  await page.locator('[data-lpin="D2"]').click();
  await page.locator('#hudModes a', { hasText: 'Boards' }).click();
  await expect(page.locator('#hudLearn')).toBeHidden();
  expect((await learn(page)).active).toBe(false);
  await expect(page.locator('#hudIndex')).toBeVisible();
  await page.locator('#hudIndex [data-pin="VIN"]').click();
  await expect(page.locator('#hudCardTitle')).toContainText('VIN');      // the info card is back
  // Back on Learn, the documents show what the board shows now, not what was chosen before.
  await page.locator('#hudModes a', { hasText: 'Learn' }).click();
  expect((await learn(page)).selected).toEqual({ kind: 'pin', id: 'VIN' });
  await expect(page.locator('[data-lpin="VIN"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#hudLearnDetail')).toContainText('5 V input from USB');
  // Through the quiz and back: the quiz clears the board, and the documents agree.
  await page.locator('#hudModes a', { hasText: 'Quiz & Assemble' }).click();
  await page.locator('#hudModes a', { hasText: 'Learn' }).click();
  expect((await learn(page)).selected).toBeNull();
  expect((await explorer(page)).selected).toBeNull();
  expect(errors).toEqual([]);

  const page2 = await page.context().newPage();
  const errors2 = await install(page2);
  await page2.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind: string, ...rest: unknown[]) { return kind === 'webgl2' ? null : (real as any).call(this, kind, ...rest); } as any;
  });
  await open(page2, 'learn');
  await expect.poll(async () => (await explorer(page2)).fallback).toBe('webgl2-unavailable');
  await page2.locator('[data-lfilter="adc"]').click();
  await page2.locator('[data-lpin="D34"]').click();
  await expect(page2.locator('#hudLearnDetail')).toContainText('GPIO34. Input only');
  await page2.locator('#hudLearnTab-power').click();
  await page2.locator('[data-lstage="regulator"]').click();
  await expect(page2.locator('#hudLearnDetail')).toContainText('linear regulator');
  await page2.locator('#hudLearnTab-emulated').click();
  await expect(page2.locator('#hudLearnPane-emulated tr[data-cap="esp32.firmware"]')).toContainText('Fully implemented');
  expect(errors2).toEqual([]);
});

test('Compare shows both boards row by row, with the lab’s status beside the hardware and live example counts', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'compare');
  await expect(page.locator('#hudModes a[aria-current="page"]')).toHaveText('Compare');
  await expect(page.locator('#hudCompare thead th[data-board]')).toHaveText(['ESP32-WROOM-32 DevKit V1', 'RP2040 Raspberry Pi Pico']);
  await expect(page.locator('#hudCompare tbody tr[data-row] > th')).toHaveText(['CPU', 'Cores', 'Clock', 'Flash', 'SRAM', 'Logic voltage', 'Wireless', 'ADC', 'PWM', 'PIO state machines', 'Examples in this lab']);
  const cell = (row: string, board: string) => page.locator(`#hudCompare tr[data-row="${row}"] td[data-board="${board}"]`);
  await expect(cell('cpu', 'esp32')).toContainText('Xtensa LX6');
  await expect(cell('cpu', 'pico')).toContainText('Arm Cortex-M0+');
  await expect(cell('clock', 'esp32')).toHaveText('Up to 240 MHz');
  await expect(cell('clock', 'pico')).toHaveText('Up to 133 MHz');
  await expect(cell('sram', 'esp32')).toHaveText('520 KB');
  await expect(cell('sram', 'pico')).toHaveText('264 KB');
  await expect(cell('adc', 'esp32')).toContainText('12-bit, 15 header pins');
  await expect(cell('adc', 'pico')).toContainText('12-bit, 3 header pins');
  await expect(cell('pio', 'esp32')).toHaveText('None');
  await expect(cell('pio', 'pico')).toContainText('8');
  // What the lab does is stated next to what the hardware has.
  await expect(cell('wireless', 'esp32')).toContainText('In the lab: Partially emulated');
  await expect(cell('wireless', 'pico')).toContainText('In the lab: Not supported');
  await expect(cell('pio', 'pico')).toContainText('In the lab: Not supported');
  await expect(cell('cpu', 'pico')).toContainText('does not run in QEMU');
  // Example counts are the lab's own list, the same number the Examples button shows.
  const counts = await page.evaluate(() => { const b = (window as unknown as W).Boards; return [b.count('esp32'), b.count('pico')]; });
  expect(counts).toEqual([42, 3]);
  await expect(cell('examples', 'esp32')).toHaveText('42');
  await expect(cell('examples', 'pico')).toHaveText('3');
  // The 3D board is not drawing behind the table.
  await expect(page.locator('#hudCanvas')).toBeHidden();
  expect((await explorer(page)).stats?.running ?? false).toBe(false);
  await shot(page, 'p4-compare-1440x900');
  expect(await errorLog(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('the capability chips mark which board matches, in words, and say where the lab stops short', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'compare');
  await expect(page.locator('#hudCompare [data-cchip]')).toHaveText(['Wi-Fi Built-in', 'Dual-Core', 'PIO State Machines', 'Beginner Friendly']);
  await expect(page.locator('#hudCompareSay')).toHaveText('Choose a capability to see which board has it.');
  const head = (b: string) => page.locator(`#hudCompare thead th[data-board="${b}"]`);

  await page.locator('[data-cchip="wifi"]').focus();
  await page.keyboard.press('Enter');
  expect(await compare(page)).toMatchObject({ chips: ['wifi'], matching: ['esp32'] });
  await expect(page.locator('[data-cchip="wifi"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-cchip="wifi"]')).toBeFocused();
  await expect(head('pico')).toContainText('Does not match');
  await expect(head('esp32')).not.toContainText('Does not match');
  await expect(page.locator('#hudCompare tr[data-row="wireless"]')).toHaveClass(/is-lit/);
  await expect(page.locator('#hudCompareSay')).toHaveText('Wi-Fi Built-in: ESP32-WROOM-32 DevKit V1 matches. In the lab: Wi-Fi, partially emulated on the ESP32-WROOM-32 DevKit V1.');

  await page.locator('[data-cchip="pio"]').click();
  expect(await compare(page)).toMatchObject({ chips: ['wifi', 'pio'], matching: [] });
  await expect(page.locator('#hudCompareSay')).toContainText('neither board has all of these');
  await expect(head('esp32')).toContainText('Does not match');
  await page.locator('[data-cchip="wifi"]').click();
  expect(await compare(page)).toMatchObject({ chips: ['pio'], matching: ['pico'] });
  await expect(page.locator('#hudCompareSay')).toContainText('RP2040 Raspberry Pi Pico matches. In the lab: PIO state machines, not supported on the RP2040 Raspberry Pi Pico.');

  await page.locator('#hudCompareClear').click();
  await page.locator('[data-cchip="dual"]').click();
  expect((await compare(page)).matching).toEqual(['esp32', 'pico']);
  await page.locator('[data-cchip="beginner"]').click();
  const s = await compare(page);
  expect(s.easyMissions.esp32).toBeGreaterThan(0); expect(s.easyMissions.pico).toBeGreaterThan(0);
  expect(s.matching).toEqual(['esp32', 'pico']);
  await expect(page.locator('#hudCompare')).toContainText('means the lab has an Easy guided mission for the board');
  // Actions stay usable on a board that does not match.
  await page.locator('#hudCompareClear').click();
  await page.locator('[data-cchip="wifi"]').click();
  await expect(page.locator('#hudCompare [data-act="inspect"][data-board="pico"]')).toBeEnabled();
  await shot(page, 'p4-compare-filtered-1440x900');
  expect(errors).toEqual([]);
});

test('one click from Compare: inspect a board in 3D, take its quiz, or start a guided mission on it', async ({ page }) => {
  const errors = await install(page);
  await open(page, 'compare');
  await page.locator('[data-act="inspect"][data-board="pico"]').click();
  await expect(page).toHaveURL(/#boards$/);
  await expect(page.locator('#hudModes a[aria-current="page"]')).toBeFocused();
  await expect(page.locator('#hudCompare')).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as W).HudShell.board())).toBe('pico');
  await expect(page.locator('#hudBoard')).toHaveValue('pico');
  await expect.poll(async () => { const s = await explorer(page); return s.ready && s.board; }, { timeout: 30_000 }).toBe('pico');
  await expect(page.locator('#hudCanvas')).toBeVisible();

  await page.locator('#hudModes a', { hasText: 'Compare' }).click();
  await page.locator('[data-act="quiz"][data-board="esp32"]').click();
  await expect(page).toHaveURL(/#quiz$/);
  await expect(page.locator('#hudQuiz')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as W).HudQuiz.state())).toMatchObject({ active: true, board: 'esp32' });

  await page.locator('#hudModes a', { hasText: 'Compare' }).click();
  const mission = page.locator('[data-act="mission"][data-board="pico"]');
  await expect(mission).toBeEnabled();
  await expect(mission).toHaveAttribute('aria-label', /^Start a guided mission on the RP2040 Raspberry Pi Pico: /);
  await mission.click();
  await expect(page).toHaveURL(/#workbench$/);
  await expect(page.locator('#missionsPanel')).toBeVisible();
  expect(await page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('#missionsPanel'))).toBe(true);
  await expect.poll(() => page.evaluate(() => String((window as unknown as W).app.proj.mission || ''))).toMatch(/^pico-/);
  expect(await page.evaluate(() => (window as unknown as W).HudShell.board())).toBe('pico');
  expect(errors).toEqual([]);
});

for (const vp of [{ name: 'desktop', w: 1440, h: 900 }, { name: 'laptop', w: 1280, h: 720 }, { name: 'tablet', w: 1024, h: 768 }, { name: 'small-tablet', w: 768, h: 1024 }, { name: 'phone', w: 390, h: 844 }]) {
  test(`${vp.name} ${vp.w}x${vp.h}: Learn and Compare fit the screen`, async ({ page }) => {
    const errors = await install(page);
    await open(page, 'learn', { width: vp.w, height: vp.h });
    const fits = () => page.evaluate(() => {
      const out: string[] = [];
      for (const sel of ['#hudLearn', '#hudCompare']) {
        const el = document.querySelector(sel) as HTMLElement | null;
        if (!el || el.hidden) continue;
        const r = el.getBoundingClientRect();
        if (r.left < -1 || r.right > innerWidth + 1) out.push(sel + ' is off screen');
        el.querySelectorAll('button, a').forEach((b) => { const q = b.getBoundingClientRect(); if (q.width && (q.right > r.right + 1 || q.left < r.left - 1) && !b.closest('.hud-cmp-scroll')) out.push(sel + ' control is clipped: ' + (b.textContent || '').trim()); });
      }
      if (document.documentElement.scrollWidth > innerWidth + 1) out.push('the page scrolls sideways');
      return out;
    });
    await page.locator('[data-lfilter="adc"]').click();
    await expect(page.locator('#hudLearn')).toBeVisible();
    expect(await fits()).toEqual([]);
    await page.locator('#hudLearnTab-power').click();
    expect(await fits()).toEqual([]);
    await shot(page, `p4-learn-${vp.name}-${vp.w}x${vp.h}`);
    await page.evaluate(() => { location.hash = '#compare'; });
    await expect(page.locator('#hudCompare')).toBeVisible();
    await page.locator('[data-cchip="pio"]').click();
    expect(await fits()).toEqual([]);
    await shot(page, `p4-compare-${vp.name}-${vp.w}x${vp.h}`);
    expect(errors).toEqual([]);
  });
}

for (const where of ['learn-pinout', 'learn-power', 'learn-emulated', 'compare']) {
  for (const theme of ['dark', 'light']) {
    test(`axe: no critical or serious violations, ${where}, ${theme}`, async ({ page }) => {
      await install(page);
      await page.addInitScript((t) => { try { localStorage.setItem('esp32lab.theme', t); } catch (e) { /* private mode */ } }, theme);
      await open(page, where === 'compare' ? 'compare' : 'learn');
      if (where === 'compare') await page.locator('[data-cchip="wifi"]').click();
      else {
        await ready3d(page);
        if (where === 'learn-pinout') { await page.locator('[data-lfilter="adc"]').click(); await page.locator('[data-lpin="D34"]').click(); }
        if (where === 'learn-power') { await page.locator('#hudLearnTab-power').click(); await page.locator('[data-lstage="regulator"]').click(); }
        if (where === 'learn-emulated') await page.locator('#hudLearnTab-emulated').click();
      }
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
      const results = await new AxeBuilder({ page }).analyze();
      const bad = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
        .map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 4).map((n) => n.target.join(' ')) }));
      expect(bad).toEqual([]);
    });
  }
}
