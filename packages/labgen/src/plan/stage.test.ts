import { describe, expect, it } from 'vitest';
import { checkPlan, checkPlanTurn, PLAN_OUTPUT_SCHEMA } from './plan';
import { PLAN_SYSTEM_PROMPT } from './prompt';
import { PROP_IDS, STAGE_MOTIONS, STAGE_PROPS, propById, stageTarget } from './stage';

const base = {
  title: 'Walk to the wall',
  goal: 'The board moves toward a wall and the screen shows the distance.',
  board: '',
  parts: [
    { module: 'distance_sensor', purpose: 'Measures the wall' },
    { module: 'st7735_tft', purpose: 'Shows the distance' },
  ],
};
const stage = { module: 'distance_sensor', board: 'upright', motion: 'approach', amount: 20, props: [{ prop: 'wall', size: 250, distance: 40 }, { prop: 'ruler', size: 50, distance: 0 }] };
const turn = (s: unknown) => checkPlanTurn({ ...base, reply: 'The board walks to the wall.', stage: s });
const errors = (s: unknown) => {
  const r = turn(s);
  return r.ok ? [] : r.errors;
};

describe('plan stage', () => {
  it('accepts a stage the model wrote in the same turn and keeps it on the plan', () => {
    const r = turn(stage);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.plan.stage).toEqual(stage);
    // The client sends the plan back each turn: the same check passes it again unchanged.
    expect(checkPlan(r.plan)).toEqual({ ok: true, plan: r.plan });
  });

  it('reads a stage whose board is "" as no stage yet, and a plan without one as before', () => {
    const r = turn({ ...stage, board: '' });
    expect(r.ok && r.plan.stage).toBe(undefined);
    const plain = checkPlan({ ...base, board: undefined });
    expect(plain.ok && plain.plan.stage).toBe(undefined);
  });

  it('rejects props and modules it does not know, and a module the plan does not use', () => {
    expect(errors({ ...stage, props: [{ prop: 'trampoline', size: 100, distance: 10 }] }).join('\n')).toMatch(/^stage\.props\.0\.prop:/m);
    expect(errors({ ...stage, module: 'robot_arm' }).join('\n')).toMatch(/^stage\.module:/m);
    expect(errors({ ...stage, module: 'icm40608' })).toEqual(['stage.module: icm40608 is not one of the parts']);
  });

  it('rejects a stage that cannot happen: a prop twice, a hanging board without its string, a swing that does not hang, an approach to nothing', () => {
    const wall = stage.props[0]!;
    expect(errors({ ...stage, props: [wall, wall] }).join('\n')).toMatch(/stage\.props\.1\.prop: wall is listed twice/);
    expect(errors({ ...stage, board: 'hanging', motion: 'still' }).join('\n')).toMatch(/stage\.board: a hanging board needs the string/);
    expect(errors({ ...stage, motion: 'swing', props: [...stage.props, { prop: 'string', size: 50, distance: 0 }] }).join('\n')).toMatch(/stage\.motion: swing needs a hanging board/);
    expect(errors({ ...stage, props: [{ prop: 'ruler', size: 30, distance: 0 }] }).join('\n')).toMatch(/stage\.motion: approach needs a prop/);
  });

  it("clamps each size to its prop's own range, a distance to zero and an amount to what the motion allows", () => {
    const sizes = STAGE_PROPS.filter((p) => p.rest !== 'hang').map((p, i) => ({ prop: p.id, size: i % 2 ? p.size.max * 10 : p.size.min / 10, distance: -5 }));
    const r = turn({ ...stage, motion: 'tilt', amount: 400, props: sizes });
    expect(r.ok).toBe(true);
    if (!r.ok || !r.plan.stage) return;
    r.plan.stage.props.forEach((p, i) => {
      const def = propById(p.prop)!;
      expect(p.size).toBe(i % 2 ? def.size.max : def.size.min);
      expect(p.distance).toBe(0);
    });
    expect(r.plan.stage.amount).toBe(STAGE_MOTIONS.tilt.max);
    // A board cannot move further toward a prop than the prop is away.
    const near = turn({ ...stage, amount: 1000 });
    expect(near.ok && near.plan.stage?.amount).toBe(40);
  });

  it('aims a motion at the nearest prop in front of the module', () => {
    const props = [
      { prop: 'wall', size: 200, distance: 80 },
      { prop: 'table', size: 100, distance: 0 },
      { prop: 'book', size: 20, distance: 30 },
    ] as const;
    expect(stageTarget(props)).toBe(2);
    expect(stageTarget([props[1]])).toBe(-1);
  });

  it('offers the model exactly the prop library, and the prompt lists every prop with its range', () => {
    const s = (PLAN_OUTPUT_SCHEMA as { properties: { stage: { properties: { props: { items: { properties: { prop: { enum: string[] } } } } } } } }).properties.stage;
    expect(s.properties.props.items.properties.prop.enum).toEqual([...PROP_IDS]);
    for (const p of STAGE_PROPS) expect(PLAN_SYSTEM_PROMPT).toContain(`${p.id}${p.real ? '' : '*'} (${p.size.of} ${p.size.min}-${p.size.max} cm`);
  });
});

