import { describe, expect, it } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { EXAMPLE_LABS, type LabSpec } from '@together/labspec';
import { createLabgenState, createLabHttpHandler, handleCreateLab, prepareCreateLab, type LabClient, type LabEvent, type LabStream } from './index';
import { toWire } from './prompt';
import { issuesToFix, needsRepair, QUALITY_MIN_SCORE, type QualityChecker, type QualityReport } from './quality';

const ENV = { ANTHROPIC_API_KEY: 'sk-test-secret' };
const lab = EXAMPLE_LABS[0]!;
const labJson = JSON.stringify(toWire(lab));

type Usage = { input_tokens: number; output_tokens: number };
type Reply = { text: string; stop?: string; usage?: Usage };

/** A fake SDK client that streams each reply and reports the usage it is given. */
function fakeClient(replies: Reply[]) {
  const calls: Record<string, unknown>[] = [];
  const client: LabClient = {
    beta: {
      messages: {
        stream(params) {
          calls.push(params as unknown as Record<string, unknown>);
          const reply = replies.shift();
          const listeners: ((d: string, s: string) => void)[] = [];
          const s: LabStream = {
            on(_e, l) {
              listeners.push(l);
              return s;
            },
            async finalMessage() {
              if (!reply) throw new Error('no more replies');
              listeners.forEach((l) => l(reply.text, reply.text));
              await new Promise((r) => setTimeout(r, 0));
              return {
                id: 'msg',
                type: 'message',
                role: 'assistant',
                model: 'claude-opus-5-5',
                content: [{ type: 'text', text: reply.text, citations: null }],
                stop_reason: reply.stop ?? 'end_turn',
                stop_sequence: null,
                usage: reply.usage ?? { input_tokens: 1, output_tokens: 1 },
              } as unknown as Anthropic.Beta.Messages.BetaMessage;
            },
            abort() {},
          };
          return s;
        },
      },
    },
  };
  return { client, calls };
}

const report = (score: number, issues: QualityReport['issues'] = []): QualityReport => ({
  score,
  checks: [{ id: 'signs', label: 'Readouts match the input sign', passed: issues.length === 0 }],
  issues,
  samples: 9,
});
const SIGN_ERROR = { code: 'sign', severity: 'error' as const, path: 'readouts[0].expr', message: 'The readout shows the tilt with the opposite sign.', fix: 'Use angle instead of -input.' };
const CLEAN = report(96);
const BROKEN = report(70, [SIGN_ERROR, { code: 'label', severity: 'warning', path: 'scene.objects[4].label', message: 'A line passes through the label.' }]);

/** Scores the original example lab with `before` and any other version with `after`. */
const checker = (before: QualityReport, after: QualityReport): QualityChecker => (spec: LabSpec) => (spec.title === lab.title ? before : after);
const retitle = (title: string) => JSON.stringify({ ops: [{ op: 'replace', path: '/title', value: title }] });

const ctx = (client: LabClient, quality: QualityChecker | null, env: Record<string, string> = ENV) => ({ client, state: createLabgenState(env), ip: '1.2.3.4', quality });

async function run(body: unknown, client: LabClient, quality: QualityChecker | null, env: Record<string, string> = ENV) {
  const events: LabEvent[] = [];
  const job = prepareCreateLab(body, env, ctx(client, quality, env));
  if (!job.ok) throw new Error('refused');
  const result = await job.run((e) => events.push(e));
  return { result, events, quality: events.filter((e): e is Extract<LabEvent, { type: 'quality' }> => e.type === 'quality') };
}

describe('quality helpers', () => {
  it('asks for a repair on errors or a low score, errors first', () => {
    expect(needsRepair(CLEAN)).toBe(false);
    expect(needsRepair(BROKEN)).toBe(true);
    expect(needsRepair(report(QUALITY_MIN_SCORE - 1))).toBe(true);
    expect(needsRepair(report(99, [SIGN_ERROR]))).toBe(true);
    const mixed = report(80, [{ code: 'w', severity: 'warning', path: 'a', message: 'w' }, SIGN_ERROR]);
    expect(issuesToFix(mixed).map((i) => i.severity)).toEqual(['error', 'warning']);
  });
});

describe('quality gate', () => {
  it('runs one repair round on errors and sends the issues as a precise list', async () => {
    const { client, calls } = fakeClient([{ text: labJson }, { text: retitle('Pendulum length and swing time') }]);
    const { result, events, quality } = await run({ prompt: 'pendulum' }, client, checker(BROKEN, CLEAN));
    expect(calls).toHaveLength(2);
    const user = (calls[1]!.messages as { role: string; content: string }[]).at(-1)!.content;
    expect(user).toContain('- [error] readouts[0].expr: The readout shows the tilt with the opposite sign. Fix: Use angle instead of -input.');
    expect(user).toContain('- [warning] scene.objects[4].label: A line passes through the label.');
    expect(user).toContain(lab.title);
    expect(user).toMatch(/Reply with a patch/);
    expect((calls[1]!.output_config as { format?: unknown }).format).toBeUndefined();
    expect(events).toContainEqual({ type: 'status', text: 'Fixing 2 issues' });
    expect(quality.map((q) => [q.round, q.report.score])).toEqual([[0, 70], [1, 96]]);
    expect(result).toMatchObject({ status: 200, body: { spec: { title: 'Pendulum length and swing time' }, quality: { score: 96 } } });
  });

  it('skips the repair round on a clean lab', async () => {
    const { client, calls } = fakeClient([{ text: labJson }]);
    const { result, events, quality } = await run({ prompt: 'pendulum' }, client, checker(CLEAN, CLEAN));
    expect(calls).toHaveLength(1);
    expect(quality).toEqual([{ type: 'quality', report: CLEAN, round: 0 }]);
    expect(events.some((e) => e.type === 'status' && e.text.startsWith('Fixing'))).toBe(false);
    expect(result).toMatchObject({ status: 200, body: { spec: { title: lab.title }, quality: CLEAN } });
  });

  it('keeps the original when the repaired version scores lower', async () => {
    const worse = report(60, [SIGN_ERROR]);
    const { client, calls } = fakeClient([{ text: labJson }, { text: retitle('A worse lab') }]);
    const { result, quality } = await run({ prompt: 'pendulum' }, client, checker(BROKEN, worse));
    expect(calls).toHaveLength(2);
    expect(quality.map((q) => [q.round, q.report.score])).toEqual([[0, 70], [1, 60]]);
    expect(result).toMatchObject({ status: 200, body: { spec: { title: lab.title }, quality: { score: 70 } } });
  });

  it('keeps the original when the repair does not apply or does not validate', async () => {
    const bad = JSON.stringify({ ops: [{ op: 'replace', path: '/readouts/0/expr', value: 'nope * 2' }] });
    const { client, calls } = fakeClient([{ text: labJson }, { text: bad }]);
    const { result, quality } = await run({ prompt: 'pendulum' }, client, checker(BROKEN, CLEAN));
    expect(calls).toHaveLength(2);
    expect(quality.map((q) => q.round)).toEqual([0]);
    expect(result).toMatchObject({ status: 200, body: { spec: { title: lab.title }, quality: { score: 70 } } });
  });

  it('respects the dollar cap: no repair call once the budget is spent', async () => {
    // The draft reports a million output tokens, far past the default $5 cap, so the repair cannot be afforded.
    const { client, calls } = fakeClient([{ text: labJson, usage: { input_tokens: 1000, output_tokens: 1_000_000 } }, { text: retitle('Never sent') }]);
    const { result, quality } = await run({ prompt: 'pendulum' }, client, checker(BROKEN, CLEAN));
    expect(calls).toHaveLength(1);
    expect(quality.map((q) => q.round)).toEqual([0]);
    expect(result).toMatchObject({ status: 200, body: { spec: { title: lab.title }, quality: { score: 70 } } });
  });

  it('bounds the repair call by what is left of the dollar cap', async () => {
    const env = { ...ENV, LABGEN_MAX_USD: '1' };
    const { client, calls } = fakeClient([{ text: labJson, usage: { input_tokens: 1000, output_tokens: 20_000 } }, { text: retitle('Pendulum length and swing time') }]);
    const { result } = await run({ prompt: 'pendulum' }, client, checker(BROKEN, CLEAN), env);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.max_tokens as number).toBeLessThan(4000);
    expect(result.status).toBe(200);
  });

  it('checks edits too, repairing the patched lab', async () => {
    const original: LabSpec = { ...lab, id: 'my-lab' };
    const { client, calls } = fakeClient([{ text: JSON.stringify({ ops: [{ op: 'replace', path: '/summary', value: 'Change the length and watch the period.' }] }) }, { text: retitle('Pendulum length and swing time') }]);
    const { result, quality } = await run({ prompt: 'shorter summary', refine: original }, client, checker(BROKEN, CLEAN));
    expect(calls).toHaveLength(2);
    expect(quality.map((q) => q.round)).toEqual([0, 1]);
    expect(result).toMatchObject({ status: 200, body: { spec: { id: 'my-lab', title: 'Pendulum length and swing time', summary: 'Change the length and watch the period.' }, quality: { score: 96 } } });
  });

  it('is off when no check is available', async () => {
    const { client, calls } = fakeClient([{ text: labJson }]);
    const { result, quality } = await run({ prompt: 'pendulum' }, client, null);
    expect(calls).toHaveLength(1);
    expect(quality).toHaveLength(0);
    expect(result.status).toBe(200);
    expect('quality' in result.body).toBe(false);
  });

  it('leaves plan mode unchanged', async () => {
    const turn = { reply: 'We tilt the board. Shall the screen show the angle?', title: 'Tilt and roll', goal: 'Tilt the board and watch a ball roll.', board: '', parts: [{ module: 'icm40608', purpose: 'Measures the tilt' }] };
    const { client, calls } = fakeClient([{ text: JSON.stringify(turn) }]);
    const { result, quality } = await run({ prompt: 'slope', mode: 'plan' }, client, () => BROKEN);
    expect(calls).toHaveLength(1);
    expect(quality).toHaveLength(0);
    expect(result).toMatchObject({ status: 200, body: { plan: { title: 'Tilt and roll' } } });
  });

  it('streams quality events in order and puts the report in done', async () => {
    const chunks: string[] = [];
    const res = { status: () => res, setHeader() {}, json() {}, write: (c: string) => chunks.push(c), end() {} };
    const { client } = fakeClient([{ text: labJson }, { text: retitle('Pendulum length and swing time') }]);
    await createLabHttpHandler({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { prompt: 'pendulum' } }, res, ENV, {
      client,
      state: createLabgenState(ENV),
      quality: checker(BROKEN, CLEAN),
    });
    const events = chunks.map((c) => JSON.parse(c) as Record<string, unknown>).filter((e) => e.type !== 'partial');
    expect(events.map((e) => (e.type === 'quality' ? `quality ${String(e.round)}` : e.type === 'status' ? String(e.text) : String(e.type)))).toEqual([
      'Designing the lab',
      'Checking the lab against the standard',
      'quality 0',
      'Fixing 2 issues',
      'quality 1',
      'done',
    ]);
    expect(events.at(-1)).toMatchObject({ type: 'done', spec: { title: 'Pendulum length and swing time' }, quality: { score: 96 } });
  });
});
