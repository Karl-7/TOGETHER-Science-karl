// Journey 2: a full rehearsal trial of the hero pendulum, from prediction to exported notebook.
// The synthetic pendulum at L = 0.50 m has T = 2π√(0.5/9.82) ≈ 1.418 s, so a real analysis lands in
// 1.30-1.55 s; a hard-coded or missing result does not.
import { readFile } from 'node:fs/promises';
import { expect, HERO_PATH, test } from './support/fixtures';

const RECORD_MS = 9_000; // about 8 s of swinging plus margin for the first pass

// Skipped: the old spaces this journey covers are retired and redirect to Home.
test.describe.skip('Lab rehearsal run', () => {
  test('prediction, rehearsal recording, derived period, honest legend and labelled export', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto(HERO_PATH);
    await expect(page.getByRole('heading', { level: 1, name: /pendulum/i })).toBeVisible({ timeout: 20_000 });

    // 1. Choose the rehearsal source (the "Source" step lists the sources; Rehearsal is simulated).
    const source = page.getByRole('region', { name: 'Source' });
    await source.getByRole('button', { name: /^Rehearsal/ }).click();
    // The Lab's source line reads "Rehearsal . Rehearsal data, not a measurement" (no live announcement).
    const sourceLine = page.locator('.lab-sourceline');
    const rehearsal = sourceLine.filter({ hasText: 'Rehearsal data, not a measurement' });
    await expect(rehearsal).toBeVisible();
    await expect(sourceLine).not.toContainText(/\bLive\b/);

    // 2. Commit a prediction: a tap on a choice commits it.
    const prediction = page.getByRole('region', { name: 'Predict' });
    await prediction.getByRole('button', { name: /1\.4 times longer/ }).click();
    await expect(prediction).toContainText('1.4 times longer');
    await expect(rehearsal).toBeVisible();

    // 3. Enter L = 0.50 m, record about 8 s, stop.
    await page.getByRole('spinbutton', { name: /Pendulum length L/ }).fill('0.50');
    const record = page.locator('#lab-record');
    await expect(record).toBeEnabled();
    await record.click();
    await expect(record).toHaveText(/^Stop/);
    for (let waited = 0; waited < RECORD_MS; waited += 1_500) {
      await expect(rehearsal).toBeVisible(); // Rehearsal stays on screen during the recording
      await page.waitForTimeout(1_500);
    }
    await record.click();
    await expect(record).toHaveText('Record');

    // 4. A period appears, derived from the recording, in the expected range.
    const result = page.getByRole('region', { name: /^Trial 1/ }); // the trial card with its derived result
    await expect(result).toBeVisible();
    const periodLine = result.getByRole('listitem').filter({ hasText: /period/i }).first();
    await expect(periodLine).toBeVisible();
    const text = (await periodLine.innerText()).replace(/,/g, '.');
    const m = /(\d+\.\d+)\s*(?:±\s*\d+(?:\.\d+)?\s*)?s\b/.exec(text);
    expect(m, `no period in seconds in "${text}"`).not.toBeNull();
    const period = Number(m![1]);
    expect(period, `period line: "${text}"`).toBeGreaterThanOrEqual(1.3);
    expect(period, `period line: "${text}"`).toBeLessThanOrEqual(1.55);
    // Soft, so the legend and export checks still run and report when only the label is missing.
    await expect.soft(result, 'the period must be labelled as derived').toContainText(/derived/i);
    await expect(rehearsal).toBeVisible();

    // 5. Plot legends name evidence classes in text, not colour alone.
    const legends = page.getByRole('list', { name: 'Legend' });
    await expect(legends.first()).toContainText(/measured/i);
    let legendText = (await legends.allInnerTexts()).join(' | ');
    await page.getByRole('tab', { name: 'Graph' }).click();
    await expect(page.getByRole('list', { name: 'Legend' }).first()).toBeVisible();
    legendText += ' | ' + (await page.getByRole('list', { name: 'Legend' }).allInnerTexts()).join(' | ');
    for (const word of ['measured', 'derived', 'predicted']) expect(legendText.toLowerCase(), `legends: ${legendText}`).toContain(word);
    await expect(rehearsal).toBeVisible();

    // 6. Export: every sample in the file is labelled synthetic-fixture.
    await page.getByRole('tab', { name: 'Result' }).click();
    await expect(rehearsal).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export JSON' }).click()]);
    expect(download.suggestedFilename()).toMatch(/\.json$/);
    const file = await download.path();
    const json = JSON.parse(await readFile(file, 'utf8')) as { trials: { source?: string; samples: { source: string }[] }[] };
    const samples = json.trials.flatMap((t) => t.samples);
    expect(samples.length, 'exported samples').toBeGreaterThan(40);
    const sources = [...new Set(samples.map((s) => s.source))];
    expect(sources).toEqual(['synthetic-fixture']);
    for (const t of json.trials) if (t.source !== undefined) expect(t.source).toBe('synthetic-fixture');
  });
});
