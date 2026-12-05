import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOARDS, MODULE_IDS, boardById, moduleById, type BoardDef } from './atech';
import { checkPlan, partCounts, planBoard, plannedInputKinds, PLAN_OUTPUT_SCHEMA, type Plan } from './plan';
import { assignPorts } from './ports';
import { PLAN_SYSTEM_PROMPT, planBrief } from './prompt';
import { buildCreateMessage } from '../prompt';

const parts = (...ids: string[]) => ids.map((module) => ({ module, purpose: 'x' }));

/** The owner's kit: two buttons, knob, small screen, distance sensor, speaker, IMU, two light grids. */
const KIT = parts('button', 'button', 'rotary_encoder', 'st7735_tft', 'distance_sensor', 'speaker', 'icm40608', 'neopixel', 'neopixel');

const plan: Plan = {
  title: 'Falling ball timer',
  goal: 'Students drop a ball and see how its distance from the sensor changes.',
  board: '14port',
  flow: {
    nodes: [
      { id: 'n1', text: 'Start', kind: 'start' },
      { id: 'n2', text: 'Hold the ball above the sensor', kind: 'do' },
      { id: 'n3', text: 'Sensor measures the distance', kind: 'sense' },
      { id: 'n4', text: 'Page plots the distance', kind: 'show' },
      { id: 'n5', text: 'Try again?', kind: 'decide' },
      { id: 'n6', text: 'Compare the results', kind: 'end' },
    ],
    edges: [
      { from: 'n1', to: 'n2' },
      { from: 'n2', to: 'n3' },
      { from: 'n3', to: 'n4' },
      { from: 'n4', to: 'n5' },
      { from: 'n5', to: 'n2', label: 'yes' },
      { from: 'n5', to: 'n6', label: 'no' },
    ],
  },
  parts: [
    { module: 'distance_sensor', purpose: 'Measures the ball height' },
    { module: 'button', purpose: 'Starts a run' },
    { module: 'neopixel', purpose: 'Lights up when the ball lands' },
    { module: 'neopixel', purpose: 'Shows the run number' },
  ],
};

describe('plan checks', () => {
  it('accepts a valid plan and reads "" as absent', () => {
    const raw = { ...plan, board: '', flow: { ...plan.flow, edges: plan.flow.edges.map((e) => ({ ...e, label: e.label ?? '' })) } };
    const r = checkPlan(raw);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.plan.board).toBeUndefined();
    expect(planBoard(r.plan)).toBe('14port');
    expect(r.plan.flow.edges[0]!.label).toBeUndefined();
  });

  it('rejects edges to unknown nodes, a second start, duplicate ids and a decision without branches', () => {
    const bad = {
      ...plan,
      flow: {
        nodes: [...plan.flow.nodes, { id: 'n2', text: 'Again', kind: 'start' }, { id: 'n9', text: 'Lonely question', kind: 'decide' }],
        edges: [...plan.flow.edges, { from: 'n6', to: 'nX', label: '' }],
      },
    };
    const r = checkPlan(bad);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.join('\n')).toMatch(/exactly one start node, found 2/);
    expect(r.errors.join('\n')).toMatch(/duplicate node id "n2"/);
    expect(r.errors.join('\n')).toMatch(/flow\.edges\.6\.to: unknown node "nX"/);
    expect(r.errors.join('\n')).toMatch(/decide node "n9" needs at least two outgoing edges/);
  });

  it('rejects unknown modules, long node text and too many nodes', () => {
    const r = checkPlan({
      ...plan,
      parts: [{ module: 'robot_arm', purpose: 'x' }],
      flow: { nodes: [...plan.flow.nodes, ...Array.from({ length: 10 }, (_, i) => ({ id: `m${i}`, text: 'y'.repeat(81), kind: 'do' }))], edges: plan.flow.edges },
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const all = r.errors.join('\n');
    expect(all).toMatch(/parts\.0\.module/);
    expect(all).toMatch(/flow\.nodes\.6\.text/);
    expect(all).toMatch(/flow\.nodes: .*14/);
  });

  it('counts parts per module and finds the input the sensors give', () => {
    expect(partCounts(plan.parts).map((c) => [c.module, c.count])).toEqual([
      ['distance_sensor', 1],
      ['button', 1],
      ['neopixel', 2],
    ]);
    expect(plannedInputKinds(plan)).toEqual(['distance']);
  });

  it('offers the model exactly the known modules and boards', () => {
    const props = (PLAN_OUTPUT_SCHEMA as { properties: Record<string, { enum?: string[]; properties?: Record<string, { items: { properties: Record<string, { enum?: string[] }> } }> ; items?: { properties: Record<string, { enum?: string[] }> } }> }).properties;
    expect(props.board!.enum).toEqual(['', ...BOARDS.map((b) => b.id)]);
    expect(props.parts!.items!.properties.module!.enum).toEqual([...MODULE_IDS]);
    expect(MODULE_IDS).not.toContain('robot_arm');
    for (const id of MODULE_IDS) expect(PLAN_SYSTEM_PROMPT).toContain(`- ${id} (`);
  });
});

describe('module table', () => {
  it('agrees with the sensor registry on every module both list', () => {
    const dir = fileURLToPath(new URL('../../../../registry/modules/', import.meta.url));
    const listed = readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(readFileSync(dir + f, 'utf8')) as { id: string; ports?: number })
      .filter((m) => moduleById(m.id) && m.ports !== undefined);
    expect(listed.length).toBeGreaterThan(0);
    for (const m of listed) expect([m.id, moduleById(m.id)!.ports]).toEqual([m.id, m.ports]);
  });
});

describe('assignPorts', () => {
  it("fits the owner's kit on the 14-port board exactly, 2-port modules on adjacent pairs", () => {
    const r = assignPorts('14port', KIT);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.free).toEqual([]);
    const board = boardById('14port')!;
    const pairs = new Set(board.pairs.map((p) => p.join('+')));
    const used = r.placements.flatMap((p) => p.ports);
    expect(new Set(used).size).toBe(12);
    for (const p of r.placements) {
      if (p.ports.length === 2) expect(pairs.has(p.ports.join('+'))).toBe(true);
      for (const port of p.ports) expect(board.reserved.map((x) => x.port)).not.toContain(port);
    }
    expect(r.placements.map((p) => p.part)).toEqual(KIT.map((_, i) => i));
  });

  it('searches past a first pair choice that blocks the rest', () => {
    // Taking the first listed pair (b, c) leaves no second pair; the only fit is (a, b) and (c, d).
    const chain: BoardDef = { id: 'chain', name: 'Chain', ports: ['a', 'b', 'c', 'd'], reserved: [], layout: [['a', 'b', 'c', 'd']], pairs: [['b', 'c'], ['a', 'b'], ['c', 'd']] };
    const r = assignPorts(chain, parts('speaker', 'rotary_encoder'));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.placements.map((p) => p.ports)).toEqual([['a', 'b'], ['c', 'd']]);
  });

  it('says when there are not enough ports, and names the smallest board that fits', () => {
    const r = assignPorts('4port', parts('button', 'button', 'distance_sensor', 'neopixel'));
    expect(r).toMatchObject({ ok: false, why: { kind: 'ports', needed: 4, available: 3 }, fits: '8port' });
  });

  it('says when adjacent pairs run out although ports are free', () => {
    // The 10-port board has 9 ports but at most 3 disjoint pairs: four 2-port modules need 8 ports, which are free.
    const r = assignPorts('10port', parts('speaker', 'microphone', 'st7735_tft', 'rotary_encoder'));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.why).toEqual({ kind: 'pairs', needed: 4, available: 3 });
    expect(r.fits).toBe('14port');
  });

  it('leaves out the suggestion when no board fits', () => {
    const r = assignPorts('14port', parts(...Array(7).fill('speaker')));
    expect(r).toMatchObject({ ok: false, why: { kind: 'ports', needed: 14, available: 12 } });
    if (!r.ok) expect(r.fits).toBeUndefined();
  });
});

describe('build prompt with an approved plan', () => {
  it('carries the steps, the ports and the input kind into the build request', () => {
    const msg = buildCreateMessage('a falling ball', [], plan);
    expect(msg).toContain('The teacher approved this plan');
    expect(msg).toContain('n5 [decide] Try again? -> n2 (yes), n6 (no)');
    expect(msg).toMatch(/port_\d+: Distance Sensor \(VL53L5CX 8x8 ToF\), Measures the ball height/);
    expect(msg).toContain("The lab's input.kind must be distance");
    expect(planBrief(plan)).toContain('Atech 14-Port Board');
    expect(buildCreateMessage('a falling ball', [])).not.toContain('approved');
  });
});
