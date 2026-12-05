// Journey 1: a visitor lands on Home, sees the course bundle, and opens a course or an experiment.
import { expect, test } from './support/fixtures';

const COURSES = [
  { id: 'forces-fields', name: 'Forces & Fields' },
  { id: 'mixing-matter', name: 'Mixing & Matter' },
  { id: 'sound-waves', name: 'Sound & Waves' },
  { id: 'air-life', name: 'Air & Life' },
  { id: 'earth-space', name: 'Earth & Motion' },
];

test.describe('Home', () => {
  test('shows the headline, one tile per course and no lab jargon', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Science you can hold.' })).toBeVisible();

    const tiles = page.getByRole('main').locator('a.tile');
    await expect(tiles).toHaveCount(COURSES.length);
    for (const c of COURSES) {
      const tile = page.locator(`a.tile[data-course="${c.id}"]`);
      await expect(tile).toHaveAttribute('href', `/course/${c.id}`);
      await expect(tile.locator('.tile__name')).toHaveText(c.name);
    }

    // The default screen carries no instrument status, no rehearsal label and no lab wording.
    await expect(page.getByRole('main').getByText(/rehearsal/i)).toHaveCount(0);
    await expect(page.getByRole('banner').getByRole('button', { name: /instrument connected/i })).toHaveCount(0);
  });

  test('the top navigation offers Courses, Community and Create', async ({ page }) => {
    await page.goto('/');
    const nav = page.getByRole('banner').getByRole('navigation', { name: 'Main' });
    await expect(nav.getByRole('link')).toHaveCount(3);
    await expect(nav.getByRole('link', { name: /Community/ })).toHaveAttribute('href', '/community');
    await expect(nav.getByRole('link', { name: /Create/ })).toHaveAttribute('href', '/create');
    await expect(nav.getByRole('link', { name: 'Courses' })).toHaveAttribute('href', '/');
  });

  test('a course tile opens that course', async ({ page }) => {
    await page.goto('/');
    await page.locator('a.tile[data-course="forces-fields"]').click();
    await expect(page).toHaveURL(/\/course\/forces-fields$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Forces & Fields' })).toBeVisible();
  });

  test('the hero Start opens the first experiment player', async ({ page }) => {
    await page.goto('/');
    const start = page.getByRole('main').getByRole('link', { name: 'Start' });
    await expect(start).toHaveAttribute('href', '/play/magnets');
    await start.click();
    await expect(page).toHaveURL(/\/play\/magnets$/);
    await expect(page.getByRole('button', { name: 'Start' })).toBeVisible();
  });
});
