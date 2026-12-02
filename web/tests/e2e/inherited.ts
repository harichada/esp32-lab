// Failures this branch inherited from its base commit, 73eb652 (release/warm-workbench).
// Each one fails the same way on the untouched base; docs/KNOWN_FAILURES.md has the evidence and the owner.
//
// A test marked with inherited() still runs. Playwright counts its failure as expected, so the suite is
// green, and reports it as a failure the day it starts passing, so the mark cannot outlive the defect.
import { test } from '@playwright/test';

export const BASE = '73eb652';

export function inherited(why: string): void {
  test.fail(true, `Inherited from base ${BASE}, see docs/KNOWN_FAILURES.md: ${why}`);
}
