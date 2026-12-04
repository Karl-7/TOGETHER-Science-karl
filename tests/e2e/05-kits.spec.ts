// Journey 5: a school that owns only the distance sensor sees what it can run, what needs another
// module, and that module prices are not invented.
import { expect, test } from './support/fixtures';

const PENDULUM = /pendulum's period/i;
const IMU_ONLY = /tilt sensor/i; // mechanics.tilt-angle requires imu.pitch only

test.describe('Kits', () => {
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

  test('distance sensor only: pendulum enabled, IMU experiment missing a module, prices unknown', async ({ page }) => {
    await page.goto('/kits');
    await expect(page.getByRole('heading', { level: 1, name: 'Kits' })).toBeVisible({ timeout: 20_000 });

    const owned = page.getByRole('spinbutton', { name: /distance/i }).first();
    await expect(owned).toHaveValue('1');

    const column = (title: RegExp) => page.getByRole('main').locator('.card').filter({ has: page.getByRole('heading', { name: title }) }).first();
    const enabled = column(/^Enabled/);
    const needsApparatus = column(/^Needs apparatus/);
    const notYet = column(/^Not possible yet/);
    await expect(enabled).toBeVisible({ timeout: 20_000 });

    // The pendulum's module needs are met; the IMU-only experiment's are not.
    await expect(notYet.getByText(PENDULUM), 'pendulum must not be blocked by modules').toHaveCount(0);
    const pendulumEnabled = (await enabled.getByText(PENDULUM).count()) + (await needsApparatus.getByText(PENDULUM).count());
    expect(pendulumEnabled, 'pendulum appears as enabled (modules met)').toBe(1);
    await expect(notYet.getByText(IMU_ONLY), 'IMU-only experiment shows as missing a module').toBeVisible();
    await expect(enabled.getByText(IMU_ONLY)).toHaveCount(0);

    // Plan for the IMU experiment: the missing module is named and its price is unknown, not invented.
    await page.getByRole('checkbox', { name: IMU_ONLY }).check();
    const plan = page.getByRole('main').locator('.card').filter({ has: page.getByRole('heading', { name: 'Plan for a class' }) });
    await expect(plan.getByRole('table')).toBeVisible();
    await expect(plan.getByRole('table')).toContainText(/ICM|IMU|motion|accel/i);
    await expect(plan.getByText(/price unknown/i).first()).toBeVisible();
    await expect(plan).not.toContainText(/[$€£]\s*\d|\d\s*(kr|SEK|USD|EUR)\b/i);
  });
});
