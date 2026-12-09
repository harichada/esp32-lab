// The Parts library (the panel that adds components) and the Parts list (the dock's bill of materials)
// in classic and Glass HUD. Static files only: /api and the run socket are mocked.
import fs from 'fs';
import path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, devices, type Page, type Route } from '@playwright/test';

const SHOTS = path.resolve(__dirname, '../../../hud-evidence');
type W = { app: any; Parts: any; Bom: any; PartsLibrary: any; GuestParts: any };
const ALLOW = 'esp32,breadboard,led,resistor,pushbutton,potentiometer,buzzer';

async function open(page: Page, url: string, o: { guest?: boolean; size?: { width: number; height: number }; theme?: string } = {}) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    return host === '127.0.0.1' || host === 'localhost' ? route.fallback() : route.abort();
  });
  if (o.guest) await page.route(/127\.0\.0\.1:\d+\/(index\.html)?(\?[^#]*)?$/, async (route: Route) => {
    const res = await route.fetch();
    const html = (await res.text()).replace('<head>', '<head>\n<meta name="cl-auth" content="1">\n<meta name="guestparts" content="' + ALLOW + '">')
      .replace('<script src="js/app.js', '<script src="js/guestparts.js?v=6"></script>\n<script src="js/app.js');
    await route.fulfill({ response: res, body: html });
  });
  await page.route('**/auth/session', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ signed_in: false, providers: { google: true, github: true }, csrf: '', display_name: '' }),
  }));
  await page.route('**/api/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  await page.routeWebSocket(/\/api\//, (ws) => { ws.onMessage(() => {}); });
  if (o.theme) await page.addInitScript((t) => { try { localStorage.setItem('esp32lab.theme', t); } catch (e) { /* ignore */ } }, o.theme);
  if (o.size) await page.setViewportSize(o.size);
  await page.goto(url);
  await expect.poll(() => page.evaluate(() => !!(window as unknown as W).app?.cmd)).toBe(true);
  return errors;
}
async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png') });
}
const openHudLibrary = async (page: Page) => { await page.locator('#hudPartsBtn').click(); await expect(page.locator('#palette')).toBeVisible(); };
const partCount = (page: Page) => page.evaluate(() => (window as unknown as W).app.proj.parts.length);
const openList = (page: Page) => page.evaluate(() => (document.querySelector('#tabs [data-tab=bom]') as HTMLElement).click());

test('library: titled panel, a drawer per category with its count, and a compact row per part', async ({ page }) => {
  const errors = await open(page, '/?ui=6&ex=blink&resume=0#workbench', { size: { width: 1440, height: 900 } });
  await openHudLibrary(page);
  const pal = page.locator('#palette');
  await expect(pal).toHaveClass(/plib/);
  await expect(pal).toHaveAttribute('aria-label', 'Parts library');
  await expect(pal.locator('.panel-h > span')).toHaveText('Parts library');
  await expect(pal.locator('.panel-h .pl-chip')).toBeVisible();
  await expect(pal.getByRole('button', { name: 'Collapse parts library' })).toBeVisible();
  await expect(pal.locator('#palSearch')).toHaveAttribute('placeholder', 'Search parts…');

  const want = await page.evaluate(() => {
    const w = window as unknown as W; const by: Record<string, number> = {};
    for (const d of Object.values(w.Parts.T) as any[]) by[d.cat || 'Misc'] = (by[d.cat || 'Misc'] || 0) + 1;
    return { by, total: Object.keys(w.Parts.T).length };
  });
  await expect(pal.locator('.pitem')).toHaveCount(want.total);
  const heads = await pal.locator('.pcat').evaluateAll((els) => els.map((h) => ({
    tag: h.tagName, cat: (h as HTMLElement).dataset.cat, name: h.querySelector('.pcat-name')!.textContent, n: h.querySelector('.pcat-n')!.textContent,
    exp: h.getAttribute('aria-expanded'), owns: !!document.getElementById(h.getAttribute('aria-controls') || '') && h.nextElementSibling!.id === h.getAttribute('aria-controls'),
    upper: getComputedStyle(h).textTransform, size: getComputedStyle(h).fontSize, weight: getComputedStyle(h).fontWeight,
  })));
  expect(heads.length).toBe(Object.keys(want.by).length);
  for (const h of heads) {
    expect(h.tag).toBe('BUTTON'); expect(h.name).toBe(h.cat); expect(Number(h.n)).toBe(want.by[h.cat!]);
    expect(h.exp).toBe('true'); expect(h.owns).toBe(true); expect(h.upper).toBe('none'); expect(h.size).toBe('13px'); expect(h.weight).toBe('600');
  }
  // Every row: a framed drawing, the name once, and a detail line. No monospace, no truncation.
  await expect.poll(() => pal.locator('.pitem .spec:empty').count(), { timeout: 20000 }).toBe(0);
  const rows = await pal.locator('.pitem').evaluateAll((els) => els.map((el) => {
    const name = el.querySelector('.pitem-name') as HTMLElement, detail = el.querySelector('.pitem-detail') as HTMLElement | null, well = el.querySelector('.spec') as HTMLElement;
    const s = getComputedStyle(name);
    return { type: (el as HTMLElement).dataset.type, name: name.textContent, detail: detail ? detail.textContent : '', drawn: !!well.querySelector('svg'), none: well.textContent,
      hidden: well.getAttribute('aria-hidden'), role: el.getAttribute('role'), tab: el.getAttribute('tabindex'), h: el.getBoundingClientRect().height,
      font: s.fontFamily, fs: s.fontSize, fw: s.fontWeight, wrap: s.whiteSpace, names: el.textContent!.split(name.textContent!).length - 1 };
  }));
  for (const r of rows) {
    expect(r.drawn || r.none === 'No preview', r.type).toBe(true);
    expect(r.detail.length, r.type).toBeGreaterThan(0);
    expect(r.hidden).toBe('true'); expect(r.role).toBe('button'); expect(r.tab).toBe('0');
    expect(r.font).not.toMatch(/mono/i); expect(r.fs).toBe('14px'); expect(r.fw).toBe('600'); expect(r.wrap).toBe('normal');
  }
  expect(rows.filter((r) => !r.drawn).map((r) => r.type)).toEqual([]);
  const res = rows.find((r) => r.type === 'resistor')!;
  expect(res.name).toBe('Resistor'); expect(res.detail).toBe('220 Ω · Axial');
  expect(rows.find((r) => r.type === 'esp32')!.detail).toBe('ESP-WROOM-32');
  // Visible rows are at least 58px high; a board's well is taller than a part's.
  const sizes = await page.evaluate(() => ({
    row: document.querySelector('.pitem[data-type="resistor"]')!.getBoundingClientRect().height,
    well: document.querySelector('.pitem[data-type="resistor"] .spec')!.getBoundingClientRect().height,
    board: document.querySelector('.pitem[data-type="esp32"] .spec')!.getBoundingClientRect().height,
    labels: [...document.querySelectorAll('.pitem .spec .plbl')].filter((n) => getComputedStyle(n).display !== 'none').length,
  }));
  expect(sizes.row).toBeGreaterThanOrEqual(58); expect(sizes.well).toBe(48); expect(sizes.board).toBe(54); expect(sizes.labels).toBe(0);
  await shot(page, 'parts-library-hud-1440');
  const axe = await new AxeBuilder({ page }).include('#palette').analyze();
  expect(axe.violations.map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', '))).toEqual([]);
  expect(errors).toEqual([]);
});

test('library: search covers detail and keywords, reopens a closed drawer, recounts, and has an empty state', async ({ page }) => {
  const errors = await open(page, '/?ui=6&ex=blink&resume=0#workbench', { size: { width: 1440, height: 900 } });
  await openHudLibrary(page);
  const pal = page.locator('#palette'), search = pal.locator('#palSearch');
  const ics = pal.locator('.pcat[data-cat="ICs"]');
  await ics.click();
  await expect(ics).toHaveAttribute('aria-expanded', 'false');
  await expect(pal.locator('.pitem[data-type="ne555"]')).toBeHidden();
  await ics.focus(); await page.keyboard.press('Enter');
  await expect(ics).toHaveAttribute('aria-expanded', 'true');
  await ics.click();
  await search.fill('astable');                       // a keyword, in a drawer that is closed
  await expect(ics).toHaveAttribute('aria-expanded', 'true');
  await expect(pal.locator('.pitem[data-type="ne555"]')).toBeVisible();
  await expect(pal.locator('.pitem:visible')).toHaveCount(1);
  await expect(ics.locator('.pcat-n')).toHaveText('1');
  await expect(pal.locator('.pcat:visible')).toHaveCount(1);
  await search.fill('220 Ω');                         // the detail line
  await expect(pal.locator('.pitem[data-type="resistor"]')).toBeVisible();
  await search.fill('passive');                       // the category
  const passive = await page.evaluate(() => Object.values((window as unknown as W).Parts.T).filter((d: any) => d.cat === 'Passive').length);
  await expect(pal.locator('.pcat[data-cat="Passive"] .pcat-n')).toHaveText(String(passive));
  await search.fill('zzzz-nothing');
  await expect(pal.locator('.pitem:visible')).toHaveCount(0);
  await expect(pal.locator('.pcat:visible')).toHaveCount(0);
  await expect(pal.locator('.pal-empty')).toBeVisible();
  await expect(pal.locator('.pal-empty strong')).toHaveText('No matching parts');
  await expect(pal.locator('.pal-empty span')).toHaveText('Try another search or category.');
  await search.fill('');
  await expect(pal.locator('.pal-empty')).toBeHidden();
  await expect(ics.locator('.pcat-n')).not.toHaveText('1');
  expect(errors).toEqual([]);
});

test('library: a part is added by click, by keyboard and by drag; hover and focus show the add badge', async ({ page }) => {
  const errors = await open(page, '/?ui=6&ex=blank&resume=0#workbench', { size: { width: 1440, height: 900 } });
  await openHudLibrary(page);
  const row = page.locator('.pitem[data-type="resistor"]'), badge = row.locator('.pitem-add');
  await row.scrollIntoViewIfNeeded();
  await expect(badge).toHaveCSS('opacity', '0');
  await expect(row).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
  await expect(row).toHaveCSS('cursor', 'grab');
  await row.hover();
  await expect(badge).toHaveCSS('opacity', '1');
  await expect(badge).toHaveText('+');
  await expect(row).not.toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
  let n = await partCount(page);
  await row.click();
  await expect.poll(() => partCount(page)).toBe(n + 1);
  n += 1;
  await row.focus();
  await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');     // focus by keyboard, so the ring and badge show
  await expect(row).toBeFocused();
  await expect(badge).toHaveCSS('opacity', '1');
  await page.keyboard.press('Enter');
  await expect.poll(() => partCount(page)).toBe(n + 1);
  await page.keyboard.press(' ');
  await expect.poll(() => partCount(page)).toBe(n + 2);
  n += 2;
  // Drag: the row carries its part type, as the canvas expects.
  const carried = await row.evaluate((el) => { const dt = new DataTransfer(); el.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true, cancelable: true })); return dt.getData('text/x-part'); });
  expect(carried).toBe('resistor');
  await row.dragTo(page.locator('#stage'), { targetPosition: { x: 900, y: 420 } });
  await expect.poll(() => partCount(page)).toBe(n + 1);
  expect(errors).toEqual([]);
});

test('library: a guest-locked part shows a lock badge, no add badge, and opens sign-in on click and on drag', async ({ page }) => {
  const errors = await open(page, '/?ui=6&ex=blink&resume=0#workbench', { guest: true, size: { width: 1440, height: 900 } });
  await openHudLibrary(page);
  const locked = page.locator('.pitem[data-type="servo"]'), free = page.locator('.pitem[data-type="led"]');
  await expect(locked).toHaveClass(/pitem-locked/);
  await expect(free).not.toHaveClass(/pitem-locked/);
  await expect(free).toHaveAttribute('role', 'button');
  await locked.scrollIntoViewIfNeeded();
  await expect(locked.locator('.pitem-lock svg')).toBeVisible();
  const sentence = await page.evaluate(() => (window as unknown as W).GuestParts.SENTENCE);
  expect(sentence).toBe('Sign in free to use this part');
  await expect(locked).toHaveAccessibleName(new RegExp(sentence));
  const text = locked.locator('.pitem-lock span');
  expect((await text.boundingBox())!.width).toBeLessThanOrEqual(1);       // read by screen readers, not shown
  await locked.hover();
  await expect(locked.locator('.pitem-add')).toBeHidden();
  // The lock sits on the corner of the well.
  const at = await locked.evaluate((el) => { const w = el.querySelector('.spec')!.getBoundingClientRect(), k = el.querySelector('.pitem-lock')!.getBoundingClientRect(); return { dx: w.right - k.right, dy: k.top - w.top }; });
  expect(Math.abs(at.dx)).toBeLessThanOrEqual(4); expect(Math.abs(at.dy)).toBeLessThanOrEqual(4);
  const n = await partCount(page);
  await shot(page, 'parts-library-guest');
  await locked.click({ force: true });        // the row is aria-disabled, which Playwright would otherwise wait out
  await expect(page.locator('#authDlg')).toBeVisible();
  // A drag is refused the same way: nothing is carried to the canvas.
  const dragged = await locked.evaluate((el) => { const dt = new DataTransfer(); const ev = new DragEvent('dragstart', { dataTransfer: dt, bubbles: true, cancelable: true }); el.dispatchEvent(ev); return [ev.defaultPrevented, dt.getData('text/x-part')]; });
  expect(dragged).toEqual([true, '']);
  expect(await partCount(page)).toBe(n);
  expect(errors).toEqual([]);
});

for (const theme of ['light', 'dark']) {
  test(`classic, ${theme}: both surfaces use the warm tokens of the editor's theme and pass axe`, async ({ page }) => {
    const errors = await open(page, '/?ui=0&ex=blink&resume=0', { size: { width: 1280, height: 800 }, theme });
    const pal = page.locator('#palette');
    await expect(pal).toHaveClass(/plib/);
    await expect(pal).toBeVisible();
    await expect(pal).toHaveCSS('background-color', theme === 'dark' ? 'rgb(32, 39, 35)' : 'rgb(241, 234, 220)');
    await expect(pal).toHaveCSS('border-top-left-radius', '12px');
    await expect(pal.locator('.pl-chip')).toHaveCSS('color', theme === 'dark' ? 'rgb(111, 199, 208)' : 'rgb(13, 125, 138)');
    await expect.poll(() => pal.locator('.pitem .spec:empty').count(), { timeout: 20000 }).toBe(0);
    await openList(page);
    await expect(page.locator('#bomView table')).toBeVisible();
    await expect(page.locator('#tab-bom')).toHaveCSS('background-color', theme === 'dark' ? 'rgb(32, 39, 35)' : 'rgb(241, 234, 220)');
    await page.locator('#palette .pitem[data-type="resistor"]').focus();
    await shot(page, 'parts-classic-' + theme);
    const axe = await new AxeBuilder({ page }).include('#palette').include('#tab-bom').analyze();
    expect(axe.violations.map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', '))).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('parts list: a real table with caption and headings, a well per row, the model in the note, and quiet Amazon links', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const errors = await open(page, '/?ui=6&ex=blink&resume=0#workbench', { size: { width: 1440, height: 900 } });
  await openList(page);
  const view = page.locator('#bomView');
  const want = await page.evaluate(() => { const w = window as unknown as W; const L = w.Bom.list(w.app.proj); return { name: w.app.proj.name, rows: L.map((e: any) => ({ key: e.key, qty: e.qty, url: e.url, t: w.Bom.split(e.name, e.note) })), n: w.Bom.componentCount(L), text: w.Bom.text(w.app.proj) }; });
  await expect(view.getByRole('heading', { level: 2 })).toHaveText(want.name);
  await expect(view.locator('.bomx-sum')).toHaveText(`${want.n} components · ${want.rows.length} line items`);
  await expect(view.locator('table caption')).toHaveText('Parts list for ' + want.name);
  await expect(view.getByRole('table', { name: 'Parts list for ' + want.name })).toBeVisible();
  await expect(view.getByRole('columnheader')).toHaveText(['Component', 'Qty', /Source/]);
  await expect(view.locator('tbody tr')).toHaveCount(want.rows.length);
  for (const r of want.rows) {
    const tr = view.locator(`tr[data-key="${r.key}"]`);
    await expect(tr.locator('.bomx-n')).toHaveText(r.t.name);
    if (r.t.note) await expect(tr.locator('small')).toHaveText(r.t.note); else await expect(tr.locator('small')).toHaveCount(0);
    await expect(tr.locator('.bomx-num')).toHaveText(String(r.qty));
    await expect(tr.locator('.spec svg')).toBeVisible();
    await expect(tr.locator('.spec')).toHaveAttribute('aria-hidden', 'true');
    const link = tr.getByRole('link', { name: `Find ${r.t.name} on Amazon (opens in a new tab)` });
    await expect(link).toHaveText('Amazon');
    await expect(link).toHaveAttribute('href', r.url);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(link).toHaveCSS('border-top-width', '0px');
    await expect(link.locator('svg')).toBeVisible();
  }
  const esp = view.locator('tr[data-key="esp32"]');
  await expect(esp.locator('.bomx-n')).toHaveText('ESP32 dev board');
  await expect(esp.locator('small')).toHaveText('DevKitC / DevKit V1, WROOM-32 · with USB cable');
  const look = await page.evaluate(() => {
    const q = (s: string) => getComputedStyle(document.querySelector('#bomView ' + s)!);
    const well = document.querySelector('#bomView tbody .spec')!.getBoundingClientRect();
    return { qty: [q('td.bomx-num').textAlign, q('td.bomx-num').fontVariantNumeric, q('td.bomx-num').fontFamily], src: q('td.bomx-src').textAlign, well: [well.width, well.height],
      name: q('.bomx-n').fontFamily, max: document.getElementById('bomView')!.getBoundingClientRect().width / parseFloat(getComputedStyle(document.documentElement).fontSize) };
  });
  expect(look.qty[0]).toBe('right'); expect(look.qty[1]).toContain('tabular-nums'); expect(look.qty[2]).not.toMatch(/mono/i);
  expect(look.src).toBe('right'); expect(look.well).toEqual([48, 36]); expect(look.name).not.toMatch(/mono/i); expect(look.max).toBeLessThanOrEqual(62.01);
  await expect(view.locator('.bomx-foot')).toHaveText('Amazon links open matching searches. Check the pinout and 3.3 V logic compatibility before buying. Virtual supplies, meters and probes are not listed.');
  await shot(page, 'parts-list-hud-1440');

  // Copy: the same text as before, and the button says so for a moment.
  const copy = view.getByRole('button', { name: 'Copy list' });
  await expect(copy.locator('svg')).toBeVisible();
  await copy.click();
  await expect(view.locator('#bBomCopy')).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(want.text);
  await expect(view.locator('#bBomCopy')).toHaveText('Copy list', { timeout: 4000 });
  await expect(view.locator('.bomx-manual')).toBeHidden();
  // Clipboard refused: the text appears in a labelled read-only box, selected.
  await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('blocked')) } });  (document as any).execCommand = () => false; });
  await copy.click();
  const box = view.getByLabel('Copy the selected list manually:');
  await expect(box).toBeVisible();
  await expect(box).toHaveValue(want.text);
  await expect(box).toHaveAttribute('readonly', '');
  await expect(box).toBeFocused();
  expect(await box.evaluate((t: HTMLTextAreaElement) => t.selectionEnd - t.selectionStart)).toBe(want.text.length);
  // Where there is no clipboard API at all (plain http) the older copy command is used, and it says Copied.
  await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }); (document as any).execCommand = () => true; });
  await copy.click();
  await expect(view.locator('#bBomCopy')).toHaveText('Copied');
  await expect(view.locator('.bomx-said')).toHaveText('Copied');
  await expect(view.locator('.bomx-manual')).toBeHidden();
  const axe = await new AxeBuilder({ page }).include('#tab-bom').analyze();
  expect(axe.violations.map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', '))).toEqual([]);
  expect(errors).toEqual([]);
});

test('parts list: it adapts to its own width, not the window, and an empty circuit gets the empty state', async ({ page }) => {
  const errors = await open(page, '/?ui=6&ex=blink&resume=0#workbench', { size: { width: 1440, height: 900 } });
  await openList(page);
  const view = page.locator('#bomView');
  const set = (px: number) => page.evaluate((w) => { document.getElementById('bomView')!.style.width = w + 'px'; }, px);
  await set(520);
  await expect.poll(async () => (await view.locator('tbody .spec').first().boundingBox())!.width).toBe(36);
  expect((await view.locator('tbody a').first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(view.locator('th .bomx-full')).toBeVisible();
  await set(330);
  await expect(view.locator('th .bomx-short')).toBeVisible();
  await expect(view.locator('th .bomx-short')).toHaveText('Amazon');
  await expect(view.locator('th .bomx-full')).toBeHidden();
  await expect(view.locator('tbody a .bomx-word').first()).toBeHidden();
  await expect(view.locator('tbody a svg').first()).toBeVisible();
  const link = (await view.locator('tbody a').first().boundingBox())!;
  expect(link.width).toBeGreaterThanOrEqual(44); expect(link.height).toBeGreaterThanOrEqual(44);
  await expect(view.locator('tbody a').first()).toHaveAccessibleName(/^Find .+ on Amazon \(opens in a new tab\)$/);
  expect(await view.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await shot(page, 'parts-list-narrow');
  await set(900);
  await page.evaluate(() => { const w = window as unknown as W; w.Bom.render(document.getElementById('bomView'), { name: 'Empty bench', parts: [], wires: [] }); });
  await expect(view.locator('table')).toHaveCount(0);
  await expect(view.locator('.bomx-empty strong')).toHaveText('No physical parts yet');
  await expect(view.locator('.bomx-empty span')).toHaveText('Add a component from the Parts library to start this list.');
  await expect(view.locator('.bomx-empty svg')).toBeVisible();
  await expect(view.locator('.bomx-sum')).toHaveText('0 components · 0 line items');
  expect(errors).toEqual([]);
});

test('the older looks keep their own parts panel and list', async ({ page }) => {
  const errors = await open(page, '/?ui=2&ex=blink&resume=0', { size: { width: 1440, height: 900 } });
  await expect(page.locator('#palette')).not.toHaveClass(/plib/);
  await expect(page.locator('.pitem .spec')).toHaveCount(0);
  await page.evaluate(() => { const w = window as unknown as W; w.Bom.render(document.getElementById('bomView'), w.app.proj); });
  await expect(page.locator('#bomView .bom-row').first()).toBeAttached();
  await expect(page.locator('#bomView table')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test.describe('phone', () => {
  const { defaultBrowserType: _skip, ...pixel } = devices['Pixel 5'];
  void _skip;
  test.use(pixel);
  test('the carousel sheet stays: upright cards, one "Tap to add" cue, chips at least 44px with the chosen one in soft teal', async ({ page }) => {
    const errors = await open(page, '/?ui=6&ex=blink&resume=0#workbench');
    await page.getByRole('button', { name: 'Parts', exact: true }).click();
    await expect(page.locator('#mTrack .pitem.m-focus')).toHaveCount(1);
    const state = await page.evaluate(() => {
      const items = [...document.querySelectorAll('#mTrack .pitem')].filter((x) => (x as HTMLElement).offsetParent !== null) as HTMLElement[];
      const cue = items.filter((x) => getComputedStyle(x, '::after').content.includes('Tap to add'));
      const chips = [...document.querySelectorAll('#palette .m-chip')] as HTMLElement[];
      const on = getComputedStyle(document.querySelector('#palette .m-chip.on')!);
      return { tilted: items.filter((x) => x.style.transform || getComputedStyle(x).transform !== 'none').length, dim: items.filter((x) => getComputedStyle(x).opacity !== '1').length,
        cues: cue.length, cueText: cue[0] ? getComputedStyle(cue[0], '::after').content : '', chipMin: Math.min(...chips.map((c) => c.getBoundingClientRect().height)), on: [on.backgroundColor, on.color],
        nameCase: getComputedStyle(items[0].querySelector('.pitem-name')!).textTransform, nameFont: getComputedStyle(items[0].querySelector('.pitem-name')!).fontFamily };
    });
    expect(state.tilted).toBe(0); expect(state.dim).toBe(0); expect(state.cues).toBe(1); expect(state.cueText).toBe('"Tap to add"');
    expect(state.chipMin).toBeGreaterThanOrEqual(44); expect(state.on).toEqual(['rgb(36, 64, 63)', 'rgb(138, 214, 222)']);
    expect(state.nameCase).toBe('none'); expect(state.nameFont).not.toMatch(/mono/i);
    await shot(page, 'parts-library-phone');
    const n = await partCount(page);
    const picked = await page.locator('#mTrack .pitem.m-focus .pitem-name').textContent();
    // No card is taller than its frame, whatever its name.
    expect(await page.evaluate(() => [...document.querySelectorAll('#mTrack .pitem')].filter((x) => !x.classList.contains('m-focus') && x.scrollHeight > x.clientHeight + 1).map((x) => (x as HTMLElement).dataset.type))).toEqual([]);   // the focused card's cue hangs below it on purpose
    await page.evaluate(() => { const w = window as unknown as W & { said: string[] }; w.said = []; const t = w.app.cmd.toast; w.app.cmd.toast = (m: string, e?: boolean) => { w.said.push(m); return t(m, e); }; });
    await page.locator('#mTrack .pitem.m-focus').click();
    await expect.poll(() => partCount(page)).toBe(n + 1);
    expect(await page.evaluate(() => (window as unknown as { said: string[] }).said)).toContain('Added ' + picked + ' · drag to place');
    expect(errors).toEqual([]);
  });
});
