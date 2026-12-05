// Journey 3: a teacher asks for something the instrument cannot measure, gets a refusal with a remedy,
// applies it, and exports the corrected variant as a package.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { expect, REPO_ROOT, sharedPackagePath, test } from './support/fixtures';

const FIXTURE = path.join(REPO_ROOT, 'tests', 'e2e', 'fixtures', 'car-velocity-3d.experiment.yaml');
const CODE = 'UNOBSERVABLE_DIMENSIONS';

// Skipped: the old spaces this journey covers are retired and redirect to Home.
test.describe.skip('Studio', () => {
  test('refuses 3D velocity from one distance sensor, applies a remedy, exports a .tgpkg', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/studio');
    await expect(page.getByRole('heading', { level: 1, name: 'Studio' })).toBeVisible({ timeout: 20_000 });

    // A prepared manifest stands in for the teacher's request (no network authoring in tests).
    await page.locator('input[type="file"]').first().setInputFiles(FIXTURE);
    await expect(page.getByRole('heading', { level: 1, name: /3D velocity of the car/i })).toBeVisible({ timeout: 20_000 });

    const checks = page.getByRole('region', { name: 'Checks' });
    const refusal = checks.locator(`[title="${CODE}"], li:has-text("${CODE}")`).first();
    await expect(refusal, `diagnostic ${CODE} in the Checks panel`).toBeVisible({ timeout: 30_000 });
    await expect(refusal).toContainText(/independent directions/);
    // The code itself should be readable on screen, not only in a hover tooltip.
    await expect.soft(checks.getByText(CODE), `${CODE} shown as visible text`).toBeVisible();

    // Apply the one-axis remedy (preview, then confirm).
    const remedy = refusal.getByRole('button', { name: /along the sensor axis/i });
    await expect(remedy, 'a remedy for the refusal').toBeVisible();
    await remedy.click();
    await refusal.getByRole('button', { name: 'Apply' }).click();
    await expect(checks.locator(`[title="${CODE}"], li:has-text("${CODE}")`)).toHaveCount(0, { timeout: 20_000 });

    // The patch really changed the manifest.
    await page.getByRole('button', { name: 'YAML' }).click();
    await expect(page.getByLabel('Experiment YAML')).toContainText(/along the sensor axis/);
    await page.getByRole('button', { name: 'Hide YAML' }).click();

    // Export the variant.
    await page.getByRole('radio', { name: 'Publish' }).click();
    const exportBtn = page.getByRole('button', { name: /Download \.tgpkg/ });
    await expect(exportBtn, 'publishing is allowed once the refusal is fixed').toBeEnabled({ timeout: 20_000 });
    const [download] = await Promise.all([page.waitForEvent('download'), exportBtn.click()]);
    expect(download.suggestedFilename()).toMatch(/\.tgpkg$/);

    const bytes = new Uint8Array(await readFile(await download.path()));
    const files = unzipSync(bytes);
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['experiment.yaml', 'together-package.json']));
    expect(strFromU8(files['experiment.yaml']!)).toMatch(/along the sensor axis/);

    const out = sharedPackagePath(test.info().project.outputDir);
    await mkdir(path.dirname(out), { recursive: true });
    await writeFile(out, bytes);
  });
});
