import { test as base, expect } from '@playwright/test';

// Playwright 1.65 also attaches ARIA snapshots to individual matcher failures,
// independently of its automatic page snapshot. Drop those before reporters
// and the error-context writer can retain enrollment/backup material.
base.afterEach(async ({ page }, info) => {
  if (info.errors.length)
    await page.evaluate(() => document.body.replaceChildren()).catch(() => {});
  for (const error of info.errors)
    delete (error as { errorContext?: string }).errorContext;
});
export const test = base;
export { expect };
