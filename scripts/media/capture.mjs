// Captures README stills and a rehearsal-run video from the dev server (default http://localhost:5180).
// Usage: node scripts/media/capture.mjs [--stills-only|--video-only]
// Holds a browser slot (TEAM.md rule 10) while Chromium runs. Everything shown is the in-app Rehearsal source.
import { chromium } from 'playwright';
import { mkdirSync, rmSync, readdirSync, renameSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const BASE = process.env.BASE_URL ?? 'http://localhost:5180';
const OUT = join(root, 'docs/media');
const PUB = join(root, 'apps/web/public/media');
const LOCKS = process.env.LOCK_DIR ?? 'C:/Users/shafe/AppData/Local/Temp/claude/fab129c6516b3d23/02cb3668-5033-40b9-9f7e-588d2c5add84/scratchpad/locks';
const args = process.argv.slice(2);
const doStills = !args.includes('--video-only');
const doVideo = !args.includes('--stills-only');
const ARGS = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'];
const report = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

mkdirSync(OUT, { recursive: true }); mkdirSync(PUB, { recursive: true }); mkdirSync(LOCKS, { recursive: true });

async function takeSlot() {
  for (;;) for (const s of ['b1', 'b2']) {
    try { mkdirSync(join(LOCKS, s)); return join(LOCKS, s); } catch { /* held */ }
    await sleep(0);
  }
}
async function slot() {
  for (;;) {
    for (const s of ['b1', 'b2']) { try { mkdirSync(join(LOCKS, s)); return join(LOCKS, s); } catch { /* held */ } }
    await sleep(15000);
  }
}

async function setTheme(page, theme) {
  await page.evaluate((t) => { try { localStorage.setItem('together.theme', t); } catch {} if (t === 'light') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; }, theme);
}
async function go(page, path, theme) {
  await page.goto(BASE + path, { waitUntil: 'domcontentloaded' });
  await setTheme(page, theme);
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await sleep(1200);
}
async function shot(page, name) {
  const body = (await page.locator('body').innerText()).trim();
  if (/Experiment unavailable|Page not found|Loading experiment/.test(body) || body.length < 80) { report.push(`NOT READY: ${name}`); return; }
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  report.push(`ok: ${name}.png`);
}

async function connectRehearsal(page) {
  for (let i = 0; i < 4; i++) {
    const btn = page.getByRole('button', { name: /^Rehearsal/ }).first();
    if (!(await btn.isVisible().catch(() => false))) await page.locator('summary', { hasText: /Connect|Readiness/ }).first().click().catch(() => {});
    if ((await btn.getAttribute('aria-pressed').catch(() => null)) === 'true') break;
    await btn.click({ timeout: 5000 }).catch(() => {});
    await sleep(2500);
  }
  await sleep(1000);
}
async function predict(page) {
  const num = page.locator('form input[type=number]').first();
  const radio = page.locator('input[name=prediction]').first();
  const area = page.getByLabel('Your prediction');
  if (await num.isVisible().catch(() => false)) await num.fill('1.4');
  else if (await radio.isVisible().catch(() => false)) await page.locator('input[name=prediction][value*="1.4"]').check().catch(() => radio.check());
  else if (await area.isVisible().catch(() => false)) await area.fill('The period grows with the square root of the length.');
  await page.getByRole('button', { name: 'Commit prediction' }).click({ timeout: 3000 }).catch(() => {});
}
async function enterConditions(page, v) {
  const inputs = page.locator('.lab-rail input[type=number]:not([disabled])');
  const n = await inputs.count();
  for (let i = 0; i < n; i++) { const el = inputs.nth(i); if (await el.isVisible() && !(await el.inputValue())) { await el.fill(String(v)); break; } }
}
async function recordOnce(page, L, waitMs) {
  await enterConditions(page, L);
  await sleep(800);
  const rec = page.locator('#lab-record');
  await page.waitForFunction(() => !document.querySelector('#lab-record')?.disabled, null, { timeout: 8000 }).catch(() => report.push('video: record stayed disabled'));
  await rec.click({ timeout: 5000 });
  await sleep(waitMs);
  if (/^Stop/.test((await rec.innerText()).trim())) await rec.click();
  await sleep(1500);
}

async function stills(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  for (const theme of ['light', 'dark']) {
    const sfx = theme === 'light' ? '' : '-dark';
    const only = (n) => theme === 'light' || n === 'home' || n === 'lab';
    for (const [name, path] of [['home', '/'], ['library', '/library'], ['kits', '/kits'], ['atlas', '/atlas'], ['sandbox', '/sandbox']]) {
      if (!only(name)) continue;
      await go(page, path, theme).catch((e) => report.push(`ERR ${name}: ${e.message}`));
      await shot(page, name + sfx);
    }
    // Lab mid-run (Rehearsal source, trial recording)
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await go(page, '/lab/mechanics.pendulum-period', theme);
        await connectRehearsal(page); await predict(page); await enterConditions(page, 0.5); await sleep(600);
        await page.waitForFunction(() => !document.querySelector('#lab-record')?.disabled, null, { timeout: 6000 });
        await page.locator('#lab-record').click({ timeout: 4000 });
        await sleep(6000);
        await shot(page, 'lab' + sfx);
        break;
      } catch (e) { report.push(`ERR lab${sfx} (attempt ${attempt + 1}): ${e.message.split(String.fromCharCode(10))[0]}`); }
    }
    if (theme === 'light') {
      try {
        await go(page, '/studio/mechanics.pendulum-period', theme);
        const body = await page.locator('body').innerText();
        if (!/Must fix/.test(body)) await provokeRefusal(page);
        const after = await page.locator('body').innerText();
        report.push(/Must fix/.test(after) ? 'studio: refusal visible' : 'studio: no refusal could be staged');
        await shot(page, 'studio');
      } catch (e) { report.push(`ERR studio: ${e.message.split('\n')[0]}`); }
    }
  }
  await ctx.close();
}

// Make the draft unrunnable through the UI: set a sampling-rate-like or unit field to an impossible value.
async function provokeRefusal(page) {
  const fields = page.locator('input[type=number]:visible');
  const n = Math.min(await fields.count(), 6);
  for (let i = 0; i < n; i++) { await fields.nth(i).fill('100000').catch(() => {}); await sleep(900); if (/Must fix/.test(await page.locator('body').innerText())) return; }
}

async function video(browser, tmp) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: tmp, size: { width: 1280, height: 720 } } });
  const page = await ctx.newPage();
  await go(page, '/lab/mechanics.pendulum-period', 'light');
  await sleep(1500);
  await connectRehearsal(page);
  await sleep(2000);
  await predict(page); await sleep(1500);
  await recordOnce(page, 0.5, 8000);          // trial 1: period result
  await sleep(2500);
  await page.getByRole('button', { name: 'New trial' }).click({ timeout: 4000 }).catch(() => {});
  await sleep(1000);
  await page.locator('.lab-rail input[type=number]').last().fill('').catch(() => {});
  await recordOnce(page, 1.0, 13000);          // trial 2
  await sleep(1500);
  await page.getByRole('tab', { name: /Compare/i }).click({ timeout: 4000 }).catch(() => report.push('video: compare tab not found'));
  await sleep(4000);
  const vid = page.video();
  await ctx.close();
  return await vid.path();
}

const lock = await slot();
let browser;
try {
  browser = await chromium.launch({ headless: true, args: ARGS });
  if (doStills) await stills(browser);
  if (doVideo) {
    const tmp = join(OUT, '.tmp'); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
    const webm = await video(browser, tmp);
    const py = process.env.PYTHON ?? 'python';
    const ff = execFileSync(py, ['-c', 'import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())']).toString().trim();
    const mp4 = join(OUT, 'rehearsal-run.mp4'), web = join(OUT, 'rehearsal-run.webm');
    execFileSync(ff, ['-y', '-i', webm, '-c:v', 'libx264', '-preset', 'slow', '-crf', '28', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', mp4], { stdio: 'ignore' });
    execFileSync(ff, ['-y', '-i', webm, '-c:v', 'libvpx-vp9', '-crf', '38', '-b:v', '0', '-an', web], { stdio: 'ignore' });
    execFileSync(ff, ['-y', '-ss', '12', '-i', mp4, '-frames:v', '1', join(OUT, 'rehearsal-run-poster.png')], { stdio: 'ignore' });
    rmSync(tmp, { recursive: true, force: true });
    report.push('video: rehearsal-run.mp4 / .webm / poster');
  }
} finally {
  await browser?.close();
  rmSync(lock, { recursive: true, force: true });
}
// Mirror to the web public folder.
const { copyFileSync } = await import('node:fs');
for (const f of readdirSync(OUT)) if (/\.(png|mp4|webm)$/.test(f)) copyFileSync(join(OUT, f), join(PUB, f));
console.log(report.join('\n'));
