# ADR-0002: A new modular 3D engine beside `view3d.js`

Status: Approved (2026-12-02)

## Problem
`web/js/view3d.js` is a 2,140-line file that draws the workbench circuit in 3D. It has one hand-built ESP32 model, its own orbit code, and no Pico. The board explorer needs data-driven boards and separate modules for the renderer, lighting, materials, textures, camera, and disposal.

## Constraints
- `view3d.js` works and has tests. It must not regress.
- THREE r134 is vendored as a global build. `RoomEnvironment` is not in `web/vendor/`.
- The real-GPU effects path in `view3d.js` (PMREM, bloom, shadows) is switched off by a hotfix because it drew a blank frame on many GPUs.

## Alternatives
1. Refactor `view3d.js` in place.
2. Build `web/js/lab3d/` beside it and leave `view3d.js` untouched until the new engine can replace it.
3. Upgrade three.js and move to ES modules.

## Decision
Option 2, on the vendored r134.
- `lab3d/engine.js` (renderer, loop, context loss, stats, disposal), `lighting.js`, `materials.js`, `textures.js`, `camera.js`, `schema.js`, `boardbuilder.js`, `boards/*.js`.
- The reflection map is a procedural studio (a few emissive panels) baked with `PMREMGenerator`. Software GL skips the bake and lowers metalness so metals do not render black.
- `UnrealBloomPass` is not loaded. It stays off until the blank-frame bug is root-caused and a Playwright test covers the fix.

## Trade-offs
- Two 3D code paths exist until Phase 2 reaches parity with `view3d.js`.
- The reflection-map path is tested under SwiftShader with `?gl3d=hw`. It has not been run on a physical GPU in CI.
- The copper shown in X-ray mode is generated from the pin list. It is an illustration and the UI says so.
