import { describe, expect, it } from 'vitest';
import type { Plan } from '@together/labgen/plan';
import { createLab, CreateLabError, requestPlan, type PlanRequest } from './api';
import { layoutFlow, wrapText } from './flowLayout';
import { createPlanFlow } from './planFlow';
import { EXAMPLE_LABS } from './spec';

const plan: Plan = {
  title: 'Tilt and roll',
  goal: 'Tilt the board and watch the ball roll.',
  flow: {
    nodes: [
      { id: 'n1', text: 'Start', kind: 'start' },
      { id: 'n2', text: 'Tilt the board', kind: 'do' },
      { id: 'n3', text: 'The IMU measures the tilt', kind: 'sense' },
      { id: 'n4', text: 'Again?', kind: 'decide' },
      { id: 'n5', text: 'Done', kind: 'end' },
    ],
    edges: [
      { from: 'n1', to: 'n2' },
      { from: 'n2', to: 'n3' },
      { from: 'n3', to: 'n4' },
      { from: 'n4', to: 'n2', label: 'yes' },
      { from: 'n4', to: 'n5', label: 'no' },
    ],
  },
  parts: [{ module: 'icm40608', purpose: 'Measures the tilt' }],
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('plan client', () => {
  it('asks in plan mode, sends the plan to revise, and checks the answer', async () => {
    const sent: unknown[] = [];
    const fetchImpl = (async (_url: string, init: { body: string }) => {
      sent.push(JSON.parse(init.body));
      return json({ plan: { ...plan, board: '' }, ports: { ok: true } });
    }) as unknown as typeof fetch;
    const p = await requestPlan({ prompt: 'a ball on a slope' }, { fetchImpl });
    expect(p.title).toBe('Tilt and roll');
    await requestPlan({ prompt: 'add a beep', plan: p }, { fetchImpl });
    expect(sent).toEqual([
      { prompt: 'a ball on a slope', mode: 'plan' },
      { prompt: 'add a beep', mode: 'plan', plan: p },
    ]);
  });

  it('rejects a plan that fails the checks, and says plainly that planning needs the server', async () => {
    const bad = (async () => json({ plan: { ...plan, parts: [{ module: 'robot_arm', purpose: 'x' }] } })) as unknown as typeof fetch;
    await expect(requestPlan({ prompt: 'x' }, { fetchImpl: bad })).rejects.toMatchObject({ kind: 'invalid' });
    const off = (async () => json({ error: 'unavailable', reason: 'no-key', message: 'The lab assistant is not configured.' }, 503)) as unknown as typeof fetch;
    const err = (await requestPlan({ prompt: 'x' }, { fetchImpl: off }).catch((e) => e)) as CreateLabError;
    expect(err.kind).toBe('unavailable');
    expect(err.message).toBe('Planning a lab needs the lab assistant on the server. The lab assistant is not configured.');
  });

  it('passes the approved plan with a build request', async () => {
    let body: unknown;
    const fetchImpl = (async (_url: string, init: { body: string }) => {
      body = JSON.parse(init.body);
      return json({ spec: EXAMPLE_LABS[0], sources: [] });
    }) as unknown as typeof fetch;
    await createLab({ prompt: 'a ball on a slope', plan }, { fetchImpl });
    expect(body).toEqual({ prompt: 'a ball on a slope', plan });
  });
});

describe('plan flow', () => {
  it('plans, revises with feedback, and builds only on "Build it" with the approved plan', async () => {
    const asked: PlanRequest[] = [];
    const built: { prompt: string; plan: Plan }[] = [];
    const revised: Plan = { ...plan, parts: [...plan.parts, { module: 'speaker', purpose: 'Beeps' }] };
    const flow = createPlanFlow({
      plan: async (req, h) => {
        asked.push(req);
        h.onStatus?.('Analysing the request');
        return asked.length === 1 ? plan : revised;
      },
      build: async (req) => {
        built.push(req);
        return true;
      },
    });
    expect(await flow.getState().ask('a ball on a slope')).toBe(true);
    expect(flow.getState().plan).toEqual(plan);
    expect(built).toHaveLength(0);

    expect(await flow.getState().ask('add a beep')).toBe(true);
    expect(asked[1]).toEqual({ prompt: 'add a beep', plan });
    expect(flow.getState().plan).toEqual(revised);
    expect(flow.getState().request).toBe('a ball on a slope');
    expect(flow.getState().turns.map((t) => [t.text, t.state])).toEqual([
      ['a ball on a slope', 'done'],
      ['add a beep', 'done'],
    ]);

    flow.getState().setBoard('8port');
    expect(await flow.getState().build()).toBe(true);
    expect(built).toEqual([{ prompt: 'a ball on a slope', plan: { ...revised, board: '8port' } }]);
    expect(flow.getState()).toMatchObject({ plan: null, turns: [], busy: false, building: false });
  });

  it('keeps the plan when the build fails, and records a failed plan request', async () => {
    let fail = false;
    const flow = createPlanFlow({
      plan: async () => {
        if (fail) throw new CreateLabError('unavailable', 'Planning a lab needs the lab assistant on the server.');
        return plan;
      },
      build: async () => false,
    });
    await flow.getState().ask('a ball on a slope');
    expect(await flow.getState().build()).toBe(false);
    expect(flow.getState().plan).toEqual(plan);
    fail = true;
    expect(await flow.getState().ask('add a beep')).toBe(false);
    expect(flow.getState().failure).toMatchObject({ kind: 'unavailable' });
    expect(flow.getState().turns.at(-1)).toMatchObject({ text: 'add a beep', state: 'failed' });
    expect(flow.getState().plan).toEqual(plan);
  });
});

describe('flowchart layout', () => {
  it('puts each step below the one before it and draws loops back up the side', () => {
    const l = layoutFlow(plan.flow);
    const y = Object.fromEntries(l.boxes.map((b) => [b.id, b.y]));
    expect(y.n1).toBeLessThan(y.n2!);
    expect(y.n2).toBeLessThan(y.n3!);
    expect(y.n3).toBeLessThan(y.n4!);
    expect(y.n4).toBeLessThan(y.n5!);
    const loop = l.arrows.find((a) => a.from === 'n4' && a.to === 'n2')!;
    expect(loop.back).toBe(true);
    expect(Math.max(...loop.points.map((p) => p[0]))).toBeGreaterThan(Math.max(...l.boxes.map((b) => b.x + b.w)));
    expect(l.width).toBeGreaterThan(loop.labelAt[0]);
  });

  it('wraps at spaces, and between wide characters', () => {
    expect(wrapText('Hold the ball above the sensor', 7)).toEqual(['Hold the', 'ball above', 'the sensor']);
    expect(wrapText('把小球放在传感器上方', 4)).toEqual(['把小球放', '在传感器', '上方']);
  });
});
