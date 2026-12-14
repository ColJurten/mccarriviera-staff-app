import { defineConfig, devices } from '@playwright/test';
import process from 'node:process';

// Failure page snapshots can contain enrollment keys or backup codes.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = '1';

const baseURL = process.env.STACK_BASE_URL ?? 'https://localhost';
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  retries: 0,
  workers: 1,
  use: { baseURL, trace: 'off', screenshot: 'off', video: 'off' },
  projects: [
    {
      name: 'phone',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        hasTouch: true,
      },
    },
    {
      name: 'laptop',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 1000 },
      },
    },
  ],
});
