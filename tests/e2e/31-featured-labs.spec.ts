import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, REPO_ROOT, test } from './support/fixtures';

const labsDir = path.join(REPO_ROOT, 'labs');
for (const file of readdirSync(labsDir).filter((name) => name.endsWith('.json'))) {
  const lab = JSON.parse(readFileSync(path.join(labsDir, file), 'utf8'));

  test(`featured lab ${lab.id} opens and renders its first readings in the Swedish player`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem('together.locale', 'sv'));
    await page.goto(`/lab/${lab.id}`);
    await expect(page.getByRole('heading', { level: 1, name: lab.title, exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Tillbaka till labben' })).toHaveAttribute('href', '/community');
    await expect(page.locator('main canvas').first()).toBeVisible();
    // The renderer writes these values after drawing its first frame.
    const values = page.locator('.lc-chip__value > span:first-child');
    await expect(values).toHaveCount(lab.readouts?.length ?? 0);
    for (const value of await values.all()) await expect(value).toHaveText(/\d/);
    expect(errors).toEqual([]);
  });
}
