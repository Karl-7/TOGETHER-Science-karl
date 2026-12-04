// Shared test setup. Every journey runs as a judge without an instrument would: the local bridge and the
// local sensor feed are made unreachable, so the app must fall back to labelled rehearsal data.
import { test as base, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERO_PATH = '/lab/mechanics.pendulum-period';
export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export async function withoutInstrument(page: Page): Promise<void> {
  await page.route(/127\.0\.0\.1:8766|localhost:8766|\/feed\/events/, (route) => route.abort('connectionrefused'));
  await page.routeWebSocket(/:8787/, (ws) => ws.close({ code: 1011, reason: 'no bridge in tests' }));
}

/** The primary action on Home: the first in-page link into the hero Lab (wording may change; the target may not). */
export const heroLink = (page: Page) => page.getByRole('main').locator(`a[href="${HERO_PATH}"]`).first();

/** The stage-level data source pill (SourceIndicator), e.g. "Data source: Rehearsal". */
export const dataSource = (page: Page, label: RegExp | string) =>
  page.getByRole('status', { name: typeof label === 'string' ? `Data source: ${label}` : label });

/** Shared file so the Library journey can install exactly what the Studio journey exported. */
export const sharedPackagePath = (projectOutputDir: string) => path.join(projectOutputDir, 'shared', 'studio-variant.tgpkg');

export const test = base.extend<{ noInstrument: void }>({
  noInstrument: [
    async ({ page }, use) => {
      await withoutInstrument(page);
      await use();
    },
    { auto: true },
  ],
});

export { expect };
