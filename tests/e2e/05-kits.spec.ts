// Journey 5: a school that owns only the distance sensor sees what it can run, what needs another
// module, and that module prices are not invented.
import { expect, test } from './support/fixtures';

const PENDULUM = /pendulum's period/i;
const IMU_ONLY = /tilt sensor/i; // mechanics.tilt-angle requires imu.pitch only

// Skipped: the old spaces this journey covers are retired and redirect to Home.
test.describe.skip('Kits', () => {
  test.beforeEach(async ({ page }) => {
    // Only the distance sensor is owned.
    await page.addInitScript(() => {
      try {
        localStorage.setItem('together.inventory', JSON.stringify({
          state: { owned: { distance_sensor: 1 }, apparatus: [], partnerModules: [], station: 'kit' },
          version: 0,
        }));
      } catch { /* storage unavailable */ }
    });
  });

  test('distance sensor only: pendulum blocked by stock firmware rate, IMU experiment missing a module, prices unknown', async ({ page }) => {
    await page.goto('/kits');
    await expect(page.getByRole('heading', { level: 1, name: 'Kits' })).toBeVisible({ timeout: 20_000 });

    const owned = page.getByRole('spinbutton', { name: /distance/i }).first();
    await expect(owned).toHaveValue('1');

    const column = (title: RegExp) => page.getByRole('main').locator('.card').filter({ has: page.getByRole('heading', { name: title }) }).first();
    const enabled = column(/^Enabled/);
    const needsApparatus = column(/^Needs apparatus/);
    const notYet = column(/^Not possible yet/);
    await expect(enabled).toBeVisible({ timeout: 20_000 });

    // The pendulum needs 8 Hz of distance readings; the stock firmware documents 2 Hz (registry/modules/distance_sensor.json),
    // so it is not possible on the stock firmware. The reason must say so, and it must not be a missing module.
    const pendulumItem = notYet.locator('li').filter({ hasText: PENDULUM });
    await expect(pendulumItem, 'pendulum is listed as not possible yet').toHaveCount(1);
    await expect(pendulumItem, 'pendulum reason is the stock firmware rate').toContainText(/runs at 2 Hz; this experiment needs 8 Hz/);
    await expect(pendulumItem, 'no module is missing for the pendulum').not.toContainText(/Needs /);
    await expect(enabled.getByText(PENDULUM)).toHaveCount(0);
    await expect(needsApparatus.getByText(PENDULUM)).toHaveCount(0);
    await expect(notYet.getByText(IMU_ONLY), 'IMU-only experiment shows as missing a module').toBeVisible();
    await expect(enabled.getByText(IMU_ONLY)).toHaveCount(0);

    // Plan for the IMU experiment: the missing module is named and its price is unknown, not invented.
    await page.getByRole('checkbox', { name: IMU_ONLY }).check();
    const plan = page.getByRole('main').locator('.card').filter({ has: page.getByRole('heading', { name: 'Plan for a class' }) });
    await expect(plan.getByRole('table')).toBeVisible();
    await expect(plan.getByRole('table')).toContainText(/ICM|IMU|motion|accel/i);
    await expect(plan.getByText(/price unknown/i).first()).toBeVisible();
    // Prices appear only as a published list price with its source and check date; no SEK price or total is invented.
    await expect(plan).toContainText('SEK price unknown');
    await expect(plan).toContainText('no total is given');
    const planText = await plan.innerText(); // visible text: table cells stay separated
    // A published list price, when the catalogue has one, carries its source and date; the rest of the plan has none.
    const sourced = /Published list prices \([^)]*\)[^.]*\./;
    // "SEK price unknown" is a label, not an amount: the count column before it is not a price.
    expect(planText.replace(sourced, ''), 'no other price or currency amount').not.toMatch(/[$€£]\s*\d|\d\s*(kr|SEK|USD|EUR)\b(?!\s+price)|\b(kr|SEK|USD|EUR)\s*\d/i);
  });
});
