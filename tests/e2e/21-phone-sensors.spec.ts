// "Your phone" input path: a phone's tilt (DeviceOrientationEvent) and microphone drive an experiment instead of
// touch. Runs on the phone project only (390 x 844, touch). The sensor events are emulated: this is a desktop
// browser dispatching the same events a phone would, not a real device. What it proves is that the app picks the
// phone as the source once fresh readings arrive, shows it in the source pill, and moves the stage.
import { mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from './support/fixtures';

// Screenshots stay out of the repository. Point E2E_SHOTS_DIR at a folder outside it to keep them.
const SHOTS = process.env.E2E_SHOTS_DIR ?? path.join(os.tmpdir(), 'together-phone-shots');

// Chromium's fake camera and microphone: getUserMedia succeeds without a real device or a prompt.
test.use({
  launchOptions: {
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  },
});

// Same filter as the course bundle: the kit bridge is unreachable on purpose in tests.
const BRIDGE_NOISE = /127\.0\.0\.1:8766|localhost:8766|localhost:8787|127\.0\.0\.1:8787|\/feed\/events/;

/**
 * Makes the sensor APIs look like a phone's before the app loads. `ios` adds the iOS permission call and grants it,
 * so the app takes the path that waits for a tap ("Allow phone") before motion starts.
 */
async function emulatePhoneSensors(page: Page, ios = false) {
  await page.addInitScript((iosStyle: boolean) => {
    const w = window as unknown as Record<string, unknown>;
    if (!('DeviceOrientationEvent' in window)) {
      w.DeviceOrientationEvent = class extends Event {};
    }
    // Chromium's mobile emulation can expose requestPermission too, so the non-iOS path removes it explicitly.
    const dOE = w.DeviceOrientationEvent as { requestPermission?: () => Promise<string> };
    if (iosStyle) dOE.requestPermission = () => Promise.resolve('granted');
    else delete dOE.requestPermission;
  }, ios);
}

/** Dispatches `count` orientation events, `gapMs` apart, as a phone held at this angle would. */
async function tiltPhone(page: Page, beta: number, gamma: number, count: number, gapMs = 60) {
  await page.evaluate(
    async ({ beta, gamma, count, gapMs }) => {
      for (let i = 0; i < count; i++) {
        window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta, gamma, alpha: 0 }));
        await new Promise((r) => setTimeout(r, gapMs));
      }
    },
    { beta, gamma, count, gapMs },
  );
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const where = msg.location().url ?? '';
    if (BRIDGE_NOISE.test(where) || BRIDGE_NOISE.test(msg.text())) return;
    errors.push(`${msg.text()} (${where || 'no url'})`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  return errors;
}

/** The source pill for the current input: "Touch", "Your phone" or "Kit sensor". */
const pill = (page: Page) => page.locator('.props-pill');

test.describe('Your phone: tilt', () => {
  test('marble-run follows phone tilt and the pill says "Your phone"', async ({ page }) => {
    test.setTimeout(90_000);
    mkdirSync(SHOTS, { recursive: true });
    const errors = watchErrors(page);
    await emulatePhoneSensors(page);

    await page.goto('/play/marble-run');
    await expect(page.getByRole('button', { name: 'Start' })).toBeVisible({ timeout: 20_000 });
    // The experiment loads lazily and starts listening to the sensors on mount; events sent before that are lost.
    await expect(page.locator('.mr-stage canvas')).toBeVisible({ timeout: 20_000 });
    await expect(pill(page)).toHaveText('Touch');

    // The intro offers the phone as a source only because the experiment can read a phone's tilt.
    await page.getByRole('button', { name: 'Phone', exact: true }).click();
    await page.getByRole('button', { name: 'Start' }).click();

    // A level phone first: the first reading sets where the board starts. Then the source switches to the phone.
    await tiltPhone(page, 0, 0, 6);
    await expect(pill(page)).toHaveClass(/props-pill--phone/);
    await expect(pill(page)).toHaveText('Your phone');
    await expect(page.locator('.mr-hint')).toHaveText('Tilt your phone');

    const stage = page.locator('.mr-stage canvas');
    await expect(stage).toBeVisible();
    await page.waitForTimeout(500);
    const before = await stage.screenshot();
    await page.screenshot({ path: path.join(SHOTS, 'marble-run-phone-level.png') });

    // Tilt hard: the board follows, so the stage must look different.
    await tiltPhone(page, 50, 40, 30);
    await page.waitForTimeout(400);
    const after = await stage.screenshot();
    await page.screenshot({ path: path.join(SHOTS, 'marble-run-phone-tilted.png') });
    expect(Buffer.compare(before, after), 'stage did not change under phone tilt').not.toBe(0);

    // The pill stays on the phone while readings keep arriving.
    await expect(pill(page)).toHaveText('Your phone');
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('iOS-style motion permission: "Allow phone" starts the tilt, then the pill says "Your phone"', async ({ page }) => {
    test.setTimeout(90_000);
    const errors = watchErrors(page);
    await emulatePhoneSensors(page, true);

    await page.goto('/play/marble-run');
    await expect(page.getByRole('button', { name: 'Start' })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.mr-stage canvas')).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Phone', exact: true }).click();
    await page.getByRole('button', { name: 'Start' }).click();

    // Motion waits for the tap; the header button asks for it.
    const allow = page.getByRole('button', { name: 'Allow phone' });
    await expect(allow).toBeVisible();
    await allow.click();
    await expect(allow).toBeHidden();

    await tiltPhone(page, 0, 0, 6);
    await tiltPhone(page, 45, -35, 20);
    await expect(pill(page)).toHaveText('Your phone');
    expect(errors, errors.join('\n')).toEqual([]);
  });
});

test.describe('Your phone: microphone', () => {
  test('see-sound opens the microphone from "Allow phone" and the pill says "Your phone"', async ({ page }) => {
    test.setTimeout(90_000);
    const errors = watchErrors(page);
    await emulatePhoneSensors(page);

    await page.goto('/play/see-sound');
    await expect(page.getByRole('button', { name: 'Start' })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Phone', exact: true }).click();
    await page.getByRole('button', { name: 'Start' }).click();

    // The microphone needs one tap; the fake device then delivers a signal.
    const allow = page.getByRole('button', { name: 'Allow phone' });
    await expect(allow).toBeVisible();
    await allow.click();
    await expect(allow).toBeHidden({ timeout: 10_000 });
    await expect(pill(page)).toHaveText('Your phone', { timeout: 10_000 });
    expect(errors, errors.join('\n')).toEqual([]);
  });
});
