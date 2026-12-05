// Journey G2: a teacher authors an original experiment in Studio (not a library lesson), repairs what
// the checks refuse, sees an impossible request refused with a feasible alternative, exports a local
// package, and a second teacher workspace installs it, opens it in the Lab, runs a rehearsal and saves.
// No application source changes between authoring and running. The drafting endpoint is mocked:
// tests never call the real authoring service.
import { readFile } from 'node:fs/promises';
import { expect, test } from './support/fixtures';
import type { Page, Route } from '@playwright/test';

const TITLE = 'Flat target repeatability at two distances';

/** Mocked drafting service: proposes adding a 3D velocity to whatever draft it is given. */
async function proposeImpossible(route: Route) {
  const body = route.request().postDataJSON() as { base?: Record<string, unknown> & { variables: unknown[]; analysis: unknown[] } };
  const base = structuredClone(body.base!);
  const measured = (base.variables as { id: string; role: string; source: { kind: string } }[]).find((v) => v.source.kind === 'channel')!;
  base.analysis = [...base.analysis, { id: 'fit', op: 'linear_fit', label: 'Slope of distance against time', inputs: { y: `var:${measured.id}` }, params: {} }];
  base.variables = [...base.variables, { id: 'velocity', label: '3D velocity of the target', quantity: 'speed', unit: 'mm/s', role: 'dependent', source: { kind: 'derived', node: 'fit' } }];
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ manifest: base, rationale: 'Adds the velocity of the target.', questions: [] }) });
}

const section = (page: Page, name: RegExp) => page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name });

// Skipped: the old spaces this journey covers are retired and redirect to Home.
test.describe.skip('G2 teacher package', () => {
  test('original experiment: author, repair, refuse, export, install in another workspace, run, save', async ({ page }) => {
    test.setTimeout(240_000);
    await page.route('**/api/author', proposeImpossible);

    // ---- Teacher A authors from a blank draft ------------------------------------------------
    await page.goto('/studio');
    await page.getByRole('button', { name: 'Start blank' }).click();
    await page.getByLabel('Title', { exact: true }).fill(TITLE);
    await page.getByLabel('Question students investigate').fill('Is a flat card measured as repeatably at 600 mm as at 300 mm?');
    await page.getByLabel('Learning objective').fill('Compare the spread of repeated distance readings at two target distances.');

    // Apparatus: select compatible hardware from the module descriptions.
    await section(page, /Apparatus/).click();
    await page.getByRole('button', { name: 'Add instrument channel' }).click();
    await page.getByRole('combobox', { name: 'Channel', exact: true }).selectOption('tof.min_distance');
    await page.getByLabel('Why it is needed').fill('Distance from the sensor to the card.');
    await expect(page.getByRole('list', { name: 'Accepted channels' })).toContainText('Nearest distance');

    // Procedure: what changes, what stays fixed, trials.
    await section(page, /Procedure/).click();
    await page.getByRole('button', { name: 'Add variable students change' }).click();
    await page.getByRole('textbox', { name: 'Name', exact: true }).first().fill('Target distance');
    await page.getByRole('button', { name: 'Add controlled variable' }).click();
    await page.getByRole('textbox', { name: 'Name', exact: true }).nth(1).fill('Target surface');
    await page.getByRole('button', { name: 'Add trial condition' }).click();
    await page.getByLabel('Values').fill('300, 600');
    await page.getByLabel('Values').blur();
    await page.getByLabel('Repeats per condition').fill('5');
    await page.getByLabel('Recording time per trial').fill('6');

    // Measurement: the reading comes from the chosen channel.
    await section(page, /Measurement/).click();
    await page.getByRole('button', { name: 'Add measured variable' }).click();
    await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Nearest distance');

    // Analysis and visualization.
    await section(page, /Analysis/).click();
    await page.getByRole('button', { name: 'Add step' }).click();
    await page.getByLabel('Operation').selectOption('robust_summary');
    await page.getByLabel('Input: signal').selectOption({ label: 'Variable: Nearest distance' });
    await section(page, /Visualization/).click();
    await page.getByRole('button', { name: 'Add plot' }).click();
    await page.getByLabel('Plot title').fill('Readings over time');
    await page.getByRole('checkbox', { name: 'Variable: Nearest distance' }).check();

    // ---- Invalid: the checks refuse, a check leads to its field, the repair clears it ----------
    const checks = page.getByRole('region', { name: 'Checks' });
    await expect(checks.getByRole('status')).toContainText('Not possible as written', { timeout: 20_000 });
    const safety = checks.locator('li', { hasText: 'SAFETY_SCOPE_MISSING' });
    await expect(safety).toBeVisible();
    await safety.getByRole('button', { name: /Go to field/ }).click();
    await expect(page.getByRole('textbox', { name: 'Safety scope' })).toBeFocused();
    await page.getByRole('textbox', { name: 'Safety scope' }).fill('A card moved by hand on a table. No heat, chemicals or mains power.');
    await expect(checks.getByRole('status')).toContainText(/^Possible/, { timeout: 20_000 });
    await expect(checks.locator('li.st-error')).toHaveCount(0);

    // ---- Impossible request through the assistant: refused with a feasible alternative, undone --
    await page.getByRole('radio', { name: 'Assistant' }).click();
    const assist = page.getByRole('region', { name: 'Assistant' });
    await assist.getByLabel('Describe what students should investigate').fill('Also show the 3D velocity of the target.');
    await assist.getByRole('button', { name: 'Propose changes' }).click();
    await expect(assist.getByRole('status').first()).toContainText('Not possible as written', { timeout: 20_000 });
    await assist.getByRole('button', { name: 'Accept all' }).click();
    await page.getByRole('radio', { name: 'Checks' }).click();
    const refusal = checks.locator('li', { hasText: 'UNOBSERVABLE_DIMENSIONS' });
    await expect(refusal).toBeVisible({ timeout: 20_000 });
    await expect(refusal).toContainText(/independent directions/);
    await expect(refusal).toContainText(/radial speed/);
    await expect(refusal.getByRole('button', { name: /along the sensor axis/ })).toBeVisible();
    // The refusal also sits at the field it concerns.
    await refusal.getByRole('button', { name: /Go to field/ }).click();
    await expect(page.getByRole('group', { name: '3D velocity of the target' })).toContainText(/radial speed/);
    await page.getByRole('button', { name: /Undo assistant changes/ }).click();
    await expect(checks.locator('li', { hasText: 'UNOBSERVABLE_DIMENSIONS' })).toHaveCount(0, { timeout: 20_000 });
    await expect(checks.getByRole('status')).toContainText(/^Possible/, { timeout: 20_000 });

    // ---- The draft is saved and survives a reload ----------------------------------------------
    await expect(page.getByText(/^Saved /)).toBeVisible({ timeout: 10_000 });
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible({ timeout: 20_000 });

    // ---- Export a local package ------------------------------------------------------------------
    await page.getByRole('radio', { name: 'Publish' }).click();
    const exportBtn = page.getByRole('button', { name: /Download \.tgpkg/ });
    await expect(exportBtn).toBeEnabled({ timeout: 20_000 });
    const [download] = await Promise.all([page.waitForEvent('download'), exportBtn.click()]);
    expect(download.suggestedFilename()).toMatch(/\.tgpkg$/);
    const bytes = await readFile(await download.path());

    // ---- Teacher B: another workspace installs the file -------------------------------------------
    await page.goto('/library');
    await page.getByLabel(/Workspace/).selectOption({ label: 'Teacher B' });
    await page.locator('input[type="file"][accept=".tgpkg"]').setInputFiles({ name: download.suggestedFilename(), mimeType: 'application/octet-stream', buffer: bytes });
    await expect(page.getByRole('status').filter({ hasText: /Installed/ })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('alert').filter({ hasText: /Not installed/ })).toHaveCount(0);

    // ---- Open in the Lab, run a labelled rehearsal, save -----------------------------------------
    await page.getByRole('button', { name: 'Open in Lab' }).click();
    await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: /^Rehearsal/ }).first().click();
    await expect(page.getByText(/Rehearsal/).first()).toBeVisible();
    const record = page.locator('#lab-record');
    // The planned distances from the draft appear as one-tap choices; the student picks one.
    const why = page.locator('#lab-record-why');
    await expect(why).not.toHaveText(/Choose a source|Waiting for readings/, { timeout: 20_000 });
    await expect(why).toContainText(/Enter target distance/i);
    await page.getByRole('group', { name: /Target distance/ }).getByRole('button', { name: '300' }).click();
    await expect(page.locator('input[type="number"]').first()).toHaveValue('300');
    const still = (await why.textContent()) ?? '';
    if (/^Enter /.test(still)) await page.getByLabel('Target surface').fill('1');
    await expect(record).toBeEnabled({ timeout: 20_000 });
    await record.click();
    await expect(record).toHaveText(/Stop/);
    await page.waitForTimeout(4_000);
    await record.click();
    await expect(record).toHaveText(/Record|New trial/, { timeout: 10_000 });
    await page.getByRole('tab', { name: /Result/ }).click();
    await page.getByRole('button', { name: /Save result/ }).click();
    const saved = page.getByRole('region', { name: 'Save result' }).getByRole('status');
    await expect(saved).toContainText(/Saved on this device/, { timeout: 10_000 });
    await expect(saved).toContainText(/Rehearsal/);
  });
});
