# ADR-0006: Learn this board, and board comparison

Status: Proposed with Phase 4 (2026-12-02)

## Problem
Phase 4 adds a learning page (`#learn`) and a comparison page (`#compare`). Both state facts about hardware and about what the lab emulates. A second, hand-written copy of either would drift from the board models and from the capability map.

## Decisions
1. **One pure data module, `lab/boardspecs.js`.** It holds the hardware facts that are in no other file (CPU, clock, memory, PWM, PIO), each with its datasheet source, plus the power path and the filter and chip definitions. It has no DOM and is unit tested.
2. **Counts are read, not written.** ADC and PWM pin counts come from the board schema. Example counts come from `Boards.count`. Mission counts come from `Missions.forBoard`. With no list to read, the cell says "Not available".
3. **Pin filters are rules over the schema's `kind` and `roles`.** A pin added to a board file appears under the right filters with no other change.
4. **"In the lab" always comes from `LabCapabilities`.** The emulation matrix is that list for the board. A comparison cell shows the hardware fact first and the lab's status for it second. A new record, `pico.pwm`, was added because the JavaScript runtime does provide `analogWrite`.
5. **Learn drives the existing explorer.** The explorer gains `onPick(fn)`, so a pin clicked on the board is selected in the documents, and `select(..., { silent })`, so a pin chosen in the documents does not echo back. The pulse is the explorer's existing ring. The board keeps its own side of the screen; the documents never cover a selected pin.
6. **Compare stops the 3D view.** The table covers the stage, so the explorer does not render behind it.
7. **The legacy lesson dialog is kept, behind "Lesson notes".** It no longer opens by itself in the HUD, and closing it stays on Learn. The legacy compare dialog is replaced in the HUD by the new page.
8. **Start Guided Mission uses the lab's own mission code.** It opens the first mission the visitor may open for that board through `Missions.open`, then shows the Missions panel with the lab's own button.

## Definitions stated in the UI
- "Beginner Friendly" means the lab has at least one Easy guided mission for the board.
- A chip matches on the real hardware. Where the lab does not fully emulate that feature, the result line says so.
- Power stages that are too small to be on the 3D model (the diodes) are listed and marked "not on the model".
