# ADR-0007: Phase 5 hardening decisions

Status: Proposed with Phase 5 (2026-12-02)

1. **The Pico's LED gets its own telemetry lane.** GP25 is not a header pin, so it has no slot in `voltages`. `telemetry.boardLeds` (16 slots, `boardLedIndexMap` by part id) carries the level the Pico part's own model computed (`sim.state[id].ledBright`). A board schema opts in with `litByState`. The 3D views read the lane; they compute nothing.
2. **A mission is tagged after its project opens, never before.** `Missions.begin` finishes inside `finish()`, which runs synchronously or when `importProject`'s promise resolves true. A second request for the same mission while it loads returns the first promise.
3. **Import limits live beside the project store** (`Projects.checkImport`), are pure, and are applied to both file inputs. Server pull and built-in examples do not pass through it: they are not visitor-supplied files.
4. **Security headers are a separate, pure module** (`server/secheaders.py`) applied by wrapping the existing middleware. The content security policy starts report-only, because enforcing an untested policy on the live site could break runs.
5. **Inherited test failures are marked, not hidden and not rewritten.** `inherited()` uses Playwright's expected-failure marking so the tests still run. The decision about whether those tests or the warm design are right stays with `release/warm-workbench`.
6. **Below 1041 px the top bar is two fixed rows.** The spring becomes the row break and the theme and sign-in buttons sit beside the tabs, so no combination of states can wrap to a third row.
7. **The shared server copy is off by default** (`SIM_PUBLIC_PROJECTS`). The routes answer 404, the page learns the setting from a meta tag the server adds, and the store refuses to push without it. Per-user storage was not built: signed-in account snapshots already provide it.
8. **One address may hold at most `SIM_MAX_RUNS_PER_IP` runs**, by default one fewer than the total. The rules are pure functions in `server/accesslimits.py`; the address comes from the existing trusted-proxy logic in `https.py`. An address's own abandoned runs are ended before it is refused.
