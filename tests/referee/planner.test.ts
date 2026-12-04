/**
 * Referee: planKits against an independent exhaustive solver written here from the stated model
 * (carousel: group g in session t does ring position (t+g) mod T; one module unit serves each of its
 * channels once). The product's own bruteForce shares code with planKits, so it is not used as the oracle.
 */
import { describe, expect, it } from 'vitest';
import type { ExperimentManifest, ModuleDescriptor } from '@together/protocol';
import { planKits } from '@together/planner';
import { loadExperiment, raw, reparse, rng, HERO } from './helpers';

type Pool = Record<string, number>;

function makeRegistry(nMod: number): ModuleDescriptor[] {
  return Array.from({ length: nMod }, (_, i) => ({
    id: `m${i}`, vendor: 'Atech', name: `Module ${i}`, ports: 1, status: 'documented-untested', notes: [], eventKeys: {},
    channels: ['a', 'b'].map((c) => ({ id: `m${i}.${c}`, label: `m${i} ${c}`, quantity: { kind: 'length', unit: 'mm' }, shape: 'scalar', evidence: 'documented', calibrationRequired: false, cautions: [] })),
  })) as ModuleDescriptor[];
}

const base = raw(loadExperiment(HERO));
function makeExp(i: number, requires: { id: string; accepts: string[] }[]): ExperimentManifest {
  const m = structuredClone(base);
  m.id = `ref.exp-${i}`;
  m.title = `Exp ${i}`;
  m.apparatus.requires = requires.map((r) => ({ ...r, why: 'x' }));
  return reparse(m);
}

interface Instance {
  exps: { id: string; reqs: string[][] }[];
  inv: Pool;
  groups: number;
  sessions: number;
  weights: Record<string, number>;
  prices: Record<string, number | null>;
  budget?: number;
  maxExtra?: number;
}

function genInstance(seed: number): Instance {
  const r = rng(seed);
  const nMod = 2 + Math.floor(r() * 2);
  const nExp = 2 + Math.floor(r() * 3);
  const exps = Array.from({ length: nExp }, (_, i) => {
    const nReq = 1 + Math.floor(r() * 2);
    const reqs = Array.from({ length: nReq }, () => {
      const accepts = [`m${Math.floor(r() * nMod)}.${r() < 0.5 ? 'a' : 'b'}`];
      if (r() < 0.3) accepts.push(`m${Math.floor(r() * nMod)}.${r() < 0.5 ? 'a' : 'b'}`);
      return [...new Set(accepts)];
    });
    return { id: `ref.exp-${i}`, reqs };
  });
  const inv: Pool = {};
  for (let k = 0; k < nMod; k++) if (r() < 0.6) inv[`m${k}`] = Math.floor(r() * 3);
  const prices: Record<string, number | null> = {};
  for (let k = 0; k < nMod; k++) prices[`m${k}`] = r() < 0.25 ? null : 5 + Math.floor(r() * 20);
  const weights = Object.fromEntries(exps.map((e) => [e.id, 1 + Math.floor(r() * 3)]));
  return {
    exps, inv, prices, weights,
    groups: 1 + Math.floor(r() * 3), sessions: 1 + Math.floor(r() * 3),
    ...(r() < 0.4 ? { budget: Math.floor(r() * 60) } : {}),
    ...(r() < 0.3 ? { maxExtra: Math.floor(r() * 4) } : {}),
  };
}

/** Units of each module one group needs for one choice of provider per requirement. */
function demand(choice: string[]): Pool {
  const perChannel: Record<string, number> = {};
  for (const c of choice) perChannel[c] = (perChannel[c] ?? 0) + 1;
  const out: Pool = {};
  for (const [c, n] of Object.entries(perChannel)) { const m = c.split('.')[0]!; out[m] = Math.max(out[m] ?? 0, n); }
  return out;
}

function* cartesian<T>(lists: T[][]): Generator<T[]> {
  if (!lists.length) { yield []; return; }
  const [h, ...t] = lists;
  for (const x of h!) for (const rest of cartesian(t)) yield [x, ...rest];
}

function* permutationsInto(k: number, T: number): Generator<number[]> {
  const rec = function* (cur: number[]): Generator<number[]> {
    if (cur.length === k) { yield [...cur]; return; }
    for (let q = 0; q < T; q++) if (!cur.includes(q)) yield* rec([...cur, q]);
  };
  yield* rec([]);
}

/** Exhaustive reference: best lexicographic (weight desc, units asc, unknown-price modules asc, known cost asc, #experiments asc). */
function reference(inst: Instance) {
  const n = inst.exps.length;
  let best: number[] | null = null;
  const better = (a: number[], b: number[] | null) => {
    if (!b) return true;
    if (Math.abs(a[0]! - b[0]!) > 1e-9) return a[0]! > b[0]!;
    for (let i = 1; i < a.length; i++) if (Math.abs(a[i]! - b[i]!) > 1e-9) return a[i]! < b[i]!;
    return false;
  };
  for (let mask = 0; mask < 1 << n; mask++) {
    const set = [...Array(n).keys()].filter((i) => mask & (1 << i));
    if (set.length > inst.sessions) continue;
    const optionLists = set.map((i) => [...cartesian(inst.exps[i]!.reqs)].map(demand));
    for (const opts of cartesian(optionLists)) {
      for (const pos of permutationsInto(set.length, inst.sessions)) {
        const ring: (Pool | null)[] = Array(inst.sessions).fill(null);
        pos.forEach((q, j) => (ring[q] = opts[j]!));
        const need: Pool = {};
        for (let t = 0; t < inst.sessions; t++) {
          const col: Pool = {};
          for (let g = 0; g < inst.groups; g++) {
            const d = ring[(t + g) % inst.sessions];
            if (d) for (const [m, k] of Object.entries(d)) col[m] = (col[m] ?? 0) + k;
          }
          for (const [m, k] of Object.entries(col)) need[m] = Math.max(need[m] ?? 0, k);
        }
        const add: Pool = {};
        for (const [m, k] of Object.entries(need)) if (k > (inst.inv[m] ?? 0)) add[m] = k - (inst.inv[m] ?? 0);
        const units = Object.values(add).reduce((a, b) => a + b, 0);
        const unknown = Object.keys(add).filter((m) => typeof inst.prices[m] !== 'number').length;
        const cost = Object.entries(add).reduce((s, [m, k]) => s + (typeof inst.prices[m] === 'number' ? (inst.prices[m] as number) * k : 0), 0);
        if (inst.maxExtra !== undefined && units > inst.maxExtra) continue;
        if (inst.budget !== undefined && (unknown > 0 || cost > inst.budget + 1e-9)) continue;
        const weight = set.reduce((s, i) => s + inst.weights[inst.exps[i]!.id]!, 0);
        const score = [weight, units, unknown, cost, set.length];
        if (better(score, best)) best = score;
      }
    }
  }
  return best!;
}

function run(inst: Instance) {
  const nMod = Math.max(...inst.exps.flatMap((e) => e.reqs.flat()).map((c) => Number(c.slice(1).split('.')[0]))) + 1;
  const catalog = inst.exps.map((e, i) => makeExp(i, e.reqs.map((a, j) => ({ id: `r${j}`, accepts: a }))));
  return planKits(inst.exps.map((e) => ({ experimentId: e.id, weight: inst.weights[e.id] })), {
    catalog, registry: makeRegistry(Math.max(nMod, 3)), inventory: Object.entries(inst.inv).map(([moduleId, count]) => ({ moduleId, count })),
    groups: inst.groups, sessions: inst.sessions, prices: inst.prices, method: 'exact',
    ...(inst.budget !== undefined ? { budget: inst.budget } : {}),
    ...(inst.maxExtra !== undefined ? { maxExtraModules: inst.maxExtra } : {}),
  });
}

describe('planKits equals an independent exhaustive search on random small instances', () => {
  const seeds = Array.from({ length: 60 }, (_, i) => 1000 + i * 7);
  it.each(seeds)('seed %i', (seed) => {
    const inst = genInstance(seed);
    const ref = reference(inst);
    const plan = run(inst);
    const units = Object.values(plan.additions).reduce((a, b) => a + b, 0);
    expect(plan.coveredWeight).toBeCloseTo(ref[0]!, 9);
    expect(units).toBe(ref[1]);
    expect(plan.cost.unknownModules.length).toBe(ref[2]);
    expect(plan.cost.known).toBeCloseTo(ref[3]!, 9);

    // Independent feasibility of the returned schedule: every session fits in the planned pool.
    for (const s of plan.schedule) {
      const used: Pool = {};
      for (const slot of s.slots) for (const [m, k] of Object.entries(slot.modules)) used[m] = (used[m] ?? 0) + k;
      for (const [m, k] of Object.entries(used)) expect(k, `session ${s.session} module ${m}`).toBeLessThanOrEqual(plan.pool[m] ?? 0);
    }
    // Every chosen experiment is done by every group exactly once.
    for (const e of plan.experiments) {
      for (let g = 1; g <= inst.groups; g++) { // schedule groups are 1-based
        const times = plan.schedule.filter((s) => s.slots.find((x) => x.group === g)?.experimentId === e.experimentId).length;
        expect(times, `${e.experimentId} group ${g}`).toBe(1);
      }
    }
  });
});

describe('unknown prices are never summed', () => {
  it('a plan that adds an unknown-priced module reports no total', () => {
    const inst: Instance = {
      exps: [{ id: 'ref.exp-0', reqs: [['m0.a'], ['m1.a']] }], inv: {}, groups: 2, sessions: 1,
      weights: { 'ref.exp-0': 1 }, prices: { m0: 10, m1: null },
    };
    const plan = run(inst);
    expect(plan.additions).toEqual({ m0: 2, m1: 2 });
    expect(plan.cost.total).toBeNull();
    expect(plan.cost.known).toBe(20);
    expect(plan.cost.unknownModules).toEqual(['m1']);
    expect(plan.cost.status).toBe('unknown');
  });

  it('with a budget, unknown-priced modules are not bought unless allowed', () => {
    const inst: Instance = {
      exps: [{ id: 'ref.exp-0', reqs: [['m1.a']] }], inv: {}, groups: 1, sessions: 1,
      weights: { 'ref.exp-0': 1 }, prices: { m1: null }, budget: 1000,
    };
    const plan = run(inst);
    expect(plan.additions).toEqual({});
    expect(plan.coveredWeight).toBe(0);
  });

  it('a module with price 0 is known, not unknown', () => {
    const inst: Instance = {
      exps: [{ id: 'ref.exp-0', reqs: [['m0.a']] }], inv: {}, groups: 1, sessions: 1, weights: { 'ref.exp-0': 1 }, prices: { m0: 0 },
    };
    const plan = run(inst);
    expect(plan.cost.total).toBe(0);
    expect(plan.cost.status).toBe('known');
  });
});
