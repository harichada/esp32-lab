# ADR-0003: The Glass HUD ships as a flag-gated skin (`?ui=6` / `SIM_UI6`)

Status: Approved (2026-12-02)

## Problem
The HUD changes the top-level navigation. Four interfaces already coexist (classic, `ui2`, `ui3`, `ui4`), each with its own specs, and six scripts bind the same legacy element ids.

## Alternatives
1. Replace the default interface.
2. Add a fifth skin behind a flag, mounted over the existing DOM.

## Decision
Option 2.
- `?ui=6` forces it for a visit. `SIM_UI6=1` makes the server add `<meta name="ui6" content="1">`. `?ui=0/1/2/3/4` wins over the tag. Default off: with the flag off no HUD file is requested and `index.html` is served byte for byte.
- `js/hud/shell.js` adds `#hudBar` and `#hudBoards` to `<body>`. No legacy element is removed or renamed. While the board explorer covers the page, the legacy regions are `inert`.
- Bar buttons call the same commands as the legacy toolbar (`app.cmd.run/stop`, `app.openCommandPalette`, `#bTheme`, `#bExamples`, `#bSignIn`).
- Routes are hashes handled by `js/hud/router.js`: `#boards`, `#workbench`, `#learn`, `#quiz`, `#compare`.
- `app.js` talks to the bridge through five guarded `LabAdapter` calls. With the flag off `LabAdapter` is undefined and they are skipped.

## Trade-offs
- In `#workbench` the legacy toolbar is still shown under the bar, so Examples and the command palette appear twice. Phase 2 replaces that toolbar.
- Learn, Quiz, and Compare open the existing pages. Phases 3 and 4 rebuild them.
- Rollback is the flag: unset `SIM_UI6`.
