# ADR-0004: The workbench 3D view, and a command lane on the bridge

Status: Proposed with Phase 2 (2026-12-02)

## Problem
Phase 2 needs a 3D view of the working circuit, and controls that change a sensor's surroundings. Both must use the simulator's state, not a copy of it. Until now `LabStateBridge` only carried events from the simulator to the UI.

## Decisions
1. **The 3D bench is drawn from `app.proj` and `Parts.pinWorld`.** `lab3d/bench.js` places every part, leg, and wire end from the same coordinates the 2D editor and the solver use. It rebuilds when the project fingerprint or the telemetry revision changes. It never moves a part or decides a voltage.
2. **Boards reuse the Phase 1 schemas through `schema.seated()`.** The lab part seats the ESP32 rows 0.9 inch apart so it fits a breadboard; the explorer shows the physical 1.0 inch. `seated()` returns a copy with the rows moved, so both views draw from one definition.
3. **All cables are one mesh and all current markers are one instanced mesh.** Markers are positioned from per-wire sample tables and the `wireCurrentsMa` lane, written straight into the instance matrix buffer.
4. **The bridge gains a command lane: `handle(name, fn)` and `command(name, payload)`.** Two commands exist: `setProp` and `press`. Payloads are validated in the bridge. The adapter's handlers accept `setProp` only for the stimulus keys listed in `lab/stimuli.js` for that part type, clamp numbers to the range in the part's own definition, and apply the change through `app.cmd.setProp`, which does what an Inspector slider does. `press` reaches interactive parts only, and only while a run is live.
5. **"Breadboard" in the four-view switch is the schematic's existing "Like breadboard" arrangement.** The 2D editor is already the breadboard view. No new view was invented.
6. **On a phone the legacy phone layout is left as it is.** The drawer, flyouts, 3D view, and environment panel are desktop only.

## Trade-offs
- The bridge is no longer one-way. The command list is fixed and small, and each command maps to something the legacy UI can already do.
- Parts without a model are drawn as labelled blocks. The 3D view says how many.
- A sensor-heavy circuit can exceed 60 draw calls: each sensor has a few unshared pieces. The examples tested are at 32 to 35.
- The scale of a stimulus in the scene is not physical. An obstacle at 400 cm is drawn 78 mm away.
- The legacy 3D view (`view3d.js`) is still loaded on phones and is untouched.
