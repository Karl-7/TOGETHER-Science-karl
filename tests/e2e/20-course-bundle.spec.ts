// Course bundle journey: every course and every registered experiment, played on desktop (1440 x 900) and on a
// phone (390 x 844, touch). Each experiment must open its intro, start on touch, animate, stay inside the
// viewport, log no console errors, and return to its course with the back button.
//
// The experiment list is read from the experiment folders (a folder with an entry file and a meta file), so a
// new experiment is covered the moment it lands. A course page must link to every one of them.
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, REPO_ROOT, test, type Page } from './support/fixtures';
import { LAB_COURSES } from '../../apps/web/src/experiences/_handson/data/courses';

const EXPERIENCES_DIR = path.join(REPO_ROOT, 'apps', 'web', 'src', 'experiences');
const REGISTRY = path.join(EXPERIENCES_DIR, 'registry.ts');

// Screenshots stay out of the repository. Point E2E_SHOTS_DIR at a folder outside it to keep them.
const SHOTS = process.env.E2E_SHOTS_DIR ?? path.join(os.tmpdir(), 'together-course-shots');

// Requests to the kit bridge are aborted on purpose (no instrument in tests); their console noise is expected.
const BRIDGE_NOISE = /127\.0\.0\.1:8766|localhost:8766|localhost:8787|127\.0\.0\.1:8787|\/feed\/events/;

interface Planned {
  id: string;
  course: string;
}

const courseIds: string[] = [...readFileSync(REGISTRY, 'utf8').matchAll(/\{ id: '([a-z-]+)', title:/g)].map((m) => m[1]!);

/** Every experiment folder that exports an entry, with the course and id from its meta file. */
function discover(): Planned[] {
  return readdirSync(EXPERIENCES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_'))
    .filter((d) => existsSync(path.join(EXPERIENCES_DIR, d.name, 'entry.ts')) || existsSync(path.join(EXPERIENCES_DIR, d.name, 'entry.tsx')))
    .map((d) => {
      const metaFile = ['meta.ts', 'meta.tsx'].map((f) => path.join(EXPERIENCES_DIR, d.name, f)).find(existsSync);
      const src = metaFile ? readFileSync(metaFile, 'utf8') : '';
      const id = /id: '([^']+)'/.exec(src)?.[1] ?? d.name;
      const course = /course: '([^']+)'/.exec(src)?.[1] ?? '';
      return { id, course };
    })
    .sort((a, b) => courseIds.indexOf(a.course) - courseIds.indexOf(b.course) || a.id.localeCompare(b.id));
}

const experiments = discover();

/**
 * The Hands-on Lab's experiments, all from one folder, by course. Course pages link them; they are not in the journey
 * below because many lab scenes rest until a hand (or a simulator slider) moves, as on the lab's own page.
 */
const labIn = (course: string): string[] => [...((LAB_COURSES as Record<string, readonly string[]>)[course] ?? [])];
const viewportName = () => test.info().project.name;

async function settle(page: Page, ms = 1200) {
  await page.waitForTimeout(ms);
}

/** The stage surface: the canvas when the experience draws on one, otherwise its svg. */
async function surfaceOf(page: Page) {
  const stage = page.locator('.player__stage');
  const canvas = stage.locator('canvas').first();
  return (await canvas.count()) > 0 ? canvas : stage.locator('svg').first();
}

test.describe('Course bundle: courses', () => {
  test('home lists every course and each course page opens', async ({ page }) => {
    await page.goto('/');
    const starter = page.getByRole('main').getByRole('region', { name: 'Starter pack' });
    await expect(starter.getByRole('link')).toHaveCount(courseIds.length);
    for (const id of courseIds) {
      await page.goto('/');
      const row = starter.locator(`a[href="/course/${id}"]`);
      await expect(row).toHaveCount(1);
      await row.click();
      await expect(page).toHaveURL(new RegExp(`/course/${id}$`));
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
  });

  for (const courseId of courseIds) {
    test(`course ${courseId} links every experiment folder in it`, async ({ page }) => {
      await page.goto(`/course/${courseId}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const expected = [...experiments.filter((e) => e.course === courseId).map((e) => e.id), ...labIn(courseId)];
      for (const id of expected) await expect(page.locator(`a.xcard[href="/play/${id}"]`)).toHaveCount(1);
      const playLinks = await page.locator('a.xcard').evaluateAll((els) => els.map((a) => a.getAttribute('href')));
      expect(playLinks.sort()).toEqual(expected.map((id) => `/play/${id}`).sort());
    });
  }
});

for (const exp of experiments) {
  test(`experiment ${exp.id} plays, animates and returns to ${exp.course}`, async ({ page }) => {
    test.setTimeout(150_000);
    const view = viewportName();
    const problems: string[] = [];
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      const where = msg.location().url ?? '';
      if (BRIDGE_NOISE.test(where) || BRIDGE_NOISE.test(msg.text())) return;
      consoleErrors.push(`${msg.text()} (${where || 'no url'})`);
    });
    page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));

    mkdirSync(path.join(SHOTS, view), { recursive: true });
    await page.goto(`/play/${exp.id}`);
    await expect(page.getByRole('button', { name: 'Start' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS, view, `${exp.id}-intro.png`) });

    // Touch is selected by default and Start applies it, so no source click is needed.
    await page.getByRole('button', { name: 'Start' }).click();
    // The earthquake tower rests until the learner applies a shake.
    if (exp.id === 'earthquake') await page.getByRole('slider', { name: 'Shake' }).click();

    // The stage draws and keeps moving: two frames a moment apart must differ.
    const surface = await surfaceOf(page);
    await expect(surface).toBeVisible({ timeout: 20_000 });
    await settle(page, 800);
    const frameA = await surface.screenshot();
    await settle(page, 700);
    const frameB = await surface.screenshot();
    if (Buffer.compare(frameA, frameB) === 0) problems.push('stage is not animating (two frames 0.7 s apart are identical)');

    await settle(page, 500);
    await page.screenshot({ path: path.join(SHOTS, view, `${exp.id}.png`) });

    // No horizontal page overflow.
    const metrics = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    if (metrics.sw > metrics.cw) problems.push(`page overflows horizontally: scrollWidth ${metrics.sw} > clientWidth ${metrics.cw}`);

    if (consoleErrors.length) problems.push(`console errors: ${consoleErrors.join(' | ')}`);

    // The back button returns to the course.
    const back = page.getByRole('link', { name: /^Back/ }).first();
    await back.click();
    await expect(page).toHaveURL(new RegExp(`/course/${exp.course}$`), { timeout: 10_000 });
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    expect(problems, problems.join('\n')).toEqual([]);
  });
}
