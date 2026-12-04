// Journey 1: a visitor lands on Home with no instrument plugged in.
import { expect, HERO_PATH, heroLink, test } from './support/fixtures';

test.describe('Home', () => {
  test('loads, says Rehearsal without an instrument, and the primary action opens the pendulum Lab', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    // The station indicator must settle on Rehearsal (never "Connected") when nothing answers.
    const indicator = page.getByRole('banner').getByRole('button', { name: /rehearsal/i });
    await expect(indicator).toBeVisible({ timeout: 15_000 });
    await expect(indicator).toContainText('Rehearsal');
    await expect(page.getByRole('banner').getByRole('button', { name: /instrument connected/i })).toHaveCount(0);

    const primary = heroLink(page);
    await expect(primary).toBeVisible();
    await primary.click();
    await expect(page).toHaveURL(new RegExp(`${HERO_PATH.replace(/\./g, '\\.')}$`));
    await expect(page.getByRole('heading', { level: 1, name: /pendulum/i })).toBeVisible({ timeout: 20_000 });
  });
});
