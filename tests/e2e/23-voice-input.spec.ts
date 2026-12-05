// Speaking to the lab assistant: recognition is English and keeps listening through pauses, the words appear in the
// composer as they are heard, and nothing is sent until the teacher sends it. The browser's speech recognition and
// synthesis are replaced by fakes, and the server by a canned planning turn (no model call).
import { expect, test } from './support/fixtures';

const turn = {
  type: 'done',
  reply: 'A ball rolls down a ramp and the board times it. Should the screen show the time?',
  plan: {
    title: 'Ball on a ramp',
    goal: 'Students time a ball rolling down a ramp at different slopes.',
    parts: [{ module: 'distance_sensor', purpose: 'Sees the ball pass' }],
  },
  ports: {},
};

test('speech fills the composer and waits for the teacher to send', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('together-creator', JSON.stringify({ state: { role: 'creator', mine: [], published: [], votes: {}, remote: {} }, version: 1 }));
    type Result = { isFinal: boolean; 0: { transcript: string } };
    const w = window as unknown as Record<string, unknown>;
    const spoken: string[] = [];
    w.__spoken = spoken;
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: { speak: (u: SpeechSynthesisUtterance) => spoken.push(u.lang), cancel: () => {}, getVoices: () => [] },
    });
    class FakeRecognition {
      lang = '';
      continuous = false;
      interimResults = false;
      results: Result[] = [];
      onresult: ((e: { resultIndex: number; results: Result[] }) => void) | null = null;
      onerror: (() => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        w.__rec = this;
      }
      stop() {
        setTimeout(() => this.onend?.(), 0);
      }
      abort() {
        this.stop();
      }
      /** The browser revises the last piece until it is final, then starts a new one. */
      hear(transcript: string, isFinal: boolean) {
        const last = this.results.at(-1);
        const i = last && !last.isFinal ? this.results.length - 1 : this.results.length;
        this.results[i] = { isFinal, 0: { transcript } };
        this.onresult?.({ resultIndex: i, results: this.results });
      }
    }
    w.SpeechRecognition = FakeRecognition;
    w.webkitSpeechRecognition = FakeRecognition;
  });
  const posts: { prompt: string; mode?: string }[] = [];
  await page.route('**/api/create-lab**', async (route) => {
    if (route.request().method() !== 'POST') return route.fulfill({ json: { available: true } });
    posts.push(route.request().postDataJSON());
    return route.fulfill({ headers: { 'content-type': 'application/x-ndjson' }, body: `${JSON.stringify(turn)}\n` });
  });

  await page.goto('/create');
  const box = page.locator('textarea.ask__input');
  await box.fill('Physics:');
  await page.getByRole('button', { name: 'Speak' }).click();
  const rec = await page.evaluate(() => {
    const r = (window as unknown as { __rec: { lang: string; continuous: boolean; interimResults: boolean } }).__rec;
    return { lang: r.lang, continuous: r.continuous, interimResults: r.interimResults };
  });
  expect(rec).toEqual({ lang: 'en-US', continuous: true, interimResults: true });

  const hear = (text: string, isFinal: boolean) =>
    page.evaluate(([t, f]) => (window as unknown as { __rec: { hear: (t: string, f: boolean) => void } }).__rec.hear(t as string, f as boolean), [text, isFinal] as const);
  await hear('a ball rolling', false);
  await expect(box).toHaveValue('Physics: a ball rolling');
  await hear('a ball rolling down a ramp', true);
  // A pause: recognition goes on, and the next words join the first.
  await hear('and a timer', true);
  await expect(box).toHaveValue('Physics: a ball rolling down a ramp and a timer');
  await expect(page.getByRole('button', { name: 'Send' })).toBeDisabled();

  await page.getByRole('button', { name: 'Stop listening' }).click();
  await expect(page.getByRole('button', { name: 'Speak' })).toBeVisible();
  await expect(box).toHaveValue('Physics: a ball rolling down a ramp and a timer');
  await page.waitForTimeout(300);
  expect(posts).toEqual([]);

  // The teacher fixes what was misheard and sends it.
  await box.fill('A ball rolling down a ramp and a timer');
  await box.press('Enter');
  await expect(page.locator('.pc-line[data-role="assistant"]:not(.pc-line--typing)')).toContainText(turn.reply);
  expect(posts).toMatchObject([{ prompt: 'A ball rolling down a ramp and a timer', mode: 'plan' }]);
  expect(await page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken)).toEqual(['en-US']);
});
