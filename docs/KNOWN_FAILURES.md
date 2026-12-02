# Known test failures inherited by `release/glass-hud`

`release/glass-hud` was branched from `73eb652` (the tip of `release/warm-workbench`). The tests below fail **the same way on that untouched base commit**. None of them exercise the Glass HUD (`?ui=6`), and no Glass HUD change touches the code they test.

Checked on 2026-12-02 by running the same suites in a separate worktree at `73eb652`: 5 of 46 smoke tests and 6 of 14 legacy tests failed there, the same tests as on this branch.

## How they are handled

Each test, except the two axe entries, calls `inherited('<what fails>')` from `web/tests/e2e/inherited.ts`. The test still runs. Playwright counts the failure as expected, so the suite is green. If the defect is fixed, the test starts passing and Playwright reports that as a failure, so the mark has to be removed with the fix.

A red `Browser persistence` job on this branch now means a new regression.

A limit of this approach: while a test is marked, a second, new failure inside the same test is also counted as expected. The marked tests all exercise the older interfaces (`?ui=3`, `?ui=4`, the UI2 phone sheet), which this branch does not change. The two `axe.spec.ts` entries do not have this limit: they remove the one known violation by name and still fail on any other.

## The list

| Test | In CI | What fails |
|---|---|---|
| `pico-blink.spec.ts` — Studio Dark lists the Pico and can start a blank Pico project | smoke | `html[data-theme]` is `light`; the test expects `dark` |
| `storage-full.spec.ts` — storage alert stays off the More sheet at 390 | smoke | the storage alert overlaps the More sheet |
| `ui4-night.spec.ts` — Night Bench loads at 1440 with the copper primary | smoke | the Run button's `background-image` is `none` |
| `ui4-night.spec.ts` — Night Bench fits a 390px phone, including the more sheet | smoke | `#mIgnite` measures 0×0 |
| `ui4-night.spec.ts` — a phone compile status keeps the full sentence | smoke | status colour is `rgb(46,132,140)`; the test expects `rgb(30,14,4)` |
| `axe.spec.ts` — axe stays clear in dark at 1280 | no | `#bBoards` fails `label-content-name-mismatch` |
| `axe.spec.ts` — axe stays clear in light at 1280 | no | the same |
| `header-fit.spec.ts` — UI2 mobile More sheet exposes Sign in and Sign out | no | `#ui2Pop` has no Sign in button |

The README section on the warm workbench says first visits default to light and that the older interfaces "switch layouts, not the shared warm design". Several of these tests assert the earlier dark and copper styling, so they may be out of date rather than showing defects. That has not been decided: it belongs to whoever owns `release/warm-workbench`.

## Not failures of the code: need branded Chrome

Three `header-fit.spec.ts` tests launch `channel: 'chrome'` and fail at launch on a machine without Google Chrome installed (`Chromium distribution 'chrome' is not found`). They are not in CI. Run them after `npx playwright install chrome`.

- header controls stay inside the client width
- connection dot stays inside the header from 320 to 2560
- header name stays together after copy and rename

## Intermittent on the base commit

`axe.spec.ts` — axe stays clear in dark at 390: fails about half the time with `color-contrast` on `button[data-bench="circuit"] > span`, the phone bar of the warm workbench. Six runs each on 2026-12-02 gave 3 failures on this branch and 3 at `73eb652`. It is not marked, because an expected-failure mark cannot describe a test that sometimes passes. It is not in CI.

## Python tests that fail on the base commit

Neither is in the CI list (`.github/workflows/regression.yml`). Both fail the same way at `73eb652`.

| Test | What fails |
|---|---|
| `web/tests/staging_test.py` — `test_noindex_only_when_staging` | the page has no `data-cl-env="staging"` attribute |
| `web/tests/status_strip_test.py` — `test_page_keeps_app_at_93_and_loads_the_strip_only_when_on` | the test pins `js/app.js?v=105`; the page was already past that version |
| `web/tests/compile_guard_test.py` — 6 failures and 1 error | fails the same way at `73eb652` on a machine with no QEMU binary; not re-checked on a machine that has one |

## Removing an entry

Fix the defect or correct the test on the branch that owns it, delete the `inherited(...)` line, and delete the row here.
