// Journey 4: the Library lists the project experiments with honest badges, installs the package the
// Studio journey exported, and rejects a package that was changed after packing.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { parse } from 'yaml';
import { expect, REPO_ROOT, sharedPackagePath, test } from './support/fixtures';

interface Source { id: string; question: string; hardwareTested: boolean }

/** What the repository's own manifests say, read independently of the app. */
function projectExperiments(): Source[] {
  const root = path.join(REPO_ROOT, 'experiments');
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_') && existsSync(path.join(root, d.name, 'experiment.yaml')))
    .map((d) => {
      const m = parse(readFileSync(path.join(root, d.name, 'experiment.yaml'), 'utf8')) as {
        id: string; learning: { question: string }; status?: { validation?: string; hardwareTested?: unknown[] };
      };
      return { id: m.id, question: m.learning.question, hardwareTested: m.status?.validation === 'hardware-tested' && (m.status.hardwareTested?.length ?? 0) > 0 };
    });
}

function studioPackage(): Buffer {
  const file = sharedPackagePath(test.info().project.outputDir);
  expect(existsSync(file), 'this step needs the .tgpkg exported by the Studio journey (03-studio)').toBe(true);
  return readFileSync(file);
}

const entryCards = (page: import('@playwright/test').Page) => page.getByRole('main').locator('button.entry, [data-entry]');

// Skipped: the old spaces this journey covers are retired and redirect to Home.
test.describe.skip('Library', () => {
  test('lists every project experiment with an honest validation badge', async ({ page }) => {
    const expected = projectExperiments();
    expect(expected.length).toBeGreaterThan(3);
    await page.goto('/library');
    await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible({ timeout: 20_000 });
    await expect(entryCards(page).first()).toBeVisible({ timeout: 20_000 });

    for (const exp of expected) {
      const card = entryCards(page).filter({ hasText: exp.question });
      await expect(card, `card for ${exp.id}`).toHaveCount(1);
      const text = await card.innerText();
      if (exp.hardwareTested) expect(text).toMatch(/hardware-tested/i);
      else expect(text, `${exp.id} must not claim hardware testing`).not.toMatch(/hardware[- ]tested/i);
    }
  });

  test('installs the package exported from Studio', async ({ page }) => {
    const bytes = studioPackage();
    await page.goto('/library');
    await expect(entryCards(page).first()).toBeVisible({ timeout: 20_000 });
    const before = await entryCards(page).count();
    const fromFile = () => entryCards(page).filter({ hasText: /from file|installed/i });
    const fileBefore = await fromFile().count();

    await page.locator('input[type="file"][accept=".tgpkg"]').setInputFiles({ name: 'studio-variant.tgpkg', mimeType: 'application/octet-stream', buffer: bytes });
    await expect(page.getByRole('status').filter({ hasText: /Installed/ })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('alert').filter({ hasText: /Not installed/ })).toHaveCount(0);
    await expect(entryCards(page)).toHaveCount(before + 1);
    await expect(fromFile()).toHaveCount(fileBefore + 1);

    // Survives a reload: it really was stored on this device.
    await page.reload();
    await expect(entryCards(page)).toHaveCount(before + 1, { timeout: 20_000 });
    await expect(fromFile()).toHaveCount(fileBefore + 1);
  });

  test('rejects a tampered package and says why', async ({ page }) => {
    const files = unzipSync(new Uint8Array(studioPackage()));
    expect(files['experiment.yaml'], 'package has experiment.yaml').toBeTruthy();
    // Edit the manifest after packing but leave together-package.json (with its checksums) untouched.
    files['experiment.yaml'] = strToU8(strFromU8(files['experiment.yaml']!).replace(/^title: .*$/m, 'title: Quietly changed after packing'));
    const tampered = Buffer.from(zipSync(files));

    await page.goto('/library');
    await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible({ timeout: 20_000 });
    await page.locator('input[type="file"][accept=".tgpkg"]').setInputFiles({ name: 'tampered.tgpkg', mimeType: 'application/octet-stream', buffer: tampered });
    const alert = page.getByRole('alert').filter({ hasText: /Not installed/ });
    await expect(alert).toBeVisible({ timeout: 15_000 });
    await expect(alert).toContainText(/checksum|changed|damaged/i);
    await expect(page.getByRole('status').filter({ hasText: /^Installed/ })).toHaveCount(0);
  });
});
