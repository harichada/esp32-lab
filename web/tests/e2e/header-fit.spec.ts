// Permanent header-fit spec. Serves web/ from the config's webServer and
// never calls githack or the live site: /api/* and the run WebSocket are mocked.
//
// Zoom:
// - 100%: the matrix width and height are the CSS viewport. deviceScaleFactor is 1.
// - 125%: equivalent viewport scaling, not CSS zoom. A W×H window at 125% lays
//   out in round(W/1.25) × round(H/1.25) CSS pixels, and deviceScaleFactor is
//   1.25 so device pixels match that window. CSS zoom on the root is not used:
//   Chrome multiplies getBoundingClientRect by zoom and leaves
//   documentElement.clientWidth alone, so pastClient would fail a header that fits.
// - dsf 1.5: the same CSS viewports again (and the 125% viewports again) with
//   deviceScaleFactor 1.5. That is Lab Consumer's Linux Chrome, which captured
//   a 1280×800 window as 1920×1200.
//
// Scrollbars: overlay (headless Chrome, gutter 0), classic 15px, and classic 17px.
// Classic is a headed Chrome with --disable-features=OverlayScrollbar, plus
// html{overflow-y:scroll} and ::-webkit-scrollbar{width}. The reserved gutter
// is not always the requested width, so the spec tries that width and the
// neighbouring pixel until documentElement.clientWidth is exactly 15px or 17px
// under innerWidth.
// pastClient uses documentElement.clientWidth, not innerWidth.
//
// The pill shows a short word that has to read in full: Idle, Building…, Queued.
// When the bar runs out of room the word shortens (Build, Wait, Run) and then
// becomes the status dot, whose accessible name is still that word. The
// building sentence and the longest queued sentence are the phase detail.
// They must match #stLive and the status title. The queued sentence is the
// longest one the page can show for a queued compile.
//
// The project title is never hidden. It may ellipsize, stays at least 12ch
// wide (or the full name, when that is shorter), and its aria-label and title
// are the full name. Its own ellipsis is not a clip. An ancestor that cuts it
// off still fails the case. No crumb-hide, and it is not display:none or
// visibility:hidden. When the text is cut off, text-overflow is ellipsis.
//
// getByLabel('Examples') matches one control: the header button on the
// desktop, the More-sheet select on a phone.
//
// At 375 and 390 the long phone title ellipsizes and its right edge stays at
// or left of the 2D button.
import { chromium, test, expect, type Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { inherited } from './inherited';

// Finds Chrome in standard locations so tests work when Chrome is not on PATH
// under the playwright channel name (e.g. in WSL2 with a user install).
function findChrome(): string | undefined {
  const candidates = [
    process.env.CHROME_PATH,
    '/opt/google/chrome/chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/home/nvidia/.local/bin/google-chrome',
  ].filter(Boolean) as string[];
  for (const p of candidates) {
    try { fs.accessSync(p, fs.constants.X_OK); return p; } catch {}
  }
  return undefined;
}
function launchChrome(opts: { headless: boolean; args?: string[] } = { headless: true }) {
  const exe = findChrome();
  return exe
    ? chromium.launch({ executablePath: exe, headless: opts.headless, args: opts.args })
    : chromium.launch({ channel: 'chrome',   headless: opts.headless, args: opts.args });
}

const BUILDING = 'Building your code… the first build takes longer.';
const QUEUED = 'Preparing network stack (first run after restart), about 40 s…';
const LONG_TITLE = 'Blink (real firmware) (copy 17)';
const DEFAULT_TITLE = 'Blink (real firmware)';
const PHONE_TITLE = 'My Weather Station With Soil Sensor (copy)';

const WIDTHS = [821, 850, 900, 940, 950, 1280];
const PHONE_WIDTHS = [390, 375];
const HEIGHTS = [780, 900];
const STATES = ['idle', 'building', 'queued'] as const;
const BARS = [
  { id: 'overlay', px: 0 },
  { id: 'classic15', px: 15 },
  { id: 'classic17', px: 17 },
] as const;
// zoom 1 keeps the matrix size. zoom 1.25 shrinks the CSS viewport.
// dsf 1.5 is applied to both zooms.
const SCALES = [
  { id: 'z100', zoom: 1, dsf: 1 },
  { id: 'z125', zoom: 1.25, dsf: 1.25 },
  { id: 'z100-dsf15', zoom: 1, dsf: 1.5 },
  { id: 'z125-dsf15', zoom: 1.25, dsf: 1.5 },
] as const;

type State = (typeof STATES)[number];
type Scale = (typeof SCALES)[number];

const shots = path.resolve(__dirname, '../../../test-results');

function pill(state: State) {
  if (state === 'building') return 'Building…';
  if (state === 'queued') return 'Queued';
  return 'Idle';
}
function shortStatus(word: string) {
  if (word === 'Building…') return 'Build';
  if (word === 'Queued') return 'Wait';
  if (word === 'Running') return 'Run';
  return word;
}
function sentence(state: State) {
  if (state === 'building') return BUILDING;
  if (state === 'queued') return QUEUED;
  return 'Idle';
}
function layoutOf(width: number, height: number, zoom: number) {
  if (zoom === 1) return { width, height };
  return { width: Math.round(width / zoom), height: Math.round(height / zoom) };
}

async function install(page: Page) {
  await page.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    if (host === '127.0.0.1' || host === 'localhost') return route.fallback();
    return route.abort();
  });
  await page.route('**/api/**', (route) => {
    const url = route.request().url();
    if (url.includes('/api/health')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    }
    if (url.includes('/api/compile/progress')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"active":false}' });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
  });
  await page.routeWebSocket(/\/api\//, (ws) => {
    ws.onMessage(() => {});
  });
  await page.addInitScript(() => {
    function measureHeader() {
      const client = document.documentElement.clientWidth;
      const nodes = [
        ...document.querySelectorAll('header#top button, header#top select, header#top a, header#top label.btn'),
        document.querySelector('#status'),
        document.querySelector('#stText'),
        document.querySelector('#projTitle'),
        document.querySelector('header#top .crumb'),
        document.querySelector('#connDot'),
      ];
      const seen = new Set();
      const bad = [];
      for (const el of nodes) {
        if (!el || seen.has(el)) continue;
        seen.add(el);
        const cs = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
        if (rect.width < 1 || rect.height < 1) continue;
        const pastClient = rect.left < -0.5 || rect.right > client + 0.5;
        let clippedByAncestor = false;
        let clipOf = '';
        for (let a = el.parentElement; a; a = a.parentElement) {
          const acs = getComputedStyle(a);
          const ox = acs.overflowX;
          if (ox === 'hidden' || ox === 'auto' || ox === 'scroll' || ox === 'clip') {
            const ar = a.getBoundingClientRect();
            const edge = ar.left + a.clientWidth + (parseFloat(acs.borderRightWidth) || 0);
            if (rect.right > edge + 0.5) {
              clippedByAncestor = true;
              clipOf = (a.id || a.tagName) + ' edge ' + edge.toFixed(1);
              break;
            }
          }
        }
        const overflowHidden = cs.overflowX === 'hidden' || cs.overflow === 'hidden';
        const ellipsis = cs.textOverflow === 'ellipsis' && overflowHidden;
        // The project title is allowed to ellipsize. Every other control is not.
        const truncated = el.id === 'projTitle' ? false : (el.scrollWidth > el.clientWidth + 0.5 || ellipsis);
        if (pastClient || clippedByAncestor || truncated) {
          bad.push({
            name: el.id || el.getAttribute('aria-label') || el.className || el.tagName,
            pastClient,
            clippedByAncestor,
            clipOf,
            truncated,
            ellipsis,
            left: +rect.left.toFixed(1),
            right: +rect.right.toFixed(1),
            sw: el.scrollWidth,
            cw: el.clientWidth,
            text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80),
          });
        }
      }
      const st = document.getElementById('stText');
      const live = document.getElementById('stLive');
      const status = document.getElementById('status');
      return {
        client,
        inner: window.innerWidth,
        stText: st ? st.textContent : '',
        live: live ? live.textContent : '',
        title: status ? status.getAttribute('title') || '' : '',
        bad,
      };
    }
    window.measureHeader = measureHeader;
  });
}

async function ready(page: Page) {
  await page.goto('/?ex=blink');
  await expect(page.locator('#stText')).toHaveText('Idle');
  await expect(page.locator('#projTitle')).toHaveText(DEFAULT_TITLE);
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { app?: { setCompilePhase?: unknown } }).app?.setCompilePhase)).toBe(true);
}

async function scrollbar(page: Page, px: number) {
  if (!px) {
    await page.evaluate(() => {
      const prev = document.getElementById('classic-scrollbar');
      if (prev) prev.remove();
    });
    await expect.poll(() => page.evaluate(() => window.innerWidth - document.documentElement.clientWidth)).toBe(0);
    return;
  }
  const got = await page.evaluate((target) => {
    let style = document.getElementById('classic-scrollbar') as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement('style');
      style.id = 'classic-scrollbar';
      document.documentElement.appendChild(style);
    }
    for (const width of [target, target + 1, target - 1, target + 2]) {
      style.textContent = 'html{overflow-y:scroll}::-webkit-scrollbar{width:' + width + 'px}';
      const gutter = window.innerWidth - document.documentElement.clientWidth;
      if (gutter === target) return gutter;
    }
    return window.innerWidth - document.documentElement.clientWidth;
  }, px);
  expect(got, 'classic scrollbar gutter').toBe(px);
}

async function viewport(page: Page, width: number, height: number, zoom: number) {
  const box = layoutOf(width, height, zoom);
  await page.setViewportSize(box);
  const phone = box.width <= 820;
  await expect.poll(() => page.evaluate((want) => document.body.classList.contains('m') === want, phone)).toBe(true);
  await expect.poll(() => page.evaluate(() => document.documentElement.clientWidth)).toBeGreaterThan(0);
}

async function applyState(page: Page, state: State, title: string) {
  await page.evaluate(({ state, sentence, title }) => {
    const app = (window as unknown as { app: { proj?: { name: string }; setCompilePhase: (p: string, d?: string) => void; syncHeaderFit?: () => void; setProjectTitle?: (name: string) => void } }).app;
    if (app.proj) app.proj.name = title;
    if (app.setProjectTitle) app.setProjectTitle(title);
    if (state === 'queued') app.setCompilePhase('queued', sentence);
    else app.setCompilePhase(state);
    if (app.syncHeaderFit) app.syncHeaderFit();
  }, { state, sentence: sentence(state), title });
  const word = pill(state);
  await expect.poll(async () => {
    const shown = await page.locator('#stText').textContent();
    return shown === word || shown === shortStatus(word);
  }).toBe(true);
  await expect(page.locator('#stLive')).toHaveText(sentence(state));
  await expect(page.locator('#status')).toHaveAttribute('title', sentence(state));
}

type Report = {
  client: number;
  inner: number;
  stText: string;
  live: string;
  title: string;
  bad: Array<Record<string, unknown>>;
  titleFit: {
    hidden: boolean; wide: boolean; named: boolean; width: number; need: number;
    aria: string; titleAttr: string; crumbHide: boolean; cut: boolean; ellipsis: boolean;
  };
  pillLabel: string;
  statusLabel: string;
};

async function check(page: Page, id: string, state: State, name: string, failures: string[]) {
  const report = await page.evaluate((name) => {
    const base = (window as unknown as { measureHeader: () => Report }).measureHeader();
    const el = document.getElementById('projTitle');
    const st = document.getElementById('status');
    const pillEl = document.getElementById('stText');
    const fit = { hidden: true, wide: false, named: false, width: 0, need: 0, aria: '', titleAttr: '', crumbHide: false, cut: false, ellipsis: false };
    if (el) {
      const cs = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const crumb = el.closest('.crumb');
      fit.hidden = cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0 || rect.width < 1 || rect.height < 1;
      fit.crumbHide = el.classList.contains('crumb-hide') || !!(crumb && crumb.classList.contains('crumb-hide'));
      fit.aria = el.getAttribute('aria-label') || '';
      fit.titleAttr = el.getAttribute('title') || '';
      fit.named = fit.aria === name && fit.titleAttr === name;
      fit.cut = el.scrollWidth > el.clientWidth + 0.5;
      fit.ellipsis = cs.textOverflow === 'ellipsis' && (cs.overflowX === 'hidden' || cs.overflow === 'hidden');
      const probe = document.createElement('span');
      probe.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap';
      probe.style.font = cs.font;
      probe.style.letterSpacing = 'normal';
      probe.style.textTransform = 'none';
      probe.textContent = '000000000000';
      document.body.appendChild(probe);
      const ch12 = probe.getBoundingClientRect().width;
      probe.style.letterSpacing = cs.letterSpacing;
      probe.style.textTransform = cs.textTransform;
      probe.textContent = name;
      const full = probe.getBoundingClientRect().width;
      probe.remove();
      fit.need = Math.min(ch12, full);
      fit.width = rect.width;
      fit.wide = rect.width + 1 >= fit.need;
    }
    return Object.assign(base, {
      titleFit: fit,
      pillLabel: pillEl ? pillEl.getAttribute('aria-label') || '' : '',
      statusLabel: st ? st.getAttribute('aria-label') || '' : '',
    });
  }, name);
  const reasons: string[] = [];
  const word = pill(state);
  const mid = shortStatus(word);
  if (report.stText !== word && report.stText !== mid) reasons.push('stText ' + JSON.stringify(report.stText) + ' != ' + JSON.stringify(word));
  if (report.stText !== word && report.pillLabel !== word && report.statusLabel !== word) reasons.push('status name ' + JSON.stringify(report.pillLabel) + ' ' + JSON.stringify(report.statusLabel));
  if (report.live !== sentence(state)) reasons.push('live ' + JSON.stringify(report.live));
  if (report.title !== sentence(state)) reasons.push('title ' + JSON.stringify(report.title));
  if (report.titleFit.hidden) reasons.push('project title hidden');
  if (report.titleFit.crumbHide) reasons.push('project title has crumb-hide');
  if (!report.titleFit.wide) reasons.push('project title width ' + report.titleFit.width + ' needs ' + report.titleFit.need);
  if (!report.titleFit.named) reasons.push('project title aria ' + JSON.stringify(report.titleFit.aria) + ' title ' + JSON.stringify(report.titleFit.titleAttr));
  if (report.titleFit.cut && !report.titleFit.ellipsis) reasons.push('project title cut off without ellipsis');
  for (const item of report.bad) {
    const flags = [
      item.pastClient ? 'pastClient' : '',
      item.clippedByAncestor ? 'clippedByAncestor' : '',
      item.truncated ? 'truncated' : '',
    ].filter(Boolean).join('+');
    reasons.push(flags + ' ' + item.name + ' ' + JSON.stringify(item));
  }
  if (!reasons.length) return true;
  fs.mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: path.join(shots, id + '.png') });
  failures.push(id + ' client ' + report.client + ' inner ' + report.inner + '\n  ' + reasons.join('\n  '));
  return false;
}

async function checkExamples(page: Page, id: string, failures: string[]) {
  const reasons: string[] = [];
  const btn = page.getByRole('button', { name: /Examples/ });
  try {
    await page.keyboard.press('Escape');
    await expect(btn).toBeVisible();
    await expect(btn).toBeEnabled();
    await expect(btn).toHaveAccessibleName(/Examples/);
    const box = await btn.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const client = document.documentElement.clientWidth;
      const past = rect.left < -0.5 || rect.right > client + 0.5 || rect.top < -0.5 || rect.bottom > window.innerHeight + 0.5;
      let clipped = false;
      let clipOf = '';
      for (let a = el.parentElement; a; a = a.parentElement) {
        const acs = getComputedStyle(a);
        const ox = acs.overflowX;
        const oy = acs.overflowY;
        const clips = (v: string) => v === 'hidden' || v === 'auto' || v === 'scroll' || v === 'clip';
        if (clips(ox) || clips(oy)) {
          const ar = a.getBoundingClientRect();
          const edgeR = ar.left + a.clientWidth + (parseFloat(acs.borderRightWidth) || 0);
          const edgeB = ar.top + a.clientHeight + (parseFloat(acs.borderBottomWidth) || 0);
          if (rect.right > edgeR + 0.5 || rect.left < ar.left - 0.5 || rect.bottom > edgeB + 0.5 || rect.top < ar.top - 0.5) {
            clipped = true;
            clipOf = a.id || a.tagName;
            break;
          }
        }
      }
      return { past, clipped, clipOf, label: el.getAttribute('aria-label') || '', title: el.getAttribute('title') || '' };
    });
    if (box.past) reasons.push('Examples past the viewport');
    if (box.clipped) reasons.push('Examples clipped by ' + box.clipOf);
    if (!/Examples/.test(box.label)) reasons.push('Examples aria-label ' + JSON.stringify(box.label));
    if (!box.title) reasons.push('Examples has no title');
    const list = page.getByRole('listbox', { name: 'Example list' });
    await btn.click();
    await expect(list).toBeVisible();
    await expect(list.getByRole('option').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(list).toBeHidden();
    await btn.focus();
    await page.keyboard.press('Enter');
    await expect(list).toBeVisible();
    await expect(list.getByRole('option').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(list).toBeHidden();
  } catch (err) {
    reasons.push(err instanceof Error ? err.message.split('\n')[0] : String(err));
  }
  if (!reasons.length) return true;
  fs.mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: path.join(shots, id + '.png') });
  failures.push(id + '\n  ' + reasons.join('\n  '));
  return false;
}

async function checkExampleLabel(page: Page, id: string, failures: string[]) {
  const count = await page.getByLabel('Examples').count();
  if (count === 1) return true;
  fs.mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: path.join(shots, id + '.png') });
  const names = await page.getByLabel('Examples').evaluateAll((els) => els.map((el) => el.id || el.getAttribute('aria-label') || el.tagName));
  failures.push(id + ' getByLabel(Examples) count ' + count + ' ' + JSON.stringify(names));
  return false;
}

async function checkPhoneTitle(page: Page, id: string, failures: string[]) {
  const box = await page.evaluate(() => {
    const title = document.getElementById('projTitle');
    const btn = document.getElementById('bForce2d');
    if (!title || !btn) return { missing: true, overlaps: [] as string[], titleRight: 0, btnLeft: 0, hidden: true, ellipsis: false, cut: false };
    const tr = title.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    const cs = getComputedStyle(title);
    const hidden = cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0 || tr.width < 1 || tr.height < 1;
    const ellipsis = cs.textOverflow === 'ellipsis' && (cs.overflowX === 'hidden' || cs.overflow === 'hidden');
    const cut = title.scrollWidth > title.clientWidth + 0.5;
    const overlaps: string[] = [];
    const nodes = document.querySelectorAll('header#top button, header#top .brand, header#top #status, header#top #mMenu');
    for (const el of nodes) {
      if (el === title || title.contains(el) || el.contains(title)) continue;
      const s = getComputedStyle(el);
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const ox = Math.min(tr.right, r.right) - Math.max(tr.left, r.left);
      const oy = Math.min(tr.bottom, r.bottom) - Math.max(tr.top, r.top);
      if (ox > 0.5 && oy > 0.5) overlaps.push(el.id || el.className || el.tagName);
    }
    return { missing: false, overlaps, titleRight: tr.right, btnLeft: br.left, hidden, ellipsis, cut };
  });
  const reasons: string[] = [];
  if (box.missing) reasons.push('title or 2D button missing');
  if (box.hidden) reasons.push('project title hidden');
  if (!(box.titleRight <= box.btnLeft + 0.5)) reasons.push('title right ' + box.titleRight.toFixed(1) + ' past 2D left ' + box.btnLeft.toFixed(1));
  if (!box.cut || !box.ellipsis) reasons.push('ellipsis not applied cut=' + box.cut + ' ellipsis=' + box.ellipsis);
  if (box.overlaps.length) reasons.push('title overlaps ' + box.overlaps.join(', '));
  if (!reasons.length) return true;
  fs.mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: path.join(shots, id + '.png') });
  failures.push(id + '\n  ' + reasons.join('\n  '));
  return false;
}

test('header controls stay inside the client width', async () => {
  fs.mkdirSync(shots, { recursive: true });
  const failures: string[] = [];
  let passed = 0;
  const overlayBrowser = await chromium.launch({ channel: 'chrome', headless: true });
  const classicBrowser = await chromium.launch({
    channel: 'chrome',
    headless: false,
    args: ['--disable-features=OverlayScrollbar'],
  });
  const contexts: Array<{ scale: Scale; classic: boolean; page: Page; close: () => Promise<void> }> = [];
  try {
    for (const scale of SCALES) {
      for (const classic of [false, true]) {
        const context = await (classic ? classicBrowser : overlayBrowser).newContext({
          viewport: { width: 1280, height: 800 },
          deviceScaleFactor: scale.dsf,
        });
        const page = await context.newPage();
        await install(page);
        await ready(page);
        contexts.push({ scale, classic, page, close: () => context.close() });
      }
    }

    for (const scale of SCALES) {
      for (const bar of BARS) {
        const page = contexts.find((c) => c.scale === scale && c.classic === (bar.px > 0))!.page;
        await scrollbar(page, bar.px);
        for (const height of HEIGHTS) {
          for (const width of WIDTHS) {
            await viewport(page, width, height, scale.zoom);
            for (const state of STATES) {
              const id = [scale.id, bar.id, width + 'x' + height, state, 'title-default'].join('-');
              await applyState(page, state, DEFAULT_TITLE);
              let ok = await check(page, id, state, DEFAULT_TITLE, failures);
              if (scale.zoom === 1 && width === 821 && state === 'idle') {
                ok = (await checkExampleLabel(page, id + '-examples', failures)) && ok;
              }
              if (ok) passed += 1;
            }
            const idleId = [scale.id, bar.id, width + 'x' + height, 'idle', 'title-long'].join('-');
            await applyState(page, 'idle', LONG_TITLE);
            if (await check(page, idleId, 'idle', LONG_TITLE, failures)) passed += 1;
            if (width === 940 || width === 950 || width === 1280) {
              const buildId = [scale.id, bar.id, width + 'x' + height, 'building', 'title-long'].join('-');
              await applyState(page, 'building', LONG_TITLE);
              if (await check(page, buildId, 'building', LONG_TITLE, failures)) passed += 1;
            }
            if (scale.zoom === 1 && (width === 821 || width === 940)) {
              for (const exState of ['idle', 'building'] as const) {
                const exId = [scale.id, bar.id, width + 'x' + height, exState, 'examples-long'].join('-');
                await applyState(page, exState, LONG_TITLE);
                const fitOk = await check(page, exId, exState, LONG_TITLE, failures);
                const openOk = await checkExamples(page, exId, failures);
                if (fitOk && openOk) passed += 1;
              }
            }
          }
          if (scale.zoom === 1) {
            for (const width of PHONE_WIDTHS) {
              await viewport(page, width, height, scale.zoom);
              for (const state of ['idle', 'building'] as const) {
                const id = [scale.id, bar.id, width + 'x' + height, state, 'phone-title'].join('-');
                await applyState(page, state, PHONE_TITLE);
                const fitOk = await check(page, id, state, PHONE_TITLE, failures);
                const edgeOk = await checkPhoneTitle(page, id + '-edge', failures);
                const nameOk = await checkExampleLabel(page, id + '-examples', failures);
                if (fitOk && edgeOk && nameOk) passed += 1;
              }
            }
          }
          const resizeId = [scale.id, bar.id, 'h' + height, 'resize-building'].join('-');
          let resizeOk = true;
          for (const width of [1280, 821, 940]) {
            await viewport(page, width, height, scale.zoom);
            await applyState(page, 'building', DEFAULT_TITLE);
            const step = resizeId + '-' + width;
            if (!(await check(page, step, 'building', DEFAULT_TITLE, failures))) resizeOk = false;
          }
          if (resizeOk) passed += 1;
        }
      }
    }
  } finally {
    for (const c of contexts) await c.close();
    await overlayBrowser.close();
    await classicBrowser.close();
  }
  const summary = { passed, failed: failures.length, failures };
  fs.writeFileSync(path.join(shots, 'header-fit-summary.json'), JSON.stringify(summary, null, 2));
  console.log('HEADER_FIT passed ' + passed + ' failed ' + failures.length);
  expect(failures, failures.join('\n\n')).toEqual([]);
});

async function expectHeaderName(page: Page, name: string) {
  const title = page.locator('#projTitle');
  await expect(title).toHaveText(name);
  await expect(title).toHaveAttribute('title', name);
  await expect(title).toHaveAttribute('aria-label', name);
}

async function copyProject(page: Page) {
  const copyBtn = page.locator('#bCopy');
  if (await copyBtn.isVisible()) {
    await copyBtn.click();
    return;
  }
  await page.locator('#mMenu').click();
  await page.locator('#mMore [data-a=save]').click();
}

async function renameProject(page: Page, name: string) {
  page.once('dialog', (dialog) => dialog.accept(name));
  const nameBtn = page.locator('#pbName');
  if (await nameBtn.isVisible()) {
    await nameBtn.click();
    return;
  }
  const projects = page.locator('#mMore [data-a=projects]');
  if (!(await projects.isVisible())) await page.locator('#mMenu').click();
  await projects.click();
  await page.locator('#projDlg tr.cur [data-a=ren]').click();
}

test('connection dot stays inside the header from 320 to 2560', async () => {
  const overlayBrowser = await chromium.launch({ channel: 'chrome', headless: true });
  const classicBrowser = await chromium.launch({
    channel: 'chrome',
    headless: false,
    args: ['--disable-features=OverlayScrollbar'],
  });
  const failures: string[] = [];
  try {
    for (const bar of [0, 15] as const) {
      const browser = bar ? classicBrowser : overlayBrowser;
      const context = await browser.newContext({
        viewport: { width: 821, height: 780 },
        deviceScaleFactor: 1,
        baseURL: test.info().project.use.baseURL,
      });
      const page = await context.newPage();
      await install(page);
      await ready(page);
      await scrollbar(page, bar);
      for (const state of ['building', 'queued'] as const) {
        await applyState(page, state, DEFAULT_TITLE);
        for (let width = 320; width <= 2560; width += 1) {
          await page.setViewportSize({ width, height: 780 });
          const hit = await page.evaluate(() => {
            const app = (window as unknown as { app?: { syncHeaderFit?: () => void } }).app;
            if (app && app.syncHeaderFit) app.syncHeaderFit();
            const top = document.getElementById('top');
            const dot = document.getElementById('connDot');
            if (!top || !dot) return 'missing';
            const client = document.documentElement.clientWidth;
            if (document.documentElement.scrollWidth > client + 1) return 'page scroll ' + document.documentElement.scrollWidth;
            const cs = getComputedStyle(dot);
            if (cs.display === 'none' || cs.visibility === 'hidden') return '';
            const dr = dot.getBoundingClientRect();
            if (dr.width < 1) return '';
            const tr = top.getBoundingClientRect();
            const mark = dot.querySelector('i');
            const glow = mark ? mark.getBoundingClientRect().right + 6 : dr.right;
            const past = Math.max(dr.right, glow) - tr.right;
            const pastClient = Math.max(dr.right, glow) - client;
            if (past > 0.5 || pastClient > 0.5) return 'past ' + past.toFixed(1) + ' client ' + pastClient.toFixed(1);
            return '';
          });
          if (hit) failures.push(bar + 'px ' + state + ' @' + width + ' ' + hit);
        }
      }
      await context.close();
    }
  } finally {
    await overlayBrowser.close();
    await classicBrowser.close();
  }
  expect(failures, failures.slice(0, 12).join('\n')).toEqual([]);
});

test('header name stays together after copy and rename', async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 780 } });
  const page = await context.newPage();
  try {
    await install(page);
    await ready(page);
    for (const width of [390, 1280]) {
      await page.goto('/?ex=blink');
      await viewport(page, width, 780, 1);
      await expect(page.locator('#projTitle')).toHaveText(DEFAULT_TITLE);
      await expect.poll(() => page.evaluate(() => !!(window as unknown as { app?: { makeCopy?: unknown } }).app?.makeCopy)).toBe(true);
      await copyProject(page);
      const copied = await page.evaluate(() => (window as unknown as { app: { proj: { name: string } } }).app.proj.name);
      expect(copied).not.toBe(DEFAULT_TITLE);
      await expectHeaderName(page, copied);
      const renamed = 'Blink renamed';
      await renameProject(page, renamed);
      await expectHeaderName(page, renamed);
    }
  } finally {
    await context.close();
    await browser.close();
  }
});

// Regression guard: on mobile viewports, Sign in / Sign out must always be reachable
// via the phone bottom bar's More sheet. The desktop header's .ui2-actions has zero
// layout dimensions at ≤820 px, so #ui2Phone [data-a="more"] is the only path.
// The test verifies that opening the sheet when mSignIn (or mSignOut) is in the DOM
// produces a tappable "Sign in" (or "Sign out") item with the correct data-go target.
test('UI2 mobile More sheet exposes Sign in and Sign out', async () => {
  inherited('#ui2Pop has no Sign in button');
  const browser = await launchChrome();
  // ?ui=2 activates UI2 without needing the server to inject <meta name="ui2">
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  try {
    await install(page);
    await page.goto('/?ex=blink&ui=2');
    await expect(page.locator('#stText')).toHaveText('Idle');
    await expect.poll(() => page.evaluate(() => !!(window as unknown as { app?: { setCompilePhase?: unknown } }).app?.setCompilePhase)).toBe(true);
    await expect(page.locator('#ui2Phone')).toBeAttached();

    for (const width of [390, 375]) {
      await page.setViewportSize({ width, height: 844 });
      await expect.poll(() => page.evaluate(() => document.body.classList.contains('m'))).toBe(true);

      // The only accessible auth entry point at mobile widths — #ui2More in the desktop
      // header has zero layout dimensions when body.m is set.
      const moreBtn = page.locator('#ui2Phone [data-a="more"]');
      await expect(moreBtn).toBeVisible();

      // --- Sign in scenario ---
      // Strip all auth buttons, inject only the sign-in sentinel (as auth.js would create).
      await page.evaluate(() => {
        for (const id of ['bSignOut', 'mSignOut', 'bSignIn', 'mSignIn']) document.getElementById(id)?.remove();
        const btn = document.createElement('button');
        btn.id = 'mSignIn'; btn.type = 'button'; btn.style.display = 'none';
        document.body.appendChild(btn);
      });
      await moreBtn.dispatchEvent('click');
      await expect(page.locator('#ui2Pop')).toBeAttached();
      const popSignIn = page.locator('#ui2Pop button[data-go="bSignIn"]');
      await expect(popSignIn).toBeVisible();
      await expect(popSignIn).toHaveText('Sign in');
      // Verify data-go points to something the click dispatcher can resolve.
      const signInTarget = await popSignIn.getAttribute('data-go');
      expect(['bSignIn', 'mSignIn']).toContain(signInTarget);
      await page.keyboard.press('Escape');

      // --- Sign out scenario ---
      // Strip all auth buttons, inject only the sign-out sentinel.
      await page.evaluate(() => {
        for (const id of ['bSignOut', 'mSignOut', 'bSignIn', 'mSignIn']) document.getElementById(id)?.remove();
        const btn = document.createElement('button');
        btn.id = 'mSignOut'; btn.type = 'button'; btn.style.display = 'none';
        document.body.appendChild(btn);
      });
      await moreBtn.dispatchEvent('click');
      await expect(page.locator('#ui2Pop')).toBeAttached();
      const popSignOut = page.locator('#ui2Pop button[data-go="bSignOut"]');
      await expect(popSignOut).toBeVisible();
      await expect(popSignOut).toHaveText('Sign out');
      const signOutTarget = await popSignOut.getAttribute('data-go');
      expect(['bSignOut', 'mSignOut']).toContain(signOutTarget);
      await page.keyboard.press('Escape');
    }
  } finally {
    await context.close();
    await browser.close();
  }
});
