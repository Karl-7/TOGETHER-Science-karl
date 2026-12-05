// Journey 30: every route of the earlier version redirects to Home.
import { expect, test } from './support/fixtures';

const RETIRED = [
  '/library', '/library/old-page', '/studio', '/studio/mechanics.pendulum-period', '/classroom', '/kits', '/evidence', '/atlas', '/compare',
  '/sandbox', '/setup/mechanics.pendulum-period', '/equations', '/equations/mechanics.pendulum-period', '/lab',
];

test.describe('Retired routes', () => {
  for (const path of RETIRED) {
    test(`${path} redirects to Home`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole('heading', { level: 1, name: 'Science you can hold.' })).toBeVisible();
    });
  }

  test('Home and the footer link to no retired space', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('a[href^="/library"], a[href^="/studio"], a[href^="/classroom"], a[href^="/kits"], a[href^="/sandbox"]')).toHaveCount(0);
  });
});
