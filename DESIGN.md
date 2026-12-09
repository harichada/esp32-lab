---
name: Open Source Box
description: Warm, tactile, board-first electronics workbench.
colors:
  bench-paper: "#f1eadc"
  bench-raised: "#fbf7ee"
  bench-low: "#e8dfcc"
  bench-hover: "#efe8d9"
  bench-ink: "#1d1b16"
  bench-secondary: "#514b40"
  bench-muted: "#6b6254"
  bench-rule: "#d2c9b9"
  bench-strong-rule: "#b7ae9f"
  bench-teal: "#0d7d8a"
  bench-teal-ink: "#0c717c"
  bench-teal-soft: "#dfedeb"
  ok: "#24613f"
  warn: "#865619"
  err: "#a1312a"
  canvas: "#e9e4d8"
typography:
  bench-sans: { fontFamily: 'system-ui,-apple-system,"Segoe UI",sans-serif' }
  bench-serif: { fontFamily: '"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif' }
  bench-mono: { fontFamily: '"JetBrains Mono",ui-monospace,"Cascadia Code",Consolas,monospace' }
rounded:
  r1: "6px"
  r2: "12px"
  r3: "20px"
  button: "999px"
  input: "10px"
  board-choice: "26px"
  modal-box: "22px"
spacing:
  pal-search: "12px"
  board-choice: "24px"
  learnPanel: "20px"
components:
  button-primary: { backgroundColor: "{colors.bench-ink}", textColor: "{colors.bench-raised}", typography: "{typography.bench-sans}", rounded: "{rounded.button}", padding: "7px 13px" }
  button: { backgroundColor: "{colors.bench-raised}", textColor: "{colors.bench-ink}", typography: "{typography.bench-sans}", rounded: "{rounded.button}", padding: "7px 13px" }
  pal-search-input: { backgroundColor: "{colors.bench-paper}", textColor: "{colors.bench-ink}", typography: "{typography.bench-sans}", rounded: "{rounded.input}", height: "34px" }
  board-choice: { backgroundColor: "{colors.bench-raised}", textColor: "{colors.bench-ink}", rounded: "{rounded.board-choice}", padding: "{spacing.board-choice}" }
  tabs-button-on: { backgroundColor: "{colors.bench-teal-soft}", textColor: "{colors.bench-teal-ink}", rounded: "{rounded.button}", height: "36px" }
---

# Design System: Open Source Box

## Overview
**Creative North Star: "Board and circuit are the experience, not a dashboard."**

The pinned reference is https://robotics-lab-app.vercel.app: ivory paper, charcoal controls, restrained teal, and tactile Open Source Box board assets. This records the built system, not a new concept or a copy of the reference's branding.

Beginners choose a supported board, build, wire, edit, run, and keep their work; experienced users retain direct editor access. Compact chrome leaves the first viewport to large board previews or a spacious circuit bench.

Sources: `PRODUCT.md` owns product constraints; `web\css\workbench.css` owns these visual values. Frontmatter is normative for the captured light-root tokens; names mirror CSS custom properties without `--`, or the selectors mapped below. Existing shell CSS still owns mechanics and layout. `.impeccable\design.json` extends this record with depth, motion, media queries, and five component specimens.

## Colors
Paper is the page; raised surfaces hold controls and panels; low and hover tones separate neighboring layers. Ink, secondary, and muted tokens supply the text hierarchy; rule tokens supply boundaries.

The sampled `--bench-teal` and readable `--bench-teal-ink` remain distinct. `--acc` resolves to teal ink, with `--acc-bg` supplying selected-state fill. Primary actions use charcoal, not teal. `--ok`, `--warn`, and `--err` distinguish runtime and result states alongside labels.

Preserve the stylesheet's `[data-theme="dark"]` overrides, canvas/grid colors, syntax colors, and saved theme choice; the light frontmatter does not replace them.

## Typography
`--bench-serif` belongs to entry, board, dialog, and learning headings. `--bench-sans` owns operational controls and body copy. `--bench-mono` owns code, pin tables, board counts, and runtime metadata.

Observed hierarchy: body 14px; buttons 500 13px/1.3; entry headings 500 clamp(32px,4vw,52px)/1.1; board names 500 28px/1.2; dialog/learning headings 26px/1.18; learning paragraphs 14px/1.65. Keep the existing system-font stacks rather than adding font downloads.

## Layout
- `header#top` is 58px high. The base desktop `#main` uses 12px padding and 10px gaps; `--palW` and `--sideW` remain 228px and 264px.
- `#boardHome .board-wrap` caps at 1120px. `.board-pick` uses two equal columns with 24px gaps; `.board-choice` gives existing board art a 210px-high area.
- At `max-width:1180px`, chrome compacts. At `max-width:720px`, board choices and focus areas stack, entry headings become 34px, and board art becomes 170px high.
- Phone mechanics remain gated by `body.m.bench-nav`: `#benchPhone`, `.m-sheet`, and `#benchOutputTabs` retain drawers, output tabs, and safe-area spacing. Do not substitute width-only routing for the existing mobile shell.
- The coarse-pointer/720px query raises general controls to 44px and inputs to 16px text; the phone navigation buttons are at least 48px high.

## Elevation & Depth
Thin real borders and warm tonal layers define surfaces. `--bench-shadow` feeds `--sh1`/`--sh2` for panels, cards, and tool pills; `--bench-dialog-shadow` feeds `--sh3` for dialogs, menus, and learning sheets. Preserve their dark-theme overrides; exact shadow strings live in the sidecar.

Board artwork keeps its existing SVG/3D rendering; `.board-render` adds the observed drop shadow and slight rotation. Chrome and ordinary buttons remain unshadowed.

## Shapes
Pill buttons, selected tabs, and canvas tools contrast with rounded panels. Keep the observed local radii: fields 10px, code containers 12px, desktop side panels 18px, stage corners 20px, dialogs 22px, board choices 26px. `--r1`/`--r2`/`--r3` are existing aliases, not a mandate to replace every local radius.

## Components
- `button-primary` maps to `button.primary`/`button.board-primary`; `button` maps to the shared secondary pill. Preserve Run/Stop labels, error-colored Stop/running controls, disabled opacity, and busy treatment.
- `pal-search-input` maps to `.pal-search input` plus shared input rules; its surrounding search area uses the captured padding.
- `board-choice` maps to `.board-choice`, `.board-copy`, and `.board-art`: large own-board artwork, serif name, restrained metadata, and a teal hover boundary. The sidecar shows the frame only, not a fabricated replacement asset.
- `tabs-button-on` maps to `.tabs button.on`; its soft teal fill replaces the old underline. Existing output tabs and phone pressed states remain operational.
- Keyboard focus is a 2px accent outline with 3px offset; `.codewrap:focus-within` uses 2px offset. Preserve readable contrast and labeled controls.
- Button transitions use `--t`; presses move down 1px. The running dot does not pulse. Preserve the existing reduced-motion query: remove the specified transitions/animations and board rotation, and use automatic scrolling.

## Do's and Don'ts
**Do:**
- Keep the board/circuit central, advanced tools reachable, and direct editor access available.
- Preserve simulator, wiring, inspector, schematic, 3D, output, learning, authentication, guest restrictions, local saves, explicit account snapshots, import/export, and saved interface/theme settings.
- Distinguish ESP32 server-compiled Arduino C++, browser JavaScript, circuit-only mode, and Pico browser simulation.

**Don't:**
- Replace Open Source Box's own SVG/3D assets, identity, content, or legal attribution with reference-site assets.
- Change backend contracts, project formats, supported boards, or the framework-free stack for visual consistency.
- Add invented hardware, performance, pricing, or capacity claims, or turn the bench into a dashboard.
