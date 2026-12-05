// Journey 1: a visitor lands on Home, sees the starter pack, and opens an area, a lab or the community.
// Elements are found by role and accessible name, so a restyle does not break the journey.
import { expect, test, type Page } from './support/fixtures';

const COURSES = [
  { id: 'forces-fields', name: 'Forces & Fields' },
  { id: 'mixing-matter', name: 'Mixing & Matter' },
  { id: 'sound-waves', name: 'Sound & Waves' },
  { id: 'air-life', name: 'Air & Life' },
  { id: 'earth-space', name: 'Earth & Motion' },
];

const HEADLINE = 'Science you can hold.';

/** The starter pack list on Home: one link per area, named by the area first. */
const starter = (page: Page) => page.getByRole('main').getByRole('region', { name: 'Starter pack' });
const areaRow = (page: Page, name: string) => starter(page).getByRole('link', { name: new RegExp(`^${name}`) });

test.describe('Home', () => {
  test('shows the headline, one row per starter area and no lab jargon', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: HEADLINE })).toBeVisible();

    const rows = starter(page).getByRole('listitem');
    await expect(rows).toHaveCount(COURSES.length);
    for (const [i, c] of COURSES.entries()) {
      const link = rows.nth(i).getByRole('link');
      await expect(link).toHaveAccessibleName(new RegExp(`^${c.name}`));
      await expect(link).toHaveAttribute('href', `/course/${c.id}`);
    }

    // The default screen carries no instrument status, no rehearsal label and no lab wording.
    await expect(page.getByRole('main').getByText(/rehearsal/i)).toHaveCount(0);
    await expect(page.getByRole('banner').getByRole('button', { name: /instrument connected/i })).toHaveCount(0);
  });

  test('the top navigation offers Starter pack, Labs and Create', async ({ page }) => {
    await page.goto('/');
    const nav = page.getByRole('banner').getByRole('navigation', { name: 'Main' });
    await expect(nav.getByRole('link')).toHaveCount(3);
    await expect(nav.getByRole('link', { name: /Labs/ })).toHaveAttribute('href', '/community');
    await expect(nav.getByRole('link', { name: /Create/ })).toHaveAttribute('href', '/create');
    await expect(nav.getByRole('link', { name: 'Starter pack' })).toHaveAttribute('href', '/');
  });

  test('a starter row opens its area, and a lab there opens the player', async ({ page }) => {
    await page.goto('/');
    await areaRow(page, 'Earth & Motion').click();
    await expect(page).toHaveURL(/\/course\/earth-space$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Earth & Motion' })).toBeVisible();

    await page.getByRole('main').getByRole('link', { name: 'Play Earthquake tower' }).click();
    await expect(page).toHaveURL(/\/play\/earthquake$/);
    await expect(page.getByRole('button', { name: 'Start' })).toBeVisible({ timeout: 20_000 });
  });

  test('the hero offers Explore labs and Create a lab', async ({ page }) => {
    await page.goto('/');
    const hero = page.getByRole('region', { name: HEADLINE });
    await expect(hero.getByRole('link', { name: 'Create a lab' })).toHaveAttribute('href', '/create');
    const explore = hero.getByRole('link', { name: 'Explore labs' });
    await expect(explore).toHaveAttribute('href', '/community');
    await explore.click();
    await expect(page).toHaveURL(/\/community$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Labs' })).toBeVisible();
  });
});
