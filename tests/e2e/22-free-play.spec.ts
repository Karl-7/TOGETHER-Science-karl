// Goal journeys: every experiment is won with touch alone (mouse, keyboard or the on-stage controls), then the
// celebration ("You did it!") must appear and the "Why?" card must show its picture.
//
// Each test drives the real stage. Win conditions come from each experience's model: holding a position, reaching
// a heat, charging stars, and so on. Screenshots of each win go to the private shots folder.
// Runs on desktop-wide (1440 x 900) only: `npx playwright test tests/e2e/22-goals.spec.ts --project=desktop-wide`.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from './support/fixtures';

const SHOTS = process.env.E2E_GOALS_SHOTS ?? 'C:/Users/shafe/Desktop/Projects/TOGETHER-Science-private/shots/goals';
const WIN_TIMEOUT = 70_000;

async function open(page: Page, id: string) {
  await page.goto(`/play/${id}`);
  await expect(page.getByRole('button', { name: 'Start' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.locator('.player__stage')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(800);
}

/** The first canvas on the stage, the surface most experiences are played on. */
function surface(page: Page): Locator {
  return page.locator('.player__stage canvas').first();
}

async function box(loc: Locator) {
  const b = await loc.boundingBox();
  if (!b) throw new Error('stage surface has no box');
  return b;
}

/** Celebration, screenshot, then the Why card with its picture. */
async function expectWin(page: Page, id: string) {
  await expect(page.getByRole('heading', { name: 'You did it!' })).toBeVisible({ timeout: WIN_TIMEOUT });
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${id}-win.png`) });
  await page.getByRole('button', { name: 'Why?' }).click();
  await expect(page.locator('.why').getByRole('img').first()).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.why__text')).toBeVisible();
}

test.describe('Goals: every experiment won by touch', () => {
  test('magnets: drag the magnets together until they snap', async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, 'magnets');
    const b = await box(surface(page));
    const y = b.y + b.height / 2;
    // Attract mode (default): drag the right-hand magnet in to the middle and hold it there.
    await page.mouse.move(b.x + b.width * 0.95, y);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, y, { steps: 25 });
    await page.mouse.up();
    await expectWin(page, 'magnets');
  });

  test('bat-echo: sweep the hand along the axis and hold on the hidden moth', async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, 'bat-echo');
    const b = await box(surface(page));
    // Geometry copied from bat-echo/scene.ts (landscape). Moth sits 120-320 mm; spots every 30 mm cover it.
    const u = Math.min(72, b.height * 0.08);
    const ox = Math.max(b.width * 0.12, u * 3.7);
    const len = b.width * 0.96 - ox;
    const DIST_MIN = 30;
    const DIST_MAX = 400;
    const NEAR = 0.1;
    const FAR = 0.9;
    const xAt = (mm: number) => {
      const pos = NEAR + (FAR - NEAR) * ((mm - DIST_MIN) / (DIST_MAX - DIST_MIN));
      return b.x + ox + pos * len;
    };
    const y = b.y + b.height / 2;
    await page.mouse.move(xAt(120), y);
    await page.mouse.down();
    for (let mm = 120; mm <= 330; mm += 30) {
      await page.mouse.move(xAt(mm), y, { steps: 6 });
      await page.waitForTimeout(2600);
      if (await page.getByRole('heading', { name: 'You did it!' }).isVisible()) break;
    }
    await page.mouse.up();
    await expectWin(page, 'bat-echo');
  });

  test('careful-pour: tip the jug gently through all three liquids', async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, 'careful-pour');
    const b = await box(surface(page));
    const x = b.x + b.width / 2;
    const y = b.y + b.height / 2;
    // Pour rate is the pointer's drop from the first move: 0.25 of the gentle band (gentle is under 0.38).
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 2, { steps: 2 });
    await page.mouse.move(x, y + 2 + 0.075 * b.height, { steps: 20 });
    // The pour must keep running until the win; releasing the pointer first would stop it.
    await expect(page.getByRole('heading', { name: 'You did it!' })).toBeVisible({ timeout: WIN_TIMEOUT });
    await page.mouse.up();
    await expectWin(page, 'careful-pour');
  });

  test('melt-and-boil: drag up to turn up the heat until it boils', async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, 'melt-and-boil');
    const b = await box(surface(page));
    const x = b.x + b.width / 2;
    const y = b.y + b.height * 0.8;
    // Dragging up 260 px is the full heat range (heat = base - drop / 260).
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 1, { steps: 2 });
    await page.mouse.move(x, y - 260, { steps: 60 });
    await page.mouse.up();
    await expectWin(page, 'melt-and-boil');
  });

  test('see-sound: drag up to be loud and hold it until every star lights', async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, 'see-sound');
    const b = await box(page.locator('.player__stage'));
    // Loudness is the height above the bottom of the box: at the top it is full. Pitch is the horizontal position.
    const top = b.y + 6;
    await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.9);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width * 0.5, top, { steps: 25 });
    for (const fx of [0.2, 0.8, 0.5]) {
      await page.mouse.move(b.x + b.width * fx, top, { steps: 25 });
      if (await page.getByRole('heading', { name: 'You did it!' }).isVisible()) break;
      await page.waitForTimeout(1500);
    }
    await page.mouse.up();
    await expectWin(page, 'see-sound');
  });

  test('colour-mixer: dial the red and green lights up and blue down to make yellow', async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, 'colour-mixer');
    // First target is Yellow (1, 1, 0). Each dial starts at 50 percent; a key press moves it 5 points.
    const red = page.getByRole('slider', { name: /Red light/ });
    const green = page.getByRole('slider', { name: /Green light/ });
    const blue = page.getByRole('slider', { name: /Blue light/ });
    await red.focus();
    for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowUp');
    await green.focus();
    for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowUp');
    await blue.focus();
    for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowDown');
    await expectWin(page, 'colour-mixer');
  });

  test('breath-cloud: breathe into the room, open the window, and the air clears', async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, 'breath-cloud');
    const hold = page.getByRole('button', { name: 'Hold to breathe' });
    await hold.hover();
    await page.mouse.down();
    // Hold until the room is stuffy and the hint asks for the window.
    const hint = page.locator('.air-hint');
    for (let i = 0; i < 120; i++) {
      if ((await hint.count()) && /Tap the window/.test((await hint.first().textContent()) ?? '')) break;
      await page.waitForTimeout(250);
    }
    // The window is the right-hand pane of the drawing; a press on it toggles the window (onCanvasDown).
    // The finger is still down: the hold button steps aside at "Tap the window" and breathing must stop with it,
    // so opening the window alone clears the room.
    await page.mouse.click(1030, 300);
    await expectWin(page, 'breath-cloud');
  });

  test('thirsty-plant: pour the water in, then hold the soil in the happy zone until it blooms', async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, 'thirsty-plant');
    // Keyboard pour: holding Space on "Hold to pour water" tips the can over the pot. Pour in short pulses and
    // wait between them so the soil can settle into the happy band.
    const pourKey = page.getByRole('button', { name: 'Hold to pour water' });
    await pourKey.focus();
    const hint = page.locator('.air-hint');
    const started = Date.now();
    while (Date.now() - started < 75_000) {
      if (await page.getByRole('heading', { name: 'You did it!' }).isVisible()) break;
      const text = ((await hint.count()) ? await hint.first().textContent() : '') ?? '';
      if (/Needs more water|Water the pot|Drag the can/.test(text)) {
        await page.keyboard.down(' ');
        await page.waitForTimeout(450);
        await page.keyboard.up(' ');
        await page.waitForTimeout(1500);
      } else {
        await page.waitForTimeout(400);
      }
    }
    await expectWin(page, 'thirsty-plant');
  });

  test('earthquake: turn on the base and shake hard until the city stands for three seconds', async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, 'earthquake');
    // The base (springy) makes the tower stay upright; the shake slider sets the strength (0 to 100).
    const base = page.locator('button.eq-base');
    if ((await base.getAttribute('aria-pressed')) !== 'true') await base.click();
    await page.waitForTimeout(2000);
    const slider = page.getByLabel('Shake strength');
    await slider.focus();
    await page.keyboard.press('Home');
    for (let i = 0; i < 70; i++) await page.keyboard.press('ArrowRight');
    await expectWin(page, 'earthquake');
  });

  // Marble run is proven winnable on the pure model (model.test.ts, "every level can be won by tilt alone").
  // A browser run stays fixme: the board is canvas-only and the page exposes no marble position, so a drag
  // controller cannot close its feedback loop, and the in-browser tilt is smoothed. Needs a debug hook for state.
  test.fixme('marble-run: tilt the board so the marble reaches the cup on every level', async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, 'marble-run');
    const b = await box(surface(page));
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await expectWin(page, 'marble-run');
  });
});
