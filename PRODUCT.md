# Open Source Box

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Beginners learning electronics, with direct editor access for experienced users.
Visitors build, wire, edit, run, and save circuits on desktop or mobile without a
physical board.

## Product Purpose

A functional electronics workbench, not a visual board catalogue. The circuit
solver, editable code, and firmware/runtime output are the primary experience.

## Capabilities and Constraints

- ESP32 Arduino C++ compiles on the server and executes in the existing virtual
  ESP32. Browser JavaScript and circuit-only modes remain distinct.
- Raspberry Pi Pico uses the existing browser simulation; it is not an additional
  server firmware backend.
- Keep placement, wiring, supported parts, inspector, schematic, 3D view,
  serial/network/scope output, warnings, and keyboard shortcuts.
- Keep examples, missions, lessons, quizzes, comparison, authentication, guest
  access restrictions, local saving, explicit account snapshots, and import/export.
- Preserve project formats, backend contracts, current framework-free stack,
  board artwork, and saved interface/theme preferences.

## Brand Commitments

The product is Open Source Box (opensourcebox.com), renamed from ESP32 Circuit Lab in December 2026. It is not ESP32-only: it supports ESP32 and Raspberry Pi Pico, with more boards planned. Keep that name, the content, board assets, and legal attribution. The
user-selected visual reference is https://robotics-lab-app.vercel.app: warm,
tactile, board-first presentation, not its branding or additional capabilities.

## Evidence on Hand

The live simulator, existing SVG/3D part renderers, board metadata, learning
content, project persistence tests, and frontend browser tests are available.
No new performance, hardware-support, or deployment claims are authorized.

## Product Principles

- Circuit functionality must survive visual changes.
- Make starting approachable without obstructing experienced users.
- Distinguish simulation modes, status, errors, and access restrictions.
- Keep advanced controls reachable, not permanently visible everywhere.

## Accessibility & Inclusion

Readable contrast, visible keyboard focus, labeled controls, touch-friendly
targets, responsive drawers, and reduced-motion behavior are required.
