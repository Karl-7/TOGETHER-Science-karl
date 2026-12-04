// Journey 6: keyboard reach and phone width.
import { expect, HERO_PATH, heroLink, test } from './support/fixtures';

const PAGES = ['/', HERO_PATH, '/studio', '/library', '/classroom', '/kits', '/evidence'];

test.describe('Accessibility basics', () => {
  test('keyboard focus reaches the primary action on Home', async ({ page }) => {
    await page.goto('/');
    const primary = heroLink(page);
    await expect(primary).toBeVisible();
    let reached = false;
    for (let i = 0; i < 25 && !reached; i++) {
      await page.keyboard.press('Tab');
      reached = await primary.evaluate((el) => el === document.activeElement);
    }
    expect(reached, 'Tab reaches the primary action within 25 presses').toBe(true);
    // Focus must be visible, not hidden by outline: none.
    const ring = await primary.evaluate((el) => {
      const s = getComputedStyle(el);
      return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
    });
    expect(ring, 'focused primary action shows a focus indicator').toBe(true);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/lab\/mechanics\.pendulum-period$/);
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
