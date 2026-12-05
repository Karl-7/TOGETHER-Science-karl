// Journey 6: keyboard reach and phone width.
import { expect, HERO_PATH, test, type Page } from './support/fixtures';

const PAGES = ['/', HERO_PATH, '/studio', '/library', '/classroom', '/kits', '/evidence'];

/** Home's hero Start link (the hero's own /play/ target, not the stage picture, which is skipped by Tab). */
const heroStart = (page: Page) => page.getByRole('main').locator('a.bigbtn--hero[href^="/play/"]');
/** The first course tile on Home. */
const firstTile = (page: Page) => page.getByRole('main').locator('a.tile[href="/course/forces-fields"]');

/** Press Tab until `target` has focus; false if it takes more than `max` presses. */
async function tabTo(page: Page, target: ReturnType<Page['locator']>, max: number): Promise<boolean> {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((el) => el === document.activeElement)) return true;
  }
  return false;
}

/** Focus must be visible, not hidden by outline: none. */
const hasFocusRing = (target: ReturnType<Page['locator']>) =>
  target.evaluate((el) => {
    const s = getComputedStyle(el);
    return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
  });

test.describe('Accessibility basics', () => {
  test('keyboard focus reaches the hero Start link and a course tile on Home, and Enter opens them', async ({ page }) => {
    await page.goto('/');
    const start = heroStart(page);
    await expect(start).toBeVisible();
    expect(await tabTo(page, start, 25), 'Tab reaches the hero Start link within 25 presses').toBe(true);
    expect(await hasFocusRing(start), 'focused hero Start link shows a focus indicator').toBe(true);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/play\/magnets$/);

    // Back on Home, a course tile is reachable by Tab too and Enter opens its course page.
    await page.goto('/');
    const tile = firstTile(page);
    await expect(tile).toBeVisible();
    expect(await tabTo(page, tile, 60), 'Tab reaches a course tile within 60 presses').toBe(true);
    expect(await hasFocusRing(tile), 'focused course tile shows a focus indicator').toBe(true);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/course\/forces-fields$/);
  });

  test.describe('no horizontal scroll at 390 px', () => {
    test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: false });
    for (const p of PAGES) {
      test(p, async ({ page }) => {
        await page.goto(p);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 20_000 });
        await page.waitForTimeout(800); // let late layout (plots, scene canvas) settle
        const { scrollWidth, clientWidth, culprits } = await page.evaluate(() => {
          const de = document.documentElement;
          const vw = de.clientWidth;
          const culprits = [...document.querySelectorAll<HTMLElement>('body *')]
            .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > vw + 1; })
            .slice(0, 5)
            .map((el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/).join('.')}` : ''} (right ${Math.round(el.getBoundingClientRect().right)})`);
          return { scrollWidth: Math.max(de.scrollWidth, document.body.scrollWidth), clientWidth: vw, culprits };
        });
        expect(scrollWidth, `page ${p} overflows: ${culprits.join(', ')}`).toBeLessThanOrEqual(clientWidth);
      });
    }
  });
});
