---
name: Circuit Lab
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
  bench-sans: { fontFamily: 'Inter,system-ui,-apple-system,"Segoe UI",sans-serif' }
  bench-serif: { fontFamily: '"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif' }
  bench-mono: { fontFamily: '"JetBrains Mono",ui-monospace,"Cascadia Code",Consolas,monospace' }
  display: { fontFamily: '"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif', fontSize: "clamp(2rem,3vw,2.75rem)", fontWeight: 400, lineHeight: 1.18, letterSpacing: "-.015em" }
  title: { fontFamily: 'Inter,system-ui,-apple-system,"Segoe UI",sans-serif', fontSize: "1.5rem", fontWeight: 600, lineHeight: 1.3, letterSpacing: "-.02em" }
  section: { fontFamily: 'Inter,system-ui,-apple-system,"Segoe UI",sans-serif', fontSize: "1.125rem", fontWeight: 600, lineHeight: 1.4, letterSpacing: "-.015em" }
  body: { fontFamily: 'Inter,system-ui,-apple-system,"Segoe UI",sans-serif', fontSize: "1rem", fontWeight: 400, lineHeight: 1.65 }
  control: { fontFamily: 'Inter,system-ui,-apple-system,"Segoe UI",sans-serif', fontSize: ".875rem", fontWeight: 500, lineHeight: 1.4 }
  label: { fontFamily: 'Inter,system-ui,-apple-system,"Segoe UI",sans-serif', fontSize: ".8125rem", fontWeight: 500, lineHeight: 1.5 }
  caption: { fontFamily: 'Inter,system-ui,-apple-system,"Segoe UI",sans-serif', fontSize: ".75rem", fontWeight: 400, lineHeight: 1.5 }
rounded:
  r1: "6px"
  r2: "12px"
  r3: "20px"
  button: "10px"
  pill: "999px"
  input: "10px"
  board-choice: "26px"
  modal-box: "22px"
spacing:
  pal-search: "12px"
  board-choice: "24px"
  learnPanel: "20px"
components:
  button-primary: { backgroundColor: "{colors.bench-ink}", textColor: "{colors.bench-raised}", typography: "{typography.bench-sans}", rounded: "{rounded.pill}", padding: "0 20px", height: "36px" }
  button: { backgroundColor: "{colors.bench-raised}", textColor: "{colors.bench-ink}", typography: "{typography.bench-sans}", rounded: "{rounded.button}", padding: "7px 13px" }
  pal-search-input: { backgroundColor: "{colors.bench-paper}", textColor: "{colors.bench-ink}", typography: "{typography.control}", rounded: "{rounded.input}", height: "36px" }
  board-choice: { backgroundColor: "{colors.bench-raised}", textColor: "{colors.bench-ink}", rounded: "{rounded.board-choice}", padding: "{spacing.board-choice}" }
  tabs-button-on: { backgroundColor: "transparent", textColor: "{colors.bench-ink}", rounded: "0", height: "44px", padding: "0 12px" }
  studio-action-primary: { backgroundColor: "{colors.bench-ink}", textColor: "{colors.bench-raised}", typography: "{typography.bench-sans}", rounded: "{rounded.button}", padding: "11px 16px", height: "44px" }
  board-shelf-choice: { backgroundColor: "{colors.bench-raised}", textColor: "{colors.bench-ink}", typography: "{typography.bench-sans}", rounded: "{rounded.r2}", padding: "12px" }
  example-level-tag: { backgroundColor: "{colors.bench-hover}", textColor: "{colors.bench-secondary}", typography: "{typography.bench-sans}", rounded: "{rounded.pill}", padding: "6px 10px" }
---

# Design System: Circuit Lab

## Overview
**Creative North Star: "Board and circuit are the experience, not a dashboard."**

The pinned reference is https://robotics-lab-app.vercel.app: ivory paper, charcoal controls, restrained teal, and tactile Circuit Lab board assets. This records the built system, not a new concept or a copy of the reference's branding.

The approved studio-first structure makes this a working electronics studio, not a catalogue with a simulator attached. Home leads with one current or starter circuit and an adjacent action, followed by a compact, complete board shelf and real saved-project shortcuts. First-time builders can open a starter in one action; returning learners retain examples by experience level; experienced users retain direct editor access. The operational editor gives the circuit room, with a disciplined toolbar and quieter organized panels.

**Key Characteristics:**
- Warm ivory, charcoal actions, and restrained teal orientation.
- A real circuit leads; surrounding chrome supports the work.
- Workhorse operational type, serif arrivals and learning, purposeful technical metadata.
- Quiet bordered panels and compact rows, with hardware artwork kept authentic.

Sources: `PRODUCT.md` owns product constraints; `web\css\workbench.css` owns these visual values. Frontmatter is normative for the captured light-root tokens; names mirror CSS custom properties without `--`, or the selectors mapped below. `web\index.html`, `web\js\boards.js`, and `web\js\workbench.js` evidence the built structure, previews, and presentation adapters. Existing shell CSS still owns mechanics and layout. `.impeccable\design.json` extends this record with depth, motion, media queries, and eight component specimens.

## Colors
### Primary
Charcoal ink carries primary actions. The sampled `--bench-teal` and readable `--bench-teal-ink` remain distinct. `--acc` resolves to teal ink, with `--acc-bg` supplying selected-state fill.

### Neutral
Paper is the page; raised surfaces hold controls and panels; low and hover tones separate neighboring layers. Ink, secondary, and muted tokens supply the text hierarchy; rule tokens supply boundaries.

### Semantic States
`--ok`, `--warn`, and `--err` distinguish runtime and result states alongside labels.

Preserve the stylesheet's `[data-theme="dark"]` overrides, canvas/grid colors, syntax colors, and saved theme choice; the light frontmatter does not replace them.

**The Accent Discipline Rule.** Charcoal carries primary action; teal orients selection, links, and useful technical metadata. Runtime and result colors keep their own semantic meanings.

## Typography
`--bench-sans` uses the locally shipped Inter variable font (verified weight axis 100–900), with system fallbacks. It owns controls, prose, project and board names, and dialogs. The existing serif stack is reserved for arrival and teaching headings; use its regular weight rather than an artificial medium. JetBrains Mono belongs to code, pin tables, and numeric instrument readouts, not ordinary parts labels or board descriptions.

The shared `--type-*` roles use rem units against a 100% root, respecting browser text-size preferences:
- Display: responsive 32–44px serif, regular, 1.18 leading. Mobile uses 32px with balanced wrapping.
- Title: 24px/1.3 sans, semibold; section: 18px/1.4 sans, semibold. Adjacent heading roles are distinguished by scale and surrounding space.
- Prose: 16px/1.65 in Home, examples, account dialogs, learning, guided builds and About. Keep ordinary reading within 45–68ch; narrow panels wrap naturally. Dense general app surfaces use 15px/1.55.
- Controls: 14px/1.4 medium; labels: 13px/1.5; captions: at least 12px/1.5. Do not shrink prose or metadata again at phone widths.
- Featured circuit titles use 26–32px/1.25 sans with restrained -.02em tracking. Home board names use 16px semibold; larger board pickers use 20–22px sans.
- Learning headings retain 28–30px serif titles and 24px serif sections. Body leading rises to 1.7 for longer learning passages.

Code uses one shared `--code-size` and `--code-line`: 14px/1.65 desktop and 16px/1.65 touch. The textarea, highlight layer and gutter derive line metrics from the same values. Tiny markings inside authentic hardware SVGs remain artwork, not UI copy; preserve their footprints and the existing syntax-color exceptions.

**The Workhorse Type Rule.** Inter supports the operation; serif marks arrival and learning; mono identifies actual code and data. Avoid decorative all-caps or wide tracking in mobile controls. Keep the same roles, contrast hierarchy and reading rhythm in the saved dark theme. Existing assets use `font-display:swap`; do not add font downloads or unused weights to change the atmosphere.

## Layout
- `header#top` is 58px high. The Classic desktop main grid uses 10px padding and 8px gaps around a flexible circuit center; baseline `--palW` and `--sideW` remain 228px and 264px.
- Home caps at 1200px, with desktop padding of 30px 36px 24px. A compact welcome precedes one large current/starter circuit, with action and project copy alongside the preview. The board shelf follows rather than competing as the main attraction. Saved shortcuts come from actual device projects, not placeholder cards.
- The Home shelf has three equal columns with 12px gaps: ESP32, Pico, and the existing Pico W layout variant when the Pico feature is enabled. Keep Pico W's browser-simulation/radio-not-emulated limitation visible. Its presence does not introduce another board family or firmware backend.
- At `max-width:1180px`, chrome compacts. In the shared non-phone Classic/Night editor at 901–1180px, the palette is 184px and inspector 224px. The actual minimap canvas moves into an in-flow inspector overview (100px high), rather than floating over the circuit. It returns to its canvas anchor on wider or phone layouts, retains the existing map visibility and view-mode behavior, and creates no saved preference.
- At `max-width:720px`, Home stacks the circuit preview above its action/copy, the shelf becomes compact image-and-copy rows, and saved shortcuts and inspiration become single-column lists. Larger arrival pickers outside Home retain their own board-card scale: two desktop columns with 24px gaps and 210px artwork areas, stacking on small screens.
- Phone mechanics remain gated by `body.m.bench-nav`: `#benchPhone`, `.m-sheet`, and `#benchOutputTabs` retain drawers, output tabs, and safe-area spacing. Do not substitute width-only routing for the existing mobile shell.
- Home offers a starter, example discovery, and direct editor entry without a compulsory onboarding flow. The Home link remains visible in desktop navigation and the mobile More sheet starts with Home and example shortcuts. Background editor panes remain laid out but are not visible or focusable while Home is showing.
- The Classic/Night toolbar keeps Run and Stop at hand; existing Restart and Reset controls move into More with their original handlers and descriptive labels. Optional shells retain their own mechanics.
- Shared example tables retain board tabs, complete circuit previews, and search, with a second lightweight filter for experience level. Board tabs and filters remain together when the example dialog scrolls. Empty results explain how to recover.
- The optional **Learn this board** entry uses an outlined teal button with the guide icon. In the lesson, labels sit outside the straight-on board image, connected to the hardware by fine leaders; selections emphasize the label and reveal a short explanation without covering the hardware.
- Project and account dialogs use the same material, heading scale, and spacing as the bench. Project management keeps its title and actions above an independently scrollable list; phone project actions wrap instead of squeezing.
- The coarse-pointer/720px query raises general controls to 44px and inputs to 16px text; the phone navigation buttons are at least 48px high.

## Elevation & Depth
Thin real borders and warm tonal layers define surfaces. Main Classic panels and the featured studio container are quiet bordered surfaces, not individually lifted tiles. `--bench-shadow` feeds `--sh1`/`--sh2` for canvas tools, board-card hover, notifications, and optional-shell cards; `--bench-dialog-shadow` feeds `--sh3` for dialogs, menus, and learning sheets. Preserve their dark-theme overrides; exact shadow strings live in the sidecar.

The featured Home starter uses static first-party 3D circuit renders for Blink and Pico Blink, with the corresponding circuit SVG as fallback; it is not a live Home 3D scene. Current/saved projects use their actual project SVG, never a substituted starter render. Saved SVGs are absolutely bounded inside the artwork well, separate from the heading and caption; circuit art must not overlap metadata.

Board-shelf product images remain transparent first-party renders of existing simulator meshes, with canonical SVG fallback and fixed dimensions. `web\tools\render-board-previews.cjs` regenerates board previews from a local frontend. The live editor's 3D studio inherits the light/dark workbench surface colors; switching theme preserves the camera and circuit. Hardware material gradients, physical shadows, and functional signal effects remain part of the simulator's authentic artwork, not a decorative treatment to spread across UI chrome.

Notifications share one stacked host instead of overlapping fixed-position messages. Their short entrance and product-image fades respect reduced motion. Chrome and ordinary buttons remain unshadowed.

## Shapes
General operational buttons and fields use 10px corners. Primary studio actions also use 10px; the primary Run action retains its pill. Main Classic panel/stage/dock framing, code containers, canvas tool surfaces, and compact Home shelf choices use 12px; the large Home studio uses 20px. Output tabs are flat, square-edged controls, not pills.

Preserve the purposeful local exceptions: larger arrival-picker board choices (26px), operational dialogs and learning containers (22px), phone navigation (24px outer, 16px buttons), example level tags and selected phone controls with their existing pill forms. `--r1`/`--r2`/`--r3` are existing aliases, not a mandate to replace every local radius.

## Components
- `button-primary` captures the header Run action: charcoal pill, 36px desktop height, 0 20px padding, and 94px minimum width. The underlying primary class remains pill-shaped; `studio-action-primary` captures the featured Home override with 10px corners, 44px height, and 11px 16px padding. `button` maps to shared 10px secondary controls. Preserve Run/Stop labels, error-colored Stop/running controls, disabled opacity, and busy treatment.
- `pal-search-input` maps to `.pal-search input` plus shared input rules; its surrounding search area uses the captured padding.
- `board-choice` retains the larger arrival-picker frame, not the compact Home shelf. `board-shelf-choice` captures Home's 12px frame and padding, small own-board artwork, sans name, and restrained metadata. The selected Home board uses the existing teal boundary and soft fill. Sidecar board specimens show frames only, not fabricated replacement artwork.
- The Parts library is a set of collapsible, counted drawers. A warm specimen well holds each component; beside it are a mixed-case name and a searchable value, connection count or function. No faux inventory numbers. A focused desktop row shows an add affordance; guest locks remain identifiable. The phone carousel keeps a single centered “Tap to add” cue, with no perspective distortion or dimming of adjacent labels.
- The circuit’s Parts list reuses the specimen wells in a ruled table. Component and note share one cell, tabular quantities align to the right, and sourcing links stay separate from the copy action. The table adapts to the dock’s width rather than assuming a desktop viewport. Illustrations are static simulator renders or first-party catalog SVGs; only the circuit determines actual values and quantities.
- `tabs-button-on` maps to `.tabs button.on`: transparent surface, ink label, and a 2px active teal underline within a 44px tab strip. Preserve the distinct soft-fill selections in phone output controls and optional shells rather than applying the desktop underline everywhere.
- `example-level-tag` captures the existing quiet, noninteractive pill. Example-board tabs and experience filters retain their selected fill, board counts, search, sticky tools, and recovery states.
- Keyboard focus is a 2px accent outline with 3px offset; `.codewrap:focus-within` uses 2px offset. Preserve readable contrast and labeled controls.
- Button transitions use `--t`; presses move down 1px. The running dot does not pulse. Preserve the existing reduced-motion query: remove the specified transitions/animations and board rotation, and use automatic scrolling.

**The True Preview Rule.** Starter artwork depicts its real starter circuit; current/saved artwork comes from the actual project SVG and stays inside its artwork well. A preview failure is an honest unavailable state, never permission to show a different circuit.

## Do's and Don'ts
**Do:**
- Do keep the board/circuit central, advanced tools reachable, and direct editor access available.
- Do preserve simulator, wiring, inspector, schematic, 3D, output, board lessons/comparison, guided circuit building, authentication, guest restrictions, local saves, explicit account snapshots, import/export, and saved interface/theme settings. Quiz and assembly games are intentionally excluded.
- Do distinguish ESP32 server-compiled Arduino C++, browser JavaScript, circuit-only mode, and Pico browser simulation.

**Don't:**
- Don't replace Circuit Lab's own SVG/3D assets, identity, content, or legal attribution with reference-site assets.
- Don't change backend contracts, project formats, supported boards, or the framework-free stack for visual consistency.
- Don't add invented hardware, performance, pricing, or capacity claims, or turn the bench into a dashboard.
