# Afterglow skin

A misty blue-black space, one amber accent, big light type, a mono HUD and dark glass panels, for Open Source Box:
microcontroller circuits (ESP32, Raspberry Pi Pico, more boards coming).

## Switch

| Setting | Effect |
|---|---|
| `SIM_THEME` unset (default), `off` or any other value | Every page is served byte-for-byte as before. No meta tag, no stylesheet, no script. |
| `SIM_THEME=afterglow` | The lab page gets `<meta name="skin" content="afterglow">` first in `<head>` and `css/afterglow/afterglow.css` + `js/afterglow/skin.js` last in `<head>`. Help pages and notices get the same stylesheet; the 404 page uses its Afterglow copy. |
| `?skin=off` in the address | Turns the skin off for that visit only. |
| `?gl` / `?static` | Home page only: force the three.js scene (testing on a software renderer) / force the poster. |

Rollback: unset `SIM_THEME` and restart. No code rollback is needed.

## Files

- `tokens.css`: Afterglow colours and type, and the remap of `--bench-*`, `--hud-*`, `--h-*` (home) and `--x-*` (examples, parts).
- `components.css`: buttons, inputs, glass bar and panels, dialogs, toasts, focus ring.
- `screens.css`: per-screen fixes, one block per screen of the plan.
- `home.css`: the home page scene stage (poster, canvas, vignette, HUD) and glass home cards.
- `pages.css`: help pages and notices.
- `compact.css`: desktop workbench (Glass HUD) only. Shorter top bar and project row; the project row's own "Sign in" is hidden because the top bar has one; the canvas tools are icon-only (the words remain as names and tips) and sit in the project row when they fit there. `js/hud/workbench.js` moves them when `--hud-tools-place` is `row` and puts them back on the canvas when the row has no room.
- `../../js/afterglow/skin.js`: sets `data-skin="afterglow"`, keeps the room dark, and boots the scene on the home page only.
- `../../vendor/afterglow/scene.min.js`: the scene (three.js r170 bundled, MIT, see `THREE_LICENSE.txt`); source in `scene.src.js`.
- `../../fonts/HankenGrotesk-var.woff2`: Hanken Grotesk (SIL OFL 1.1, see `LICENSE-HankenGrotesk.txt`). JetBrains Mono is the one already in `fonts/`.
- `../../img/afterglow/poster-*.webp`: the still poster for no WebGL, software renderers, low-power devices and reduced motion.

Every rule is scoped to `html[data-skin="afterglow"]` (a test checks this). Wires, LEDs, part and breadboard artwork,
the 3D scene materials and the code syntax colours are never targeted. The Tidy schematic stays the default.
The light/dark switch is hidden while the skin is on, because Afterglow has no light version.

## The home page: the Afterglow landing (round 2)

With the flag on, the home page is the design itself: `web/afterglow/index.html`, `landing.css` and `landing.js`
are built 1:1 from `circuitlab-design/H_afterglow.html` (only asset paths, links and the product name change).
`js/afterglow/skin.js` shows it in a full-screen frame over `#home` while the home page is open; its links call
`AfterglowSkin.go()` to open the editor, the Examples browser, Boards, Sign in or one example. The server only
serves `/afterglow/` while `SIM_THEME=afterglow`. No WebGL, a software renderer, low-power hints and reduced
motion get the design's still poster; `?gl`, `?static` and `?capture` pass through for testing.

`language.css` carries the design language onto the app screens: the misty blue-black room, dark frosted glass
with hairlines, white pill primary buttons, glass ghost pills, one amber accent and mono HUD labels.
