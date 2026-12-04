// End-to-end journeys against the real web app. One Chromium worker: the journeys share a browser slot
// with other local work, and the Studio journey hands its exported package to the Library journey.
import { defineConfig, devices } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:5180';

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: /.*\.spec\.ts$/,
  // Results live outside the repository so a run never leaves files to commit.
  outputDir: process.env.E2E_OUTPUT_DIR ?? path.join(os.tmpdir(), 'together-e2e'),
  globalSetup: './tests/e2e/support/slot.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['github'], ['list']] : [['list']],
  use: {
    baseURL: BASE_URL,
    headless: true,
    acceptDownloads: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run dev',
    url: BASE_URL,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
