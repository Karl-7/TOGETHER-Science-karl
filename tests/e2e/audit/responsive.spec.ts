// Responsive audit: every route at eleven widths, phones with real mobile emulation (touch, device scale).
// It reports rather than gates: findings go to a JSON + Markdown report and screenshots in the private
// shots folder (E2E_SHOTS_DIR). Set AUDIT_STRICT=1 to turn P0/P1 findings into test failures.
// Run: npx playwright test --project=audit   (optionally AUDIT_ROUTES=/,/studio AUDIT_WIDTHS=390,1440)
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { devices, type Browser, type Page } from '@playwright/test';
import { expect, HERO_PATH, REPO_ROOT, test, withoutInstrument } from '../support/fixtures';
import { probeFocus, probePage, tabbableCount, type FocusSample, type ProbeResult } from '../support/probe';

const SHOTS = process.env.E2E_SHOTS_DIR ?? path.join(REPO_ROOT, '..', 'TOGETHER-Science-private', 'shots', 'qa', 'audit');
const STRICT = process.env.AUDIT_STRICT === '1';

const ALL_ROUTES = [
  '/',
  HERO_PATH,
  '/lab/optics.sixty-four-pixels',
  '/studio',
  '/library',
  '/classroom',
  '/kits',
  '/atlas',
  '/compare',
  '/equations/mechanics.pendulum-period',
  '/setup/mechanics.pendulum-period',
  '/evidence',
  '/sandbox',
];
const ALL_WIDTHS = [320, 360, 390, 430, 600, 699, 700, 701, 768, 1024, 1440];
const HEIGHT: Record<number, number> = { 320: 640, 360: 780, 390: 844, 430: 932, 600: 960, 699: 900, 700: 900, 701: 900, 768: 1024, 1024: 768, 1440: 900 };
const FOCUS_WIDTHS = new Set([390, 700, 1440]);
const A11Y_WIDTHS = new Set([390, 1440]);

const ROUTES = process.env.AUDIT_ROUTES ? process.env.AUDIT_ROUTES.split(',') : ALL_ROUTES;
const WIDTHS = process.env.AUDIT_WIDTHS ? process.env.AUDIT_WIDTHS.split(',').map(Number) : ALL_WIDTHS;

/** What counts as the screen's main action, by accessible name; falls back to any link/button in main. */
const PRIMARY: { match: RegExp; name: RegExp }[] = [
  { match: /^\/$/, name: /lab|try|start|open|example|connect|begin|explore/i },
  { match: /^\/lab\//, name: /^(record|predict|commit|try|connect|start|rehearsal)/i },
  { match: /^\/studio/, name: /check|save|new|create|import|describe|draft|start|open/i },
  { match: /^\/library/, name: /search|install|open|filter|import/i },
  { match: /^\/setup\//, name: /connect|start|open|lab|done|next|continue/i },
  { match: /^\/compare/, name: /compare|open|import|choose|select|run|lab/i },
];

interface Issue { severity: 'P0' | 'P1' | 'P2'; check: string; detail: string }
interface WidthReport { width: number; compact: boolean; issues: Issue[]; shot: string }

const slug = (route: string) => (route === '/' ? 'home' : route.replace(/^\//, '').replace(/[/:.]+/g, '_'));

async function openAt(browser: Browser, route: string, width: number): Promise<{ page: Page; close: () => Promise<void> }> {
  const compact = width <= 700;
  const context = await browser.newContext(
    compact
      ? { ...devices['Desktop Chrome'], viewport: { width, height: HEIGHT[width] ?? 900 }, screen: { width, height: HEIGHT[width] ?? 900 }, userAgent: devices['Pixel 7'].userAgent, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
      : { ...devices['Desktop Chrome'], viewport: { width, height: HEIGHT[width] ?? 900 } },
  );
  const page = await context.newPage();
  await withoutInstrument(page);
  return { page, close: () => context.close() };
}

async function settle(page: Page, route: string): Promise<Issue[]> {
  const issues: Issue[] = [];
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 120)));
  const resp = await page.goto(route, { waitUntil: 'domcontentloaded' });
  if (!resp || resp.status() >= 400) issues.push({ severity: 'P0', check: 'load', detail: `HTTP ${resp?.status()}` });
  try {
    await page.getByRole('heading', { level: 1 }).first().waitFor({ state: 'visible', timeout: 20_000 });
  } catch {
    issues.push({ severity: 'P1', check: 'heading', detail: 'no visible h1 within 20 s' });
  }
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
  await page.waitForTimeout(700);
  if (errors.length) issues.push({ severity: 'P1', check: 'pageerror', detail: errors.slice(0, 3).join(' | ') });
  return issues;
}

function classify(p: ProbeResult, width: number, compact: boolean, withA11y: boolean): Issue[] {
  const out: Issue[] = [];
  if (p.innerWidth > width + 1 || p.visualWidth > width + 1)
    out.push({ severity: 'P0', check: 'overflow', detail: `layout viewport widened to ${p.innerWidth}px (visual ${p.visualWidth}px): page content is wider than the ${width}px screen${p.offenders.length ? `; widest: ${p.offenders.slice(0, 3).join('; ')}` : ''}` });
  if (p.scrollWidth > p.innerWidth + 1) out.push({ severity: 'P1', check: 'overflow', detail: `page scrollWidth ${p.scrollWidth} > innerWidth ${p.innerWidth}` });
  if (p.offenders.length) out.push({ severity: p.scrollWidth > p.innerWidth + 1 ? 'P1' : 'P2', check: 'offscreen', detail: p.offenders.join('; ') });
  if (p.smallText.length) {
    const worst = [...p.smallText].sort((a, b) => a.px - b.px);
    out.push({ severity: 'P1', check: 'small-text', detail: `${p.smallText.length} text runs < 12px, e.g. ${worst.slice(0, 5).map((s) => `${s.px}px ${s.sel}`).join('; ')}` });
  }
  if (compact) {
    const tiny = p.targets.filter((t) => t.w < 24 || t.h < 24);
    const small = p.targets.filter((t) => !(t.w < 24 || t.h < 24));
    if (tiny.length) out.push({ severity: 'P1', check: 'target<24', detail: tiny.slice(0, 8).map((t) => `${t.w}x${t.h} ${t.sel}`).join('; ') + (tiny.length > 8 ? ` (+${tiny.length - 8})` : '') });
    if (small.length) out.push({ severity: 'P2', check: 'target<44', detail: small.slice(0, 8).map((t) => `${t.w}x${t.h} ${t.sel}`).join('; ') + (small.length > 8 ? ` (+${small.length - 8})` : '') });
  }
  if (withA11y) {
    const a = p.a11y;
    if (/user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\b/i.test(a.viewportMeta)) out.push({ severity: 'P0', check: 'zoom', detail: `pinch zoom disabled: ${a.viewportMeta}` });
    if (!a.lang) out.push({ severity: 'P2', check: 'lang', detail: 'html has no lang' });
    if (a.unlabelled.length) out.push({ severity: 'P1', check: 'label', detail: `unlabelled controls: ${a.unlabelled.slice(0, 6).join('; ')}` });
    if (a.placeholderOnly.length) out.push({ severity: 'P1', check: 'label', detail: `placeholder-only controls: ${a.placeholderOnly.slice(0, 6).join('; ')}` });
    if (a.namelessButtons.length) out.push({ severity: 'P1', check: 'name', detail: `buttons/links without a name: ${a.namelessButtons.slice(0, 5).join('; ')}` });
    if (a.canvases.length) out.push({ severity: 'P1', check: 'canvas-name', detail: `canvas without accessible name: ${a.canvases.join('; ')}` });
    if (a.images.length) out.push({ severity: 'P1', check: 'img-alt', detail: a.images.slice(0, 5).join('; ') });
    if (a.mains !== 1) out.push({ severity: 'P2', check: 'landmark', detail: `${a.mains} main landmarks (want 1)` });
    if (a.navs < 1) out.push({ severity: 'P2', check: 'landmark', detail: 'no navigation landmark' });
    if (a.h1 !== 1) out.push({ severity: 'P2', check: 'heading', detail: `${a.h1} visible h1 (want 1)` });
    if (a.duplicateIds.length) out.push({ severity: 'P2', check: 'dup-id', detail: a.duplicateIds.join(', ') });
  }
  return out;
}

async function primaryAction(page: Page, route: string): Promise<Issue[]> {
  const rule = PRIMARY.find((r) => r.match.test(route));
  const main = page.getByRole('main');
  const candidates = main.locator('a[href], button, [role=button], input[type=search], [role=searchbox]');
  const info = await candidates.evaluateAll((els, src) => {
    const re = src ? new RegExp(src.source, src.flags) : null;
    const res: { name: string; inView: boolean; covered: boolean; enabled: boolean }[] = [];
    for (const el of els as HTMLElement[]) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === 'hidden') continue;
      const name = (el.getAttribute('aria-label') ?? el.innerText ?? (el as HTMLInputElement).placeholder ?? '').replace(/\s+/g, ' ').trim();
      if (re && !re.test(name) && !re.test(el.getAttribute('type') ?? '')) continue;
      const inView = r.top < window.innerHeight && r.bottom > 0 && r.left < window.innerWidth && r.right > 0;
      let covered = false;
      if (inView) {
        const x = Math.min(Math.max(r.left + r.width / 2, 1), window.innerWidth - 1);
        const y = Math.min(Math.max(r.top + r.height / 2, 1), window.innerHeight - 1);
        const hit = document.elementFromPoint(x, y);
        covered = !!hit && hit !== el && !el.contains(hit) && !hit.contains(el);
      }
      res.push({ name: name.slice(0, 40), inView, covered, enabled: !(el as HTMLButtonElement).disabled });
    }
    return res;
  }, rule ? { source: rule.name.source, flags: rule.name.flags } : null);
  const good = info.find((i) => i.inView && !i.covered);
  if (good) return [];
  if (info.find((i) => i.inView && i.covered)) return [{ severity: 'P1', check: 'primary', detail: `primary action covered by another element: "${info.find((i) => i.inView && i.covered)!.name}"` }];
  if (info.length) return [{ severity: 'P2', check: 'primary', detail: `primary action ("${info[0]!.name}") is below the first screen` }];
  return [{ severity: 'P1', check: 'primary', detail: rule ? `no visible action matching ${rule.name}` : 'no visible link or button in main' }];
}

async function focusWalk(page: Page): Promise<Issue[]> {
  const issues: Issue[] = [];
  const total = await page.evaluate(tabbableCount);
  const presses = Math.min(40, Math.max(12, total + 2));
  const seq: (FocusSample | null)[] = [];
  await page.locator('body').click({ position: { x: 1, y: 1 }, force: true }).catch(() => {});
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press('Tab');
    seq.push(await page.evaluate(probeFocus));
  }
  const real = seq.filter((s): s is FocusSample => !!s);
  const noRing = [...new Set(real.filter((s) => !s.ring).map((s) => s.sel))];
  const obscured = [...new Set(real.filter((s) => s.inView && s.covered).map((s) => `${s.sel} under ${s.covered}`))];
  const offscreen = [...new Set(real.filter((s) => !s.inView).map((s) => s.sel))];
  if (noRing.length) issues.push({ severity: 'P1', check: 'focus-visible', detail: `no focus indicator: ${noRing.slice(0, 6).join('; ')}` });
  if (obscured.length) issues.push({ severity: 'P1', check: 'focus-obscured', detail: obscured.slice(0, 4).join('; ') });
  if (offscreen.length) issues.push({ severity: 'P2', check: 'focus-offscreen', detail: `focused but not scrolled into view: ${offscreen.slice(0, 4).join('; ')}` });
  // Tab loop: focus returns to an element seen before, without passing the end of the page, long before
  // every tabbable element was reached.
  const order = seq.map((s) => s?.sel ?? '(body)');
  const keys = seq.map((s) => s?.key ?? 0);
  const firstRepeat = keys.findIndex((k, i) => k !== 0 && keys.indexOf(k) < i);
  if (firstRepeat > 0 && firstRepeat < Math.min(total, presses) * 0.6 && !order.slice(0, firstRepeat).includes('(body)')) {
    issues.push({ severity: 'P1', check: 'tab-loop', detail: `focus cycles after ${firstRepeat} stops (${total} tabbable): ${order.slice(0, firstRepeat + 1).slice(-6).join(' > ')}` });
  }
  return issues;
}

test.describe.configure({ mode: 'serial' });

for (const route of ROUTES) {
  test(`responsive audit ${route}`, async ({ browser }) => {
    test.setTimeout(15 * 60_000);
    mkdirSync(SHOTS, { recursive: true });
    const report: WidthReport[] = [];
    for (const width of WIDTHS) {
      const compact = width <= 700;
      const { page, close } = await openAt(browser, route, width);
      try {
        const issues = await settle(page, route);
        const probe = await page.evaluate(probePage, { compact, width });
        issues.push(...classify(probe, width, compact, A11Y_WIDTHS.has(width)));
        issues.push(...(await primaryAction(page, route)));
        const shot = path.join(SHOTS, `${slug(route)}@${width}.png`);
        await page.screenshot({ path: shot });
        if (width === 390 || width === 1440) await page.screenshot({ path: path.join(SHOTS, `${slug(route)}@${width}-full.png`), fullPage: true });
        if (FOCUS_WIDTHS.has(width)) issues.push(...(await focusWalk(page)));
        report.push({ width, compact, issues, shot: path.basename(shot) });
      } finally {
        await close();
      }
    }
    writeFileSync(path.join(SHOTS, `report-${slug(route)}.json`), JSON.stringify({ route, at: new Date().toISOString(), report }, null, 2));
    if (STRICT) {
      const severe = report.flatMap((r) => r.issues.filter((i) => i.severity !== 'P2').map((i) => `${r.width}px ${i.check}: ${i.detail}`));
      expect.soft(severe, `P0/P1 findings on ${route}`).toEqual([]);
    }
  });
}

test.afterAll(() => {
  // Merge every per-route report into one Markdown summary.
  const files = readdirSync(SHOTS).filter((f) => f.startsWith('report-') && f.endsWith('.json'));
  const lines = ['# Responsive audit', '', `Generated ${new Date().toISOString()} against ${process.env.E2E_BASE_URL ?? 'http://localhost:5180'}. Phones (<=700) use mobile emulation with touch.`, ''];
  const totals = { P0: 0, P1: 0, P2: 0 };
  for (const f of files.sort()) {
    const { route, at, report } = JSON.parse(readFileSync(path.join(SHOTS, f), 'utf8')) as { route: string; at: string; report: WidthReport[] };
    lines.push(`## ${route}`, '', `_run ${at}_`, '');
    // Group identical issues across widths so the summary stays readable.
    const grouped = new Map<string, number[]>();
    for (const r of report) for (const i of r.issues) {
      const key = `[${i.severity}] ${i.check}: ${i.detail.replace(/\d+(\.\d+)?px|\[\-?\d+\.\.\d+\]|\d+x\d+/g, '#')}`;
      grouped.set(key, [...(grouped.get(key) ?? []), r.width]);
      totals[i.severity]++;
    }
    if (!grouped.size) lines.push('- clean at every width', '');
    for (const [k, ws] of [...grouped].sort()) {
      const sample = report.find((r) => r.width === ws[0])!.issues.find((i) => `[${i.severity}] ${i.check}: ${i.detail.replace(/\d+(\.\d+)?px|\[\-?\d+\.\.\d+\]|\d+x\d+/g, '#')}` === k)!;
      lines.push(`- [${sample.severity}] ${sample.check} @ ${ws.join(', ')}: ${sample.detail}`);
    }
    lines.push('');
  }
  lines.splice(3, 0, `Totals (route x width occurrences): P0 ${totals.P0}, P1 ${totals.P1}, P2 ${totals.P2}`, '');
  writeFileSync(path.join(SHOTS, 'report.md'), lines.join('\n'));
});
