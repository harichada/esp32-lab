#!/usr/bin/env node
'use strict';
// Writes web/examples/prebuild.json: the compile body (sketch, files, defines) the page would POST for each
// built-in ESP32 example. The server's background pre-build (SIM_FIRMWARE_CACHE) builds these so the first Run
// of an example is a cache hit. A test regenerates this in memory and fails if the file is stale.
//   node tools/gen_prebuild_manifest.js          write web/examples/prebuild.json
//   node tools/gen_prebuild_manifest.js --check  exit 1 if the file is out of date
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', 'web');

function build() {
  const g = globalThis;
  for (const f of ['solver.js', 'parts.js', 'parts-art.js', 'sim.js', 'remote_logic.js', 'examples.js', 'basic.js', 'bom.js', 'parts/registry.js', 'parts/sensors.js', 'parts/displays.js', 'parts/examples-sensors-displays.js', 'parts/ics.js', 'parts/passives.js', 'parts/examples-ics.js', 'parts/hwkit.js', 'parts/actuators.js', 'parts/power.js', 'parts/semis.js', 'parts/examples-actuators.js', 'netlist.js', 'schematic.js', 'boards.js']) require(path.join(WEB, 'js', f));
  const rows = g.Boards.tagAll();
  const out = [];
  const seen = new Set();
  for (const row of rows) {
    const key = row[0], board = row[3];
    if (board !== 'esp32' || !g.Examples.EX[key]) continue;
    let proj;
    try { proj = g.Examples.EX[key](); } catch (e) { continue; }
    const code = proj && proj.code;
    if (typeof code !== 'string' || !code.trim()) continue;
    if (!(proj.parts || []).some((p) => p.type === 'esp32')) continue;   // basic circuits have no sketch to build
    if (proj.board === 'pico' || (proj.parts || []).some((p) => p.type === 'pico')) continue;
    if (proj.mode === 'js' || proj.lang === 'js' || proj.runtime === 'js') continue;
    const files = proj.files && typeof proj.files === 'object' ? proj.files : {};
    const defines = Array.isArray(proj.defines) ? proj.defines : [];
    const sig = JSON.stringify([code, files, defines]);
    if (seen.has(sig)) continue;   // two examples with the same sources build once
    seen.add(sig);
    out.push({ key: key, name: row[1], sketch: code, files: files, defines: defines });
  }
  return JSON.stringify({ version: 1, examples: out }, null, 1) + '\n';
}

if (require.main === module) {
  const file = path.join(WEB, 'examples', 'prebuild.json');
  const text = build();
  if (process.argv.includes('--check')) {
    const cur = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (cur !== text) { console.error('web/examples/prebuild.json is out of date: run node tools/gen_prebuild_manifest.js'); process.exit(1); }
  } else {
    fs.writeFileSync(file, text);
    console.log('wrote', file, JSON.parse(text).examples.length, 'examples');
  }
}
module.exports = { build };
