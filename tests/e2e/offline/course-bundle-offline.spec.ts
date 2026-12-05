// Offline course bundle: once the app has loaded online, a course page and experiments that were never opened
// while online must still start with the network gone. The service worker precaches every chunk reachable from
// the app shell (lazy experience chunks included), so none of these loads should fail.
import { expect, test, type Page } from '../support/fixtures';

const COURSE = '/course/mixing-matter';
// Neither experiment is visited while online: the offline run depends on the precache alone.
const EXPERIMENTS = ['/play/pour-3d', '/play/titration-3d'];

/** Resolves once the service worker controls this page (it claims clients only after precaching finishes). */
async function waitForWorkerControl(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: 60_000 });
}

test.describe('Course bundle works offline once loaded', () => {
  test('a course and unvisited experiments start with the network off', async ({ page, context }) => {
    test.setTimeout(180_000);

    await page.goto('/');
    await expect(page.locator('a.tile').first()).toBeVisible();
    await waitForWorkerControl(page);

    // Only now go offline: every request from here on must be answered from the service worker's caches.
    await context.setOffline(true);

    const failures: string[] = [];
    page.on('requestfailed', (req) => {
      if (req.url().includes('/assets/') || req.url().includes('/play/') || req.url().includes('/course/')) {
        failures.push(`failed: ${req.url()} (${req.failure()?.errorText ?? 'unknown'})`);
      }
    });
    page.on('response', (res) => {
      if (res.url().includes('/assets/') && res.status() >= 400) failures.push(`HTTP ${res.status()}: ${res.url()}`);
    });
    page.on('pageerror', (err) => failures.push(`pageerror: ${err.message}`));

    await page.goto(COURSE);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(`a.xcard[href="${EXPERIMENTS[0]}"]`)).toHaveCount(1);

    for (const route of EXPERIMENTS) {
      await page.goto(route);
      // Touch is pre-selected, so Start alone begins the experiment.
      await expect(page.getByRole('button', { name: 'Start' })).toBeVisible({ timeout: 20_000 });
      await page.getByRole('button', { name: 'Start' }).click();

      const stage = page.locator('.player__stage');
      await expect(stage).toBeVisible({ timeout: 20_000 });
      const surface = (await stage.locator('canvas').count()) > 0 ? stage.locator('canvas').first() : stage.locator('svg').first();
      await expect(surface).toBeVisible({ timeout: 20_000 });
    }

    expect(failures, failures.join('\n')).toEqual([]);
    await context.setOffline(false);
  });
});
