# ADR-0005: Find the Part and Assemble & Solder

Status: Proposed with Phase 3 (2026-12-02)

## Problem
Phase 3 adds two exercises on the procedural boards. They are teaching tools, not simulation. The risk is that a game invents facts, or that an animation looks like an electrical result.

## Decisions
1. **Quiz content comes only from `Board3DSchema`.** A part's scenario is a new optional `callout.ask`. What a wrongly clicked part "really is" is its existing `callout.title` and `callout.body`. Pin scenarios are rules over the schema's pin kinds, roles, and notes, and a rule is asked only on a board that has a matching pin. `lab3d/quizbank.js` is pure and has no drawing in it.
2. **Find the Part drives the existing explorer.** The explorer gains `setChallenge(fn)`: every pick (3D click, callout, list button) goes to the challenge, the info card stays shut, and the callout badges are hidden because they name the parts. No second 3D view is made for it.
3. **The assembly rules are a model with no drawing: `lab3d/assemblymodel.js`.** It decides what can be placed, which way round, in what order, and when the board is finished. The 3D view asks it first and draws only what it accepted. A joint is drawn after `solder()` returns ok; an LED is lit only inside a QC run that `qc()` passed.
4. **Assemble & Solder owns its own WebGL context.** It is made on entering the exercise and released on leaving it, together with every mesh, buffer, and listener. Switching exercise, tab, or board calls `leave()`.
5. **The board builder draws pieces.** `buildBoard(schema, ctx, opts)` can draw the bare board, one part, or one header row, so the assembled board is the same geometry as the explorer's.
6. **Power On QC is labelled as a scripted check.** It lights the board's LEDs in sequence after the model's checks pass. It runs no firmware, and the panel says so.
7. **The assembly view is a bench (rebuilt 2026-12-03).** The board sits in a holder on a work mat, and the kit lies in a 3D tray beside it. Each kit part is the same geometry the explorer draws, carried on a pivot between the tray, the hand, and the board. The exercise opens by taking the finished board apart into the tray (skipped with reduced motion). The files are split by job: `lab3d/assemblybench.js` (scenery), `hud/assemble.js` (the exercise), `hud/assembleinput.js` (pointer and keyboard), `hud/assemblepanel.js` (the panel).
8. **The build is guided but not forced.** The model lists the kit lowest part first, headers last, and `step()` names the first unfinished part. The view rings that part in the tray and the next pad on the board. Working out of order is allowed and is not a slip. Hint and Auto-place next are counted by the model and reported in the QC summary. Challenge mode removes the rings, the hints, and auto-place.
## Simplifications, stated in the UI or here
- Pads per part are reduced: two per small part and four for the module. A pin header has one joint per pin; while the iron is held down it moves on to the next pin of the row.
- The small passives (capacitors, resistors, the inductor) are on the bare board already, as on a real kit, and the panel says so.
- Polarity is by part kind (LED, chips, the regulator, USB, the module), since the schema has no per-part polarity field.
- "Auto-place next" does one whole step (place the next part the right way round and solder it), like "Wire it for me" in missions. Each use is counted and shown in the result.
- The holder, tray, mat, iron, and solder wire are scenery with no model behind them. The clock measures time on the exercise, nothing physical.
- The quiz and the assembly view are desktop layouts; on a phone the panel flows under the board.
