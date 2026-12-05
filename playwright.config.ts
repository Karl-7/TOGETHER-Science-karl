// End-to-end journeys against the real web app. One worker: the journeys share a browser slot with other
// local work, and the Studio journey hands its exported package to the Library journey.
//
// `npx playwright test` runs the fast desktop Chromium suite only. The other projects run by name:
//   --project=mobile          phone, 390 x 844, touch (Chromium emulation)
//   --project="mobile-*"      also 360 x 780 and 320 x 640 phones, plus 700 px (top of the phone layout)
//   --project=desktop-wide    1440 x 900 desktop Chromium
//   --project=webkit          desktop WebKit; --project=webkit-mobile for an iPhone-sized WebKit
//   --project=firefox         desktop Firefox (only listed when a matching Firefox build is installed)
//   --project=audit           responsive audit of every route at 11 widths (report in the private shots folder)
//   --project=offline         offline journey against a production preview build (E2E_PREVIEW_URL, default :5181)
// Phone projects use real mobile emulation (isMobile, touch, device scale factor), not a narrow window.
import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test';
import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:5180';
const PREVIEW_URL = process.env.E2E_PREVIEW_URL ?? 'http://localhost:5181';

// Only list the named projects when one is asked for, so the default run stays the quick desktop suite.
// The flag is copied into the environment so worker processes resolve the same project list.
const argv = process.argv.join(' ');
if (/--project[= ]/.test(argv) || /(^| )--list( |$)/.test(argv)) process.env.E2E_NAMED_PROJECTS = '1';
const named = process.env.E2E_NAMED_PROJECTS === '1';

/** A browser build already on this machine, newest first (no downloads). */
function installed(prefix: string, exe: string[]): string | undefined {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH ?? path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  if (!existsSync(root)) return undefined;
  const dirs = readdirSync(root).filter((d) => d.startsWith(`${prefix}-`)).sort((a, b) => Number(b.split('-').pop()) - Number(a.split('-').pop()));
  for (const d of dirs) {
    const file = path.join(root, d, ...exe);
    if (existsSync(file)) return file;
  }
  return undefined;
}

/** Playwright's own WebKit if present; otherwise an older installed build (it speaks the same protocol on Windows). */
function webkitExecutable(): string | undefined {
  try {
    const own = require('playwright-core').webkit.executablePath() as string;
    if (own && existsSync(own)) return undefined;
  } catch {
    /* fall through to a local build */
  }
  return installed('webkit', ['Playwright.exe']);
}

/** Firefox needs the exact build this Playwright version expects; older builds fail on context creation. */
function firefoxAvailable(): boolean {
  try {
    return existsSync(require('playwright-core').firefox.executablePath() as string);
  } catch {
    return false;
  }
}

const phoneUA = devices['Pixel 7'].userAgent;
const phone = (width: number, height: number) => ({
  ...devices['Desktop Chrome'],
  viewport: { width, height },
  screen: { width, height },
  userAgent: phoneUA,
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 3,
});

// Specs that only make sense in their own project.
const AUDIT = /audit\/.*\.spec\.ts$/;
const MOBILE = /mobile\/.*\.spec\.ts$/;
const OFFLINE = /offline\/.*\.spec\.ts$/;
// The course bundle plays every experiment; it runs on desktop-wide (1440 x 900) and mobile (390 x 844) only.
const COURSE = /20-course-bundle\.spec\.ts$/;
const PHONE_SENSORS = /21-phone-sensors\.spec\.ts$/;
// Every experiment played to a win by touch; runs on desktop-wide only.
const GOALS = /22-free-play\.spec\.ts$/;
const DESKTOP_IGNORE = [AUDIT, MOBILE, OFFLINE, COURSE, PHONE_SENSORS, GOALS];

const projects: PlaywrightTestConfig['projects'] = [
  { name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: DESKTOP_IGNORE },
];

if (named) {
  const wk = webkitExecutable();
  projects.push(
    { name: 'mobile', use: phone(390, 844), testMatch: [MOBILE, COURSE, PHONE_SENSORS] },
    { name: 'mobile-360', use: phone(360, 780), testMatch: MOBILE },
    { name: 'mobile-320', use: phone(320, 640), testMatch: MOBILE },
    { name: 'mobile-700', use: phone(700, 1000), testMatch: MOBILE },
    { name: 'mobile-landscape', use: phone(844, 390), testMatch: MOBILE },
    {
      name: 'desktop-wide',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
      testIgnore: [AUDIT, MOBILE, OFFLINE, PHONE_SENSORS],
    },
    { name: 'audit', use: { ...devices['Desktop Chrome'] }, testMatch: AUDIT, timeout: 30 * 60_000 },
    { name: 'offline', use: { ...devices['Desktop Chrome'], baseURL: PREVIEW_URL }, testMatch: OFFLINE },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'], launchOptions: wk ? { executablePath: wk } : {} },
      testIgnore: DESKTOP_IGNORE,
    },
    {
      name: 'webkit-mobile',
      use: { ...devices['iPhone 13'], launchOptions: wk ? { executablePath: wk } : {} },
      testMatch: MOBILE,
    },
  );
  if (firefoxAvailable()) projects.push({ name: 'firefox', use: { ...devices['Desktop Firefox'], launchOptions: {} }, testIgnore: DESKTOP_IGNORE });
}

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
    // Chromium flags. WebKit and Firefox projects replace launchOptions with their own.
    launchOptions: { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] },
  },
  projects,
  webServer: {
    command: 'npm run dev',
    url: BASE_URL,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
