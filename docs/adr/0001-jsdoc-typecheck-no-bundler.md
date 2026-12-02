# ADR-0001: Type safety through JSDoc and `tsc --checkJs`, with no build step

Status: Approved (2026-12-02)

## Problem
The Glass HUD work needs typed contracts for `LabStateBridge` and `Board3DSchema`. The site has no bundler: `web/` is served as plain scripts with `?v=N` cache-busting.

## Constraints
- The deployment model stays as it is: files are copied into the container and served as they are.
- New dependencies are kept to a minimum.

## Alternatives
1. A TypeScript build (tsc or a bundler emitting JS). Real `.ts` sources, but it adds a build step, an output directory, and a deploy change.
2. JSDoc annotations in `.js` files, checked by `tsc --noEmit --checkJs --strict`. No emitted files.
3. No type checking.

## Decision
Option 2. Contracts live in `web/js/lab/types.d.ts` (ambient namespace `Lab`, never served). `tsconfig.json` checks only `web/js/lab`, `web/js/lab3d`, and `web/js/hud`. `npm run typecheck` runs it.

## Trade-offs
- The vendored THREE r134 global is declared as `any`, so calls into three.js are not checked. Our own contracts are.
- Legacy files are outside the check. Bringing them in would be a separate decision.
- One new devDependency: `typescript` 5.6.3 (Apache-2.0). Development only; nothing ships to the browser.
