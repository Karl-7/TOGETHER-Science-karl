import { describe, expect, it } from 'vitest';
import type { Plan } from '@together/labgen/plan';
import { createLab, CreateLabError, requestPlan, type PlanRequest } from './api';
import { createPlanFlow } from './planFlow';
import { wrapWords } from './PlanChat';
import { EXAMPLE_LABS } from './spec';
import { pickVoice, voicesFor } from './useSpeak';
import { joinWords, SPEECH_LANG } from './useSpeech';

const plan: Plan = {
  title: 'Tilt and roll',
  goal: 'Tilt the board and watch the ball roll.',
  parts: [{ module: 'icm40608', purpose: 'Measures the tilt' }],
};
const reply = 'We tilt the board. Should the screen show the angle?';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('plan client', () => {
  it('sends what the teacher said, the conversation and the plan so far, and checks the answer', async () => {
    const sent: unknown[] = [];
    const fetchImpl = (async (_url: string, init: { body: string }) => {
      sent.push(JSON.parse(init.body));
      return json({ reply, plan: { ...plan, board: '' }, ports: { ok: true } });
    }) as unknown as typeof fetch;
    const first = await requestPlan({ prompt: 'a ball on a slope' }, { fetchImpl });
    expect(first).toEqual({ reply, plan });
    const history = [
      { role: 'teacher' as const, text: 'a ball on a slope' },
      { role: 'assistant' as const, text: reply },
    ];
    await requestPlan({ prompt: 'yes, and a beep', history, plan: first.plan }, { fetchImpl });
    expect(sent).toEqual([
      { prompt: 'a ball on a slope', mode: 'plan' },
      { prompt: 'yes, and a beep', mode: 'plan', history, plan },
    ]);
  });

  it('rejects an answer without a reply or with unknown modules, and says plainly that planning needs the server', async () => {
    const noReply = (async () => json({ plan })) as unknown as typeof fetch;
    await expect(requestPlan({ prompt: 'x' }, { fetchImpl: noReply })).rejects.toMatchObject({ kind: 'invalid' });
    const bad = (async () => json({ reply, plan: { ...plan, parts: [{ module: 'robot_arm', purpose: 'x' }] } })) as unknown as typeof fetch;
    await expect(requestPlan({ prompt: 'x' }, { fetchImpl: bad })).rejects.toMatchObject({ kind: 'invalid' });
    const off = (async () => json({ error: 'unavailable', reason: 'no-key', message: 'The lab assistant is not configured.' }, 503)) as unknown as typeof fetch;
    const err = (await requestPlan({ prompt: 'x' }, { fetchImpl: off }).catch((e) => e)) as CreateLabError;
    expect(err.kind).toBe('unavailable');
    expect(err.message).toBe('Planning a lab needs the lab assistant on the server. The lab assistant is not configured.');
  });

  it('passes the agreed plan with a build request', async () => {
    let body: unknown;
    const fetchImpl = (async (_url: string, init: { body: string }) => {
      body = JSON.parse(init.body);
      return json({ spec: EXAMPLE_LABS[0], sources: [] });
    }) as unknown as typeof fetch;
    await createLab({ prompt: 'a ball on a slope', plan }, { fetchImpl });
    expect(body).toEqual({ prompt: 'a ball on a slope', plan });
  });
});

describe('planning conversation', () => {
  it('keeps the conversation, sends it with each turn, and opens the lab only on request', async () => {
    const asked: PlanRequest[] = [];
    const built: { prompt: string; plan: Plan }[] = [];
    const revised: Plan = { ...plan, parts: [...plan.parts, { module: 'speaker', purpose: 'Beeps' }] };
    const flow = createPlanFlow({
      plan: async (req, h) => {
        asked.push(req);
        h.onStatus?.('Thinking it through');
        return asked.length === 1 ? { reply, plan } : { reply: 'Done: IMU and speaker.', plan: revised };
      },
      build: async (req) => {
        built.push(req);
        return 'tilt-and-roll';
      },
    });
    expect(await flow.getState().ask('a ball on a slope')).toBe(true);
    expect(asked[0]).toEqual({ prompt: 'a ball on a slope', history: [], plan: undefined });
    expect(flow.getState().plan).toEqual(plan);

    expect(await flow.getState().ask('yes, and a beep')).toBe(true);
    expect(asked[1]).toEqual({
      prompt: 'yes, and a beep',
      history: [
        { role: 'teacher', text: 'a ball on a slope' },
        { role: 'assistant', text: reply },
      ],
      plan,
    });
    expect(flow.getState().turns.map((t) => [t.role, t.text])).toEqual([
      ['teacher', 'a ball on a slope'],
      ['assistant', reply],
      ['teacher', 'yes, and a beep'],
      ['assistant', 'Done: IMU and speaker.'],
    ]);
    expect(built).toHaveLength(0);

    flow.getState().setBoard('8port');
    expect(await flow.getState().build()).toBe('tilt-and-roll');
    expect(built).toEqual([{ prompt: 'a ball on a slope', plan: { ...revised, board: '8port' } }]);
    expect(flow.getState()).toMatchObject({ plan: null, turns: [], busy: false, building: false, built: 'tilt-and-roll' });
  });

  it('keeps the lab as it streams in and its Lab Standard reports while building', async () => {
    const r0 = { score: 0.5, checks: [{ id: 'a', label: 'A', passed: false }, { id: 'b', label: 'B', passed: true }], issues: [{ code: 'x', severity: 'error', path: 'p', message: 'm' }] };
    const r1 = { ...r0, score: 1, checks: r0.checks.map((c) => ({ ...c, passed: true })), issues: [] };
    const seen: (string | null)[] = [];
    const flow = createPlanFlow({
      plan: async () => ({ reply, plan }),
      build: async (_req, h) => {
        h.onPartial?.(EXAMPLE_LABS[0]!);
        seen.push(flow.getState().draft?.id ?? null);
        h.onQuality?.(r0, 0);
        h.onQuality?.(r1, 1);
        return 'tilt-and-roll';
      },
    });
    await flow.getState().ask('a ball on a slope');
    expect(await flow.getState().build()).toBe('tilt-and-roll');
    expect(seen).toEqual([EXAMPLE_LABS[0]!.id]);
    expect(flow.getState()).toMatchObject({ built: 'tilt-and-roll', firstQuality: r0, quality: r1, building: false });
    expect(flow.getState().draft?.id).toBe(EXAMPLE_LABS[0]!.id);
  });

  it('keeps the conversation when the build fails, and leaves an unanswered line out of the next turn', async () => {
    let fail = false;
    const asked: PlanRequest[] = [];
    const flow = createPlanFlow({
      plan: async (req) => {
        asked.push(req);
        if (fail) throw new CreateLabError('unavailable', 'Planning a lab needs the lab assistant on the server.');
        return { reply, plan };
      },
      build: async () => {
        throw new CreateLabError('error', 'The lab could not be written. Try again.');
      },
    });
    await flow.getState().ask('a ball on a slope');
    expect(await flow.getState().build()).toBeNull();
    expect(flow.getState().failure).toMatchObject({ kind: 'error' });
    expect(flow.getState().plan).toEqual(plan);
    expect(flow.getState().built).toBeNull();
    fail = true;
    expect(await flow.getState().ask('add a beep')).toBe(false);
    expect(flow.getState().turns.at(-1)).toMatchObject({ text: 'add a beep', state: 'failed' });
    fail = false;
    await flow.getState().ask('add a beep, please');
    expect(asked.at(-1)!.history!.map((l) => l.text)).toEqual(['a ball on a slope', reply]);
  });
});

describe('voice and labels', () => {
  it('reads replies with a US English voice, else another English one', () => {
    const voices = [{ lang: 'sv-SE', name: 'A' }, { lang: 'en_GB', name: 'B' }, { lang: 'en-US', name: 'C' }];
    expect(pickVoice(voices, SPEECH_LANG)?.name).toBe('C');
    expect(pickVoice(voices.slice(0, 2), SPEECH_LANG)?.name).toBe('B');
    expect(pickVoice(voices.slice(0, 1), SPEECH_LANG)).toBeUndefined();
  });

  it('prefers a network (neural) voice of the same region, and keeps the teacher\'s choice while the browser has it', () => {
    const voices = [
      { lang: 'en-US', name: 'Local US', localService: true },
      { lang: 'en-GB', name: 'Online GB', localService: false },
      { lang: 'en-US', name: 'Online US', localService: false },
      { lang: 'sv-SE', name: 'Online SV', localService: false },
    ];
    expect(voicesFor(voices, SPEECH_LANG).map((v) => v.name)).toEqual(['Online US', 'Local US', 'Online GB']);
    expect(pickVoice(voices, SPEECH_LANG)?.name).toBe('Online US');
    expect(pickVoice(voices, SPEECH_LANG, 'Local US')?.name).toBe('Local US');
    expect(pickVoice(voices, SPEECH_LANG, 'Online SV')?.name).toBe('Online US');
    expect(pickVoice(voices, SPEECH_LANG, 'Gone')?.name).toBe('Online US');
  });

  it('joins pieces of speech with one space', () => {
    expect(joinWords('two balls', ' and a ramp', '')).toBe('two balls and a ramp');
    expect(joinWords('', 'hello')).toBe('hello');
  });

  it('breaks module names at spaces to fit a port cell', () => {
    expect(wrapWords('ST7735 TFT Color Display', 12)).toEqual(['ST7735 TFT', 'Color', 'Display']);
    expect(wrapWords('Button', 4)).toEqual(['Button']);
  });
});
