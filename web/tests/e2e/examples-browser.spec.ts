// The shared Examples dialog: previews, search, board tabs, level filter, guest locks, and its entry points.
// Static files only; /api is mocked.
import fs from 'fs';
import path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page, type Route } from '@playwright/test';

const SHOTS = path.resolve(__dirname, '../../../hud-evidence');
type W = { app: any; Boards: any; Examples: any; GuestParts: any; ExamplesBrowser: any; ExamplesModel: any };

const ALLOW = 'esp32,breadboard,led,resistor,pushbutton,potentiometer,buzzer';   // the guest starter parts the server would send
async function open(page: Page, url: string, o: { switches?: string; size?: { width: number; height: number }; theme?: string } = {}) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    return host === '127.0.0.1' || host === 'localhost' ? route.fallback() : route.abort();
  });
  const switches = o.switches == null ? 'home=1' : o.switches;
  await page.route(/127\.0\.0\.1:\d+\/(index\.html)?(\?[^#]*)?$/, async (route: Route) => {
    const res = await route.fetch();
    const html = (await res.text()).replace('<head>', '<head>\n<meta name="cl-auth" content="1">\n<meta name="guestparts" content="' + ALLOW + '">' + (switches ? '\n<meta name="features" content="' + switches + '">' : ''))
      .replace('<script src="js/app.js', '<script src="js/guestparts.js?v=5"></script>\n<script src="js/app.js');
    await route.fulfill({ response: res, body: html });
  });
  await page.route('**/auth/session', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ signed_in: false, providers: { google: true, github: true }, csrf: '', display_name: '' }),
  }));
  await page.route('**/api/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  await page.routeWebSocket(/\/api\//, (ws) => { ws.onMessage(() => {}); });
  if (o.theme) await page.addInitScript((t) => { try { localStorage.setItem('esp32lab.theme', t); } catch (e) { /* ignore */ } }, o.theme);
  await page.setViewportSize(o.size || { width: 1440, height: 900 });
  await page.goto(url);
  await expect.poll(() => page.evaluate(() => !!(window as unknown as W).app?.cmd)).toBe(true);
  return errors;
}
async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: false });
}
/** What the data says the dialog should list for a board. */
const expected = (page: Page, board: string) => page.evaluate((b) => {
  const w = window as unknown as W;
  const out: { key: string; name: string; level: string; notes: string; parts: number; wires: number; locked: boolean }[] = [];
  const groups = w.Boards.grouped(b);
  // Examples in level order, then the board's Blank row (level Start).
  for (const g of groups.filter((x: any) => x.level !== 'Start').concat(groups.filter((x: any) => x.level === 'Start'))) {
    for (const it of g.items) {
      const p = w.Examples.EX[it.key]();
      out.push({ key: it.key, name: it.name, level: g.level, notes: String(p.notes || ''), wires: p.wires.length,
        parts: p.parts.filter((x: any) => x.type !== 'breadboard' && x.type !== 'label').length, locked: !!w.GuestParts.exampleLocked(it.key) });
    }
  }
  if (!out.some((r) => r.level === 'Start')) {
    const p = w.Examples.newBlank(b);
    out.push({ key: 'blank', name: 'Blank', level: 'Start', notes: String(p.notes || ''), wires: p.wires.length,
      parts: p.parts.filter((x: any) => x.type !== 'breadboard' && x.type !== 'label').length, locked: false });
  }
  return out;
}, board);
const dlgOf = (page: Page) => page.locator('#exBrowser');
async function openFromHome(page: Page) {
  await page.locator('.home-nav [data-home="examples"]').click();
  await expect(dlgOf(page)).toBeVisible();
  await expect(page.locator('#exbCount')).toHaveText(/ of \d+ circuits?$/);
}

test('every example of the board is listed with its own name, notes, runtime, counts and level', async ({ page }) => {
  const errors = await open(page, '/?ui=6');
  await openFromHome(page);
  const dlg = dlgOf(page);
  await expect(dlg.locator('[role="dialog"]')).toHaveAttribute('aria-modal', 'true');
  await expect(dlg.locator('#exbTitle')).toHaveText('Examples');
  await expect(dlg.locator('#exbIntro')).toHaveText('Open a circuit to explore it. Editing makes your own copy.');
  await expect(dlg.locator('#exbSearch')).toBeFocused();
  await expect(dlg.locator('#exbSearch')).toHaveAttribute('placeholder', 'Circuit name or component');
  await expect(dlg.locator('thead th')).toHaveText(['Circuit preview', 'Example', 'Level']);
  const want = await expected(page, 'esp32');
  expect(want.length).toBeGreaterThan(20);
  expect(want[want.length - 1].level).toBe('Start');
  await expect(dlg.locator('#exbRows tr')).toHaveCount(want.length);
  await expect(dlg.locator('#exbCount')).toHaveText(`${want.length} of ${want.length} circuits`);
  await expect(dlg.locator('#exbTab-esp32 strong')).toHaveText('ESP32 DevKit');
  await expect(dlg.locator('#exbTab-esp32 .exb-n')).toHaveText(want.length + ' examples');
  const got = await dlg.locator('#exbRows tr').evaluateAll((trs) => trs.map((tr) => ({
    key: tr.getAttribute('data-key'), name: tr.querySelector('.exb-name')!.textContent, notes: (tr.querySelector('.exb-notes') || { textContent: '' }).textContent,
    meta: Array.from(tr.querySelectorAll('.exb-meta')).map((m) => m.textContent), level: tr.querySelector('.exb-tag')!.textContent,
    label: tr.querySelector('.exb-open')!.getAttribute('aria-label'), go: tr.querySelector('.exb-go')!.textContent!.trim(), lock: !!tr.querySelector('.exb-lock'),
  })));
  for (let i = 0; i < want.length; i++) {
    const w = want[i], g = got[i];
    expect(g.key).toBe(w.key);
    expect(g.name).toBe(w.name);
    expect(g.notes).toBe(w.notes);
    expect(g.level).toBe(w.level);
    expect(['Arduino C++', 'Browser JavaScript', 'Circuit only']).toContain(g.meta[0]);
    expect(g.meta[1]).toBe(`${w.parts} part${w.parts === 1 ? '' : 's'} · ${w.wires} wire${w.wires === 1 ? '' : 's'}`);
    expect(g.lock).toBe(w.locked);
    expect(g.label).toBe((w.locked ? 'Sign in to open: ' : 'Open circuit: ') + w.name);
    expect(g.go).toBe((w.locked ? 'Sign in to open' : 'Open circuit') + ' →');
  }
  // The preview is the example's own circuit: the first row's picture holds exactly its parts.
  const first = want[0];
  await expect(dlg.locator(`tr[data-key="${first.key}"] .exb-well svg`)).toBeVisible();
  const drawn = await dlg.locator(`tr[data-key="${first.key}"] .exb-well svg > g[transform]`).count();
  expect(drawn).toBe(await page.evaluate((k) => (window as unknown as W).Examples.EX[k]().parts.length, first.key));
  // Rows far below have not been drawn yet.
  await expect(dlg.locator('#exbRows tr').last().locator('.exb-well')).toHaveText('Loading preview…');
  await dlg.locator('#exbRows tr').last().scrollIntoViewIfNeeded();
  await expect(dlg.locator('#exbRows tr').last().locator('.exb-well svg')).toBeVisible();
  // The board cards have scrolled away; the level filters, the count and the board's name are still in view.
  await expect(dlg.locator('#exbTabs')).not.toBeInViewport();
  await expect(dlg.locator('#exbLevels')).toBeInViewport();
  await expect(dlg.locator('#exbCount')).toBeInViewport();
  await expect(dlg.locator('#exbBoard')).toBeInViewport();
  await expect(dlg.locator('#exbBoard')).toHaveText('ESP32 DevKit');
  await shot(page, 'examples-browser-1440');
  expect(errors).toEqual([]);
});

test('search, level and board combine; changing board keeps the search; nothing matching says so', async ({ page }) => {
  const errors = await open(page, '/?ui=6');
  await openFromHome(page);
  const dlg = dlgOf(page);
  const esp = await expected(page, 'esp32'), pico = await expected(page, 'pico');
  const match = (list: typeof esp, q: string, level?: string) => list.filter((r) => (!level || r.level === level) &&
    q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => (r.name + ' ' + r.notes).toLowerCase().includes(w)));
  await expect(dlg.locator('#exbTab-pico .exb-n')).toHaveText(pico.length + ' examples');

  await dlg.locator('#exbSearch').fill('oled');
  await expect(dlg.locator('#exbRows tr')).toHaveCount(match(esp, 'oled').length);
  await expect(dlg.locator('#exbCount')).toHaveText(`${match(esp, 'oled').length} of ${esp.length} circuits`);
  // A word that appears only in an example's notes still finds it.
  const onlyNotes = esp.map((r) => ({ r, w: r.notes.toLowerCase().match(/[a-z]{7,}/g) || [] }))
    .map((x) => ({ r: x.r, w: x.w.find((w) => !x.r.name.toLowerCase().includes(w)) })).find((x) => x.w)!;
  await dlg.locator('#exbSearch').fill(onlyNotes.w!);
  await expect(dlg.locator(`#exbRows tr[data-key="${onlyNotes.r.key}"]`)).toHaveCount(1);

  await dlg.locator('#exbSearch').fill('led');
  await dlg.locator('[data-level="Beginner"]').click();
  await expect(dlg.locator('[data-level="Beginner"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(dlg.locator('[data-level="all"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(dlg.locator('[data-level="Beginner"]')).toBeFocused();
  await expect(dlg.locator('#exbRows tr')).toHaveCount(match(esp, 'led', 'Beginner').length);
  await expect(dlg.locator('#exbRows .exb-tag')).toHaveText(match(esp, 'led', 'Beginner').map(() => 'Beginner'));

  // The board tabs are a tablist moved with the arrow keys; the search text and level stay.
  await dlg.locator('#exbTab-esp32').focus();
  await page.keyboard.press('ArrowRight');
  await expect(dlg.locator('#exbTab-pico')).toBeFocused();
  await expect(dlg.locator('#exbTab-pico')).toHaveAttribute('aria-selected', 'true');
  await expect(dlg.locator('#exbTab-esp32')).toHaveAttribute('tabindex', '-1');
  await expect(dlg.locator('#exbSearch')).toHaveValue('led');
  await expect(dlg.locator('#exbRows tr')).toHaveCount(match(pico, 'led', 'Beginner').length);
  await expect(dlg.locator('#exbCount')).toHaveText(`${match(pico, 'led', 'Beginner').length} of ${pico.length} circuits`);

  await dlg.locator('#exbSearch').fill('zzz-no-such-circuit');
  await expect(dlg.locator('#exbRows tr')).toHaveCount(0);
  await expect(dlg.locator('#exbEmpty')).toHaveText('No examples match. Try another search, experience level, or board.');
  await expect(dlg.locator('#exbCount')).toHaveText(`0 of ${pico.length} circuits`);
  await expect(dlg.locator('#exbCount')).toHaveAttribute('aria-live', 'polite');

  // The chosen board is remembered the next time the dialog opens.
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await page.locator('#home .home-end [data-home="examples"]').click();
  await expect(dlg.locator('#exbTab-pico')).toHaveAttribute('aria-selected', 'true');
  await expect(dlg.locator('#exbSearch')).toHaveValue('');
  expect(errors).toEqual([]);
});

test('each board tab ends with a Blank row tagged Start: shown under All levels only, found by search, and it starts a blank project for that board', async ({ page }) => {
  const errors = await open(page, '/?ui=6');
  await openFromHome(page);
  const dlg = dlgOf(page);
  for (const b of ['esp32', 'pico']) {
    await dlg.locator('#exbTab-' + b).click();
    const want = await expected(page, b);
    const last = dlg.locator('#exbRows tr').last();
    await expect(last.locator('.exb-name')).toHaveText('Blank');
    await expect(last.locator('.exb-tag')).toHaveText('Start');
    await expect(dlg.locator('#exbRows .exb-tag', { hasText: 'Start' })).toHaveCount(1);
    await expect(dlg.locator('#exbTab-' + b + ' .exb-n')).toHaveText(want.length + ' examples');
    for (const level of ['Beginner', 'Intermediate', 'Advanced']) {
      await dlg.locator(`[data-level="${level}"]`).click();
      await expect(dlg.locator('#exbRows .exb-tag', { hasText: 'Start' })).toHaveCount(0);
    }
    await dlg.locator('[data-level="all"]').click();
    await dlg.locator('#exbSearch').fill('blank');
    await expect(dlg.locator('#exbRows tr[data-key="blank"]')).toHaveCount(1);
    await dlg.locator('#exbSearch').fill('');
  }
  await expect(dlg.locator('[data-level]')).toHaveText(['All levels', 'Beginner', 'Intermediate', 'Advanced']);
  // On the Pico tab the Blank row's picture is a Pico, and opening it starts a blank Pico project.
  const row = dlg.locator('#exbRows tr[data-key="blank"]');
  await row.scrollIntoViewIfNeeded();
  await expect(row.locator('.exb-well svg')).toBeVisible();
  await row.locator('.exb-open').click();
  await expect(dlg).toBeHidden();
  await expect(page.locator('#home')).toBeHidden();
  expect(await page.evaluate(() => { const w = window as unknown as W; return w.Boards.boardKind(w.app.proj); })).toBe('pico');
  expect(errors).toEqual([]);
});

test('the dialog takes the theme of the surface it opens over: a dark editor gets the dark dialog, a light editor the light one', async ({ page }) => {
  const errors = await open(page, '/?ui=0', { switches: 'exbrowser=1' });
  if (await page.locator('#boardHome').isVisible()) await page.locator('#boardHome [data-editor]').first().click();
  const dlg = dlgOf(page);
  for (let i = 0; i < 2; i++) {
    const editor = await page.evaluate(() => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'));
    await page.locator('#bExamples').click();
    await expect(dlg).toBeVisible();
    await expect(dlg).toHaveAttribute('data-tone', editor);
    const paper = await page.evaluate(() => getComputedStyle(document.querySelector('#exBrowser .exb-box')!).backgroundColor);
    expect(paper).toBe(editor === 'dark' ? 'rgb(32, 39, 35)' : 'rgb(241, 234, 220)');
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
    await page.evaluate(() => (document.getElementById('bTheme') as HTMLElement).click());   // switch the editor's theme
  }
  expect(errors).toEqual([]);
});

test('closing: Escape and the backdrop return focus to the opener, and Tab stays inside', async ({ page }) => {
  const errors = await open(page, '/?ui=6');
  const link = page.locator('#home .home-link[data-home="examples"]').first();
  await link.click();
  const dlg = dlgOf(page);
  await expect(dlg).toBeVisible();
  await expect(page.locator('#exbCount')).toHaveText(/ of /);
  await expect(dlg.locator('#exbSearch')).toBeFocused();
  await page.keyboard.press('Shift+Tab');            // the board cards come before the search: one stop, on the selected card
  await expect(dlg.locator('[role="tab"][aria-selected="true"]')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dlg.locator('.exb-close')).toBeFocused();
  await page.keyboard.press('Shift+Tab');            // from the first control, back wraps to the last one
  expect(await page.evaluate(() => !!document.activeElement!.closest('#exbRows'))).toBe(true);
  await page.keyboard.press('Tab');                  // and forward from the last wraps to the first
  await expect(dlg.locator('.exb-close')).toBeFocused();
  for (let i = 0; i < 12; i++) await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement!.closest('#exBrowser'))).toBe(true);
  // A click on the dialog's own text leaves focus on the page body; Tab still lands inside the dialog.
  await dlg.locator('#exbIntro').click();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement!.closest('#exBrowser'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await expect(link).toBeFocused();
  await expect(page.locator('#home')).toBeVisible();
  await link.click();
  await dlg.click({ position: { x: 6, y: 6 } });
  await expect(dlg).toBeHidden();
  await expect(link).toBeFocused();
  await link.click();
  await expect(dlg.locator('.exb-close')).toHaveAttribute('aria-label', 'Close examples');
  await dlg.locator('.exb-close').click();
  await expect(dlg).toBeHidden();
  expect(errors).toEqual([]);
});

test('opening an example closes the dialog and the home; a failure keeps the dialog and says so', async ({ page }) => {
  const errors = await open(page, '/?ui=6');
  await openFromHome(page);
  const dlg = dlgOf(page);
  await page.evaluate(() => { const w = window as any; w.__real = w.app.cmd.loadExample; w.app.cmd.loadExample = () => false; });
  await dlg.locator('[data-exb="open"][data-key="blink"]').click();
  await expect(dlg.locator('#exbAlert')).toHaveText('Could not open this example. Your current circuit is unchanged; try again.');
  await expect(dlg).toBeVisible();
  await expect(page.locator('#home')).toBeVisible();
  // While a circuit is loading the dialog waits for it: it cannot be closed or asked for a second circuit.
  await page.evaluate(() => { const w = window as any; w.__calls = 0; w.app.cmd.loadExample = (k: string) => { w.__calls++; return new Promise((res) => { w.__finish = () => res(w.__real(k)); }); }; });
  await dlg.locator('[data-exb="open"][data-key="button"]').click();
  await dlg.locator('[data-exb="open"][data-key="blink"]').click();
  await page.keyboard.press('Escape');
  await expect(dlg).toBeVisible();
  await expect(dlg).toHaveAttribute('aria-busy', 'true');
  expect(await page.evaluate(() => (window as any).__calls)).toBe(1);
  await page.evaluate(() => (window as any).__finish());
  await expect(dlg).toBeHidden();
  await expect(page.locator('#home')).toBeHidden();
  await expect.poll(() => page.evaluate(() => String((window as unknown as W).app.proj.example || ''))).toBe('button');
  // The example opens read-only, as it always has.
  await expect.poll(() => page.evaluate(() => !!(window as unknown as W).app.readOnly)).toBe(true);
  expect(errors).toEqual([]);
});

test('a guest sees which examples need sign-in, and opening one starts sign-in instead of the circuit', async ({ page }) => {
  const errors = await open(page, '/?ui=6');
  await openFromHome(page);
  const dlg = dlgOf(page);
  const lockedRow = (await expected(page, 'esp32')).find((r) => r.locked);
  expect(lockedRow, 'at least one example is locked for guests').toBeTruthy();
  const row = dlg.locator(`#exbRows tr[data-key="${lockedRow!.key}"]`);
  await row.scrollIntoViewIfNeeded();
  await expect(row.locator('.exb-go')).toHaveText('Sign in to open →');
  await expect(row.locator('.exb-lock')).toHaveText('Sign in required');
  await expect(row.locator('.exb-lock')).toBeVisible();
  const before = await page.evaluate(() => (window as unknown as W).app.proj && (window as unknown as W).app.proj.id);
  await row.locator('.exb-open').click();
  await expect(page.locator('#authDlg')).toBeVisible();
  // Sign-in is on top of the Examples dialog, not behind it.
  expect(await page.evaluate(() => { const b = document.querySelector('#authDlg [role="dialog"]')!.getBoundingClientRect(); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + 12); return !!hit && !!hit.closest('#authDlg'); })).toBe(true);
  await expect(dlg.locator('#exbAlert')).toHaveText('');
  expect(await page.evaluate(() => (window as unknown as W).app.proj && (window as unknown as W).app.proj.id)).toBe(before);
  await expect(page.locator('#home')).toBeVisible();
  expect(errors).toEqual([]);
});

test('classic look with the switch on: the Examples button opens the dialog, and the start screen has no example cards', async ({ page }) => {
  const errors = await open(page, '/?ui=0', { switches: 'exbrowser=1' });
  await expect(page.locator('#boardHome')).toBeVisible();
  await page.locator('#boardHome [data-board="esp32"]').click();
  await expect(page.locator('#boardGallery')).toHaveCount(0);
  await expect(page.locator('#boardHome [data-blank]')).toBeVisible();
  await page.locator('#boardHome [data-browse]').click();
  const dlg = dlgOf(page);
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('#exbTab-esp32')).toHaveAttribute('aria-selected', 'true');
  await dlg.locator('[data-exb="open"][data-key="blink"]').click();
  await expect(dlg).toBeHidden();
  await expect(page.locator('#boardHome')).toBeHidden();
  await expect.poll(() => page.evaluate(() => String((window as unknown as W).app.proj.example || ''))).toBe('blink');
  await expect(page.locator('#stage')).toBeFocused();   // focus lands in the editor, not on nothing
  // The header button fits the header at every desktop width.
  for (const width of [960, 1100, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const fit = await page.evaluate(() => { const top = document.getElementById('top')!, b = document.getElementById('bExamples')!.getBoundingClientRect(), t = top.getBoundingClientRect();
      return { spill: top.scrollWidth - top.clientWidth, inside: b.width > 0 && b.left >= t.left && b.right <= t.right + 0.5, page: document.documentElement.scrollWidth - window.innerWidth }; });
    expect(fit, 'header at ' + width).toEqual({ spill: 0, inside: true, page: 0 });
  }
  // The header button opens the same dialog; the small list is not used.
  await page.locator('#bExamples').click();
  await expect(dlg).toBeVisible();
  await expect(page.locator('#exList')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await expect(page.locator('#bExamples')).toBeFocused();
  expect(errors).toEqual([]);
});

test('Glass HUD with the switch on: the bar\'s Examples button opens the dialog and a choice brings the workbench forward', async ({ page }) => {
  const errors = await open(page, '/?ui=6#learn', { switches: 'exbrowser=1' });
  await page.locator('#hudExamples').click();
  const dlg = dlgOf(page);
  await expect(dlg).toBeVisible();
  await expect(page.locator('#exbCount')).toHaveText(/ of /);
  // Editor shortcuts do not act while the dialog has the keyboard.
  await page.keyboard.press('Control+k');
  await expect(page.locator('#cmdk')).toBeHidden();
  await dlg.locator('[data-exb="open"][data-key="blink"]').click();
  await expect(dlg).toBeHidden();
  await expect(page.locator('body')).toHaveAttribute('data-hud-mode', 'workbench');
  await expect.poll(() => page.evaluate(() => String((window as unknown as W).app.proj.example || ''))).toBe('blink');
  expect(errors).toEqual([]);
});

test('with both switches off nothing changes: the small list still opens and the dialog is not loaded', async ({ page }) => {
  const errors = await open(page, '/?ui=0', { switches: '', size: { width: 900, height: 800 } });   // the width where the classic header shows the button
  expect(await page.evaluate(() => typeof (window as unknown as W).ExamplesBrowser)).toBe('undefined');
  if (await page.locator('#boardHome').isVisible()) {
    await page.locator('#boardHome [data-board="esp32"]').click();
    await expect(page.locator('#boardGallery')).toBeVisible();
    await page.locator('#boardHome [data-ex="blink"]').first().click();
  }
  await page.locator('#bExamples').click();
  await expect(page.locator('#exList')).toBeVisible();
  await expect(page.locator('#exBrowser')).toHaveCount(0);
  expect(errors).toEqual([]);
});

for (const theme of ['light', 'dark']) {
  for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    test(`${theme} at ${size.width}: readable, nothing spills sideways, and it passes the accessibility checks`, async ({ page }) => {
      const errors = await open(page, '/?ui=6', { size, theme });
      await openFromHome(page);
      const dlg = dlgOf(page);
      await expect(dlg).toHaveAttribute('data-tone', theme);
      await expect(dlg.locator('#exbRows tr').first().locator('.exb-well svg')).toBeVisible();
      const m = await page.evaluate(() => {
        const q = (s: string) => document.querySelector(s) as HTMLElement;
        const box = q('#exBrowser .exb-box').getBoundingClientRect(), sc = q('#exbScroll');
        const tr = q('#exbRows tr'), cells = Array.from(tr.children).map((c) => c.getBoundingClientRect());
        return { box: [box.left, box.top, box.width, box.height], spill: sc.scrollWidth - sc.clientWidth, well: q('#exbRows .exb-well').getBoundingClientRect().height,
          search: q('#exbSearch').getBoundingClientRect().height, searchFont: getComputedStyle(q('#exbSearch')).fontSize,
          level: q('#exbLevels button').getBoundingClientRect().height, stacked: cells[1].top >= cells[0].bottom - 1, levelRow: getComputedStyle(tr.children[2]).display,
          small: Array.from(document.querySelectorAll('#exBrowser *')).filter((n) => n.childNodes.length && Array.from(n.childNodes).some((c) => c.nodeType === 3 && c.textContent!.trim()) && !n.closest('svg') && parseFloat(getComputedStyle(n).fontSize) < 12).length };
      });
      expect(m.spill).toBeLessThanOrEqual(0);
      expect(m.small).toBe(0);
      expect(m.search).toBeGreaterThanOrEqual(44);
      if (size.width < 720) {
        expect(m.box).toEqual([0, 0, size.width, size.height]);
        expect(m.well).toBe(190);
        expect(m.stacked).toBe(true);
        expect(m.levelRow).toBe('flex');
        expect(m.level).toBeGreaterThanOrEqual(44);
        expect(m.searchFont).toBe('16px');
      } else {
        expect(m.well).toBe(200);
        expect(m.stacked).toBe(false);
      }
      await shot(page, `examples-browser-${theme}-${size.width}`);
      const axe = await new AxeBuilder({ page }).include('#exBrowser').analyze();
      expect(axe.violations.map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).join(', '))).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
}

test('Choose your board: a card per board with the home drawing, its runtime and count; the choice shows in the sticky bar', async ({ page }) => {
  const errors = await open(page, '/?ui=6');
  await openFromHome(page);
  const dlg = dlgOf(page);
  await expect(dlg.locator('#exbPick')).toHaveText('Choose your board');
  const list = dlg.getByRole('tablist', { name: 'Example boards' });
  await expect(list.getByRole('tab')).toHaveCount(2);
  for (const [b, title] of [['esp32', 'ESP32 DevKit'], ['pico', 'Raspberry Pi Pico']]) {
    const want = await expected(page, b);
    const card = dlg.locator('#exbTab-' + b);
    await expect(card.locator('strong')).toHaveText(title);
    await expect(card.locator('.exb-card-art svg')).toBeVisible();
    // The drawing is the one the home's board card shows.
    const same = await page.evaluate((id) => {
      const strip = (h: string) => h.replace(/board-preview-\d+-/g, '').replace(/\s+/g, ' ').trim();
      const mine = document.querySelector('#exbTab-' + id + ' .exb-card-art');
      const home = document.querySelector('#home [data-home="board"][data-board="' + id + '"] .home-card-art');
      return !!mine && !!home && strip(mine.innerHTML) === strip(home.innerHTML);
    }, b);
    expect(same).toBe(true);
    await expect(card.locator('.exb-card-meta')).toHaveText(new RegExp('^(Arduino C\\+\\+|Browser JavaScript) · ' + want.length + ' examples$'));
    const box = await card.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(72);
    expect(box!.height).toBeLessThanOrEqual(80);
  }
  await expect(dlg.locator('#exbTab-esp32 .exb-card-meta')).toContainText('Arduino C++');
  await expect(dlg.locator('#exbTab-pico .exb-card-meta')).toContainText('Browser JavaScript');
  // Side by side, and the selected card carries the teal border and fill.
  const a = await dlg.locator('#exbTab-esp32').boundingBox(), c = await dlg.locator('#exbTab-pico').boundingBox();
  expect(Math.abs(a!.y - c!.y)).toBeLessThan(1);
  expect(c!.x).toBeGreaterThan(a!.x + a!.width);
  const look = (id: string) => page.evaluate((i) => { const s = getComputedStyle(document.getElementById('exbTab-' + i)!); return [s.borderTopColor, s.backgroundColor]; }, id);
  expect(await look('esp32')).toEqual(['rgb(13, 125, 138)', 'rgb(223, 237, 235)']);
  expect(await look('pico')).toEqual(['rgb(210, 201, 185)', 'rgb(251, 247, 238)']);
  await dlg.locator('#exbTab-pico').click();
  await expect(dlg.locator('#exbBoard')).toHaveText('Raspberry Pi Pico');
  expect(await look('pico')).toEqual(['rgb(13, 125, 138)', 'rgb(223, 237, 235)']);
  await shot(page, 'examples-browser-cards-1440');

  // Phone: equal-width cards side by side, a smaller drawing, and the count alone.
  await page.setViewportSize({ width: 390, height: 800 });
  const pa = await dlg.locator('#exbTab-esp32').boundingBox(), pc = await dlg.locator('#exbTab-pico').boundingBox();
  expect(Math.abs(pa!.y - pc!.y)).toBeLessThan(1);
  expect(Math.abs(pa!.width - pc!.width)).toBeLessThan(1);
  expect(pa!.height).toBeGreaterThanOrEqual(44);
  expect((await dlg.locator('#exbTab-esp32 .exb-card-art').boundingBox())!.height).toBe(40);
  await expect(dlg.locator('#exbTab-esp32 .exb-card-run')).toBeHidden();
  await expect(dlg.locator('#exbTab-esp32 .exb-n')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(page, 'examples-browser-cards-390');
  expect(errors).toEqual([]);
});
