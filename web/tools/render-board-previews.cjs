/* Bake first-party product imagery from the simulator's canonical board meshes.
 * Start the local frontend, then run: node web\tools\render-board-previews.cjs [local URL] [--guides|--parts]
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const args = process.argv.slice(2), guides = args.includes('--guides'), parts = args.includes('--parts');
const base = new URL(args.find(arg => !arg.startsWith('--')) || 'http://127.0.0.1:4198/');
if (!['localhost', '127.0.0.1'].includes(base.hostname)) throw new Error('Use a local frontend preview, not a deployed site.');
const output = path.join(__dirname, '..', 'assets', parts ? 'parts' : 'boards');

(async () => {
  fs.mkdirSync(output, { recursive: true });
  console.log('Launching the local board preview renderer...');
  const browser = await chromium.launch({ headless: true, timeout: 60000 });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    page.setDefaultTimeout(20000); page.setDefaultNavigationTimeout(30000);
    await page.route('**/*', route => ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.fallback() : route.abort());
    await page.route('**/api/**', route => route.fulfill({ contentType: 'application/json', body: '{"ok":true}' }));
    await page.goto(new URL('?ui=0&ex=blink&resume=0' + (guides ? '&lessons=1' : ''), base).href);
    await page.waitForFunction(() => window.app?.cmd);
    await page.evaluate(async () => { await app.ensureParts(); await app.ensureArt(); });
    await page.addScriptTag({ path: path.join(__dirname, 'board-preview-scene.js') });
    const ids = parts ? await page.evaluate(() => PartPreview.shots) : guides ? ['esp32', 'pico'] : ['esp32', 'pico', 'picow'];
    for (const id of ids) {
      await page.evaluate(async kind => {
        const type = kind === 'picow' ? 'pico' : kind;
        const part = { id: 'preview-' + kind, type, x: 0, y: 0, rot: 0, props: { ...Parts.T[type].props } };
        if (kind === 'picow') part.props.variant = 'picow';
        if (!await app.importProject({ name: 'Board preview', mode: 'circuit', code: '', parts: [part], wires: [] })) throw new Error('Could not prepare board preview.');
        await app.cmd.view3d();
      }, id);
      await page.waitForFunction(kind => app.view3d?.active &&
        app.view3d.parts.has('preview-' + kind) && app.view3d.arts.every(art => !art.busy), id);
      const data = await page.evaluate(({ id, guides, parts }) => {
        const mesh = app.view3d.parts.get('preview-' + id).mesh;
        return window.captureBoardProduct(mesh, guides ? BoardFacts.get(id).board : null, parts).split(',')[1];
      }, { id, guides, parts });
      const file = id + (guides ? '-top.webp' : '.webp');
      fs.writeFileSync(path.join(output, file), Buffer.from(data, 'base64'));
      console.log('Rendered ' + file + ' from canonical 3D geometry.');
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
