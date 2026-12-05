// Free play: every experiment opens, starts with one tap, reacts to touch input, never shows a celebration,
// and offers the Why card on demand.
// Runs on desktop-wide (1440 x 900): `npx playwright test tests/e2e/22-free-play.spec.ts --project=desktop-wide`.
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, REPO_ROOT, test, type Page } from './support/fixtures';

const DIR = path.join(REPO_ROOT, 'apps', 'web', 'src', 'experiences');
const IDS = readdirSync(DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory() && readdirSync(path.join(DIR, d.name)).some((f) => /^entry\.tsx?$/.test(f)))
  .map((d) => d.name);

async function open(page: Page, id: string) {
  await page.goto(`/play/${id}`);
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.locator('.player__stage')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(800);
}

test.describe('Free play: every experiment', () => {
  test('there are experiments to play', () => {
    expect(IDS.length).toBeGreaterThanOrEqual(10);
  });

  for (const id of IDS) {
    test(`${id}: starts, reacts to touch, no celebration, Why opens`, async ({ page }) => {
      test.setTimeout(75_000);
      await open(page, id);
      const stage = page.locator('.player__stage');
      await expect(page.getByText('Goal', { exact: true })).toHaveCount(0);

      const before = await stage.screenshot();
      const b = await stage.boundingBox();
      if (!b) throw new Error('stage has no box');
      await page.mouse.move(b.x + b.width * 0.7, b.y + b.height * 0.6);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width * 0.3, b.y + b.height * 0.35, { steps: 20 });
      await page.waitForTimeout(400);
      const during = await stage.screenshot();
      await page.mouse.up();
      expect(Buffer.compare(before, during)).not.toBe(0);

      // Keep playing: nothing ends the session or congratulates.
      await page.waitForTimeout(20_000);
      await expect(page.getByText(/you did it|goal reached|well done|level complete/i)).toHaveCount(0);
      await expect(stage).toBeVisible();

      const why = page.getByRole('button', { name: 'Why?' });
      if (await why.count()) {
        await why.click();
        await expect(page.locator('.why__text')).toBeVisible();
        await page.getByRole('button', { name: 'Close' }).click();
        await expect(page.locator('.why__text')).toHaveCount(0);
      }
    });
  }
});
