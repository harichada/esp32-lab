/* Render bundled starter circuits from the simulator's own complete 3D scene.
 * Start the local frontend, then run: node web\tools\render-circuit-previews.cjs [local URL]
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const base = new URL(process.argv[2] || 'http://127.0.0.1:4198/');
if (!['localhost', '127.0.0.1'].includes(base.hostname)) throw new Error('Use a local frontend, not a deployed site.');
const output = path.join(__dirname, '..', 'assets', 'circuits');

(async () => {
  const browser = await chromium.launch({ headless: true, timeout: 30000 });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(30000);
    await page.route('**/*', route => ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.fallback() : route.abort());
    await page.route('**/api/**', route => route.fulfill({ json: { ok: true } }));
    fs.mkdirSync(output, { recursive: true });
    for (const example of ['blink', 'pico-blink']) {
      await page.goto(new URL('?ui=0&ex=' + example + '&resume=0', base).href);
      await page.waitForFunction(() => window.app?.cmd);
      await page.evaluate(() => app.cmd.view3d());
      await page.waitForFunction(() => app.view3d?.active && app.view3d._frames > 1 &&
        app.view3d.arts.every(art => !art.busy));
      await page.addScriptTag({ path: path.join(__dirname, 'board-preview-scene.js') });
      const data = await page.evaluate(() => captureBoardProduct(app.view3d.root).split(',')[1]);
      fs.writeFileSync(path.join(output, example + '.webp'), Buffer.from(data, 'base64'));
      console.log('Rendered the actual ' + example + ' circuit.');
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
