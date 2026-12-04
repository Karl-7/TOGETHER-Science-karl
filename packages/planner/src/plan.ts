/**
 * Kit planning: which modules to add, and how groups rotate, to cover the most weighted goals.
 *
 * Small instances are solved exactly. Larger ones use greedy weighted maximum coverage: repeatedly
 * add the experiment with the best (goal weight gained) / (1 + units added), keeping the better of the
 * greedy set and the best single experiment.
 */
import { poolSize, type Pool } from './capabilities.js';
import {
  additionsFor,
  arrangements,
  checkAdditions,
  compareScore,
  costOf,
  coveredWeight,
  optionCombos,
  prepare,
  ringPools,
  scoreOf,
  subsets,
  type Cost,
  type Goal,
  type PlanConstraints,
  type Prepared,
  type Ring,
  type Score,
} from './model.js';

export interface PlannedExperiment {
  experimentId: string;
  title: string;
  /** Module units one group uses for it. */
  modules: Pool;
  goals: string[];
}

export interface GoalOutcome {
  goal: string;
  weight: number;
  covered: boolean;
  by: string[];
  reason?: string;
}

export interface KitPlan {
  method: 'exact' | 'heuristic';
  /** Approximation guarantee for heuristic plans. */
  bound?: string;
  coveredWeight: number;
  totalWeight: number;
  /** Units to obtain, in total. */
  additions: Pool;
  /** Where each added unit starts. Units then move with the rotation. */
  perStation: { station: number; add: Pool }[];
  /** Existing inventory plus additions. */
  pool: Pool;
  experiments: PlannedExperiment[];
  /** schedule[s].slots[g] is what group g does in session s. */
  schedule: { session: number; slots: { group: number; experimentId: string | null; modules: Pool }[] }[];
  goals: GoalOutcome[];
  cost: Cost & { status: 'none' | 'known' | 'unknown' };
}

interface Candidate {
  ring: Ring;
  add: Pool;
  score: Score;
}

const DEFAULT_EXACT_LIMIT = 250_000;

/** Best carousel for a fixed experiment set (exhaustive over option choices and ring placements). */
export function bestRingFor(p: Prepared, set: number[]): Candidate | null {
  const T = p.sessions;
  if (set.length > T) return null;
  const weight = coveredWeight(p, set);
  let best: Candidate | null = null;
  for (const combo of optionCombos(p, set)) {
    for (const pos of arrangements(set.length, T)) {
      const ring: Ring = new Array(T).fill(null);
      pos.forEach((q, i) => (ring[q] = { exp: set[i]!, option: combo[i]! }));
      const add = additionsFor(p, ringPools(p, ring));
      if (checkAdditions(p, add)) continue;
      const score = scoreOf(weight, add, p.prices, set.length);
      if (!best || compareScore(score, best.score) < 0) best = { ring, add, score };
    }
  }
  return best;
}

function binom(n: number, k: number): number {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

/** Estimated ring evaluations for exact search. */
export function exactWork(p: Prepared, relevant: number[]): number {
  const n = relevant.length;
  const T = p.sessions;
  const maxOpt = Math.max(1, ...relevant.map((i) => p.exps[i]!.options.length));
  let total = 0;
  for (let k = 0; k <= Math.min(n, T); k++) {
    let placements = 1;
    for (let j = 1; j < k; j++) placements *= T - j;
    total += binom(n, k) * Math.pow(maxOpt, k) * placements;
  }
  return total;
}

function relevantExperiments(p: Prepared): number[] {
  const s = new Set<number>();
  for (const g of p.goals) if (g.weight > 0) for (const i of g.matches) s.add(i);
  return [...s].sort((a, b) => a - b);
}

function exactSearch(p: Prepared, relevant: number[]): Candidate {
  let best: Candidate = { ring: new Array(p.sessions).fill(null), add: {}, score: scoreOf(0, {}, p.prices, 0) };
  for (const sub of subsets(relevant.length, p.sessions)) {
    const set = sub.map((i) => relevant[i]!);
    if (coveredWeight(p, set) < best.score.weight - 1e-9) continue;
    const c = bestRingFor(p, set);
    if (c && compareScore(c.score, best.score) < 0) best = c;
  }
  return best;
}

function ringSet(ring: Ring): number[] {
  return ring.filter((s): s is { exp: number; option: number } => s !== null).map((s) => s.exp);
}

function greedySearch(p: Prepared, relevant: number[]): Candidate {
  const T = p.sessions;
  let current: Candidate = { ring: new Array(T).fill(null), add: {}, score: scoreOf(0, {}, p.prices, 0) };
  while (ringSet(current.ring).length < T) {
    const inSet = new Set(ringSet(current.ring));
    let pick: { cand: Candidate; ratio: number } | null = null;
    for (const e of relevant) {
      if (inSet.has(e)) continue;
      const gain = coveredWeight(p, [...inSet, e]) - current.score.weight;
      if (gain <= 1e-9) continue;
      for (let q = 0; q < T; q++) {
        if (current.ring[q]) continue;
        for (let o = 0; o < p.exps[e]!.options.length; o++) {
          const ring = [...current.ring];
          ring[q] = { exp: e, option: o };
          const add = additionsFor(p, ringPools(p, ring));
          if (checkAdditions(p, add)) continue;
          const score = scoreOf(current.score.weight + gain, add, p.prices, inSet.size + 1);
          const ratio = gain / (1 + Math.max(0, poolSize(add) - poolSize(current.add)));
          if (!pick || ratio > pick.ratio + 1e-12 || (Math.abs(ratio - pick.ratio) <= 1e-12 && compareScore(score, pick.cand.score) < 0)) {
            pick = { cand: { ring, add, score }, ratio };
          }
        }
      }
    }
    if (!pick) break;
    current = pick.cand;
  }
  // Partial enumeration safeguard: the best single experiment can beat a greedy run that spent its budget early.
  for (const e of relevant) {
    const c = bestRingFor(p, [e]);
    if (c && compareScore(c.score, current.score) < 0) current = c;
  }
  return current;
}

/** Spread units over stations: each station gets up to its own peak need, existing units first. */
function homeStations(p: Prepared, ring: Ring, add: Pool): { station: number; add: Pool }[] {
  const T = p.sessions;
  const pools = ringPools(p, ring);
  const need: Pool[] = Array.from({ length: p.groups }, () => ({}));
  for (let g = 0; g < p.groups; g++) {
    for (let t = 0; t < T; t++) {
      const d = pools[(t + g) % T];
      if (d) for (const [m, n] of Object.entries(d)) need[g]![m] = Math.max(need[g]![m] ?? 0, n);
    }
  }
  const out = need.map((_, g) => ({ station: g + 1, add: {} as Pool }));
  for (const [m, extra] of Object.entries(add)) {
    const order = need.map((n, g) => ({ g, n: n[m] ?? 0 })).sort((a, b) => b.n - a.n || a.g - b.g);
    let existing = p.existing[m] ?? 0;
    let left = extra;
    for (const { g, n } of order) {
      const fromExisting = Math.min(existing, n);
      existing -= fromExisting;
      const give = Math.min(left, n - fromExisting);
      if (give > 0) {
        out[g]!.add[m] = give;
        left -= give;
      }
    }
    for (let g = 0; left > 0; g = (g + 1) % p.groups, left--) out[g]!.add[m] = (out[g]!.add[m] ?? 0) + 1;
  }
  return out;
}

function describeModules(pool: Pool): string {
  return Object.entries(pool)
    .map(([m, n]) => `${n} x ${m}`)
    .join(', ');
}

function uncoveredReason(p: Prepared, goalIndex: number, chosen: Candidate): string {
  const g = p.goals[goalIndex]!;
  if (g.matches.length === 0) {
    return g.catalogMatches.length > 0
      ? 'Matching experiments need capabilities no obtainable module provides (rehearsal only).'
      : 'No experiment in the catalog addresses this goal.';
  }
  const reasons: string[] = [];
  for (const e of g.matches) {
    const exp = p.exps[e]!;
    const alone = exp.options
      .map((o) => {
        const ring: (Pool | null)[] = new Array(p.sessions).fill(null);
        ring[0] = o.modules;
        return additionsFor(p, ring);
      })
      .sort((a, b) => poolSize(a) - poolSize(b))[0]!;
    const why = checkAdditions(p, alone);
    if (!why) continue;
    if (why.kind === 'max-extra') reasons.push(`${exp.manifest.id} needs ${why.needed} extra units (${describeModules(alone)}); limit is ${p.maxExtra}.`);
    else if (why.kind === 'unknown-price') reasons.push(`${exp.manifest.id} needs ${why.modules.join(', ')}, whose price is unknown, so the budget cannot be checked.`);
    else reasons.push(`${exp.manifest.id} would cost ${why.cost} (${describeModules(alone)}), over the budget of ${p.budget}.`);
  }
  if (reasons.length === g.matches.length) return reasons.join(' ');
  const used = ringSet(chosen.ring).length;
  return used >= p.sessions
    ? `All ${p.sessions} sessions are used by higher-value experiments.`
    : 'Adding it would exceed the module or budget limits alongside the chosen experiments.';
}

export function planKits(goals: Goal[], constraints: PlanConstraints): KitPlan {
  const p = prepare(goals, constraints);
  const relevant = relevantExperiments(p);
  const mode = constraints.method ?? 'auto';
  const exact = mode === 'exact' || (mode === 'auto' && exactWork(p, relevant) <= (constraints.exactLimit ?? DEFAULT_EXACT_LIMIT));
  const best = exact ? exactSearch(p, relevant) : greedySearch(p, relevant);
  return buildPlan(p, best, exact);
}

function buildPlan(p: Prepared, best: Candidate, exact: boolean): KitPlan {
  const set = ringSet(best.ring);
  const chosen = new Set(set);
  const pools = ringPools(p, best.ring);
  const T = p.sessions;
  const pool: Pool = { ...p.existing };
  for (const [m, n] of Object.entries(best.add)) pool[m] = (pool[m] ?? 0) + n;

  const goals: GoalOutcome[] = p.goals.map((g, gi) => {
    const by = g.matches.filter((i) => chosen.has(i)).map((i) => p.exps[i]!.manifest.id);
    const out: GoalOutcome = { goal: g.label, weight: g.weight, covered: by.length > 0, by };
    if (!out.covered) out.reason = uncoveredReason(p, gi, best);
    return out;
  });

  const experiments: PlannedExperiment[] = best.ring
    .filter((s): s is { exp: number; option: number } => s !== null)
    .map((s) => {
      const e = p.exps[s.exp]!;
      return {
        experimentId: e.manifest.id,
        title: e.manifest.title,
        modules: { ...e.options[s.option]!.modules },
        goals: p.goals.filter((g) => g.matches.includes(s.exp)).map((g) => g.label),
      };
    });

  const schedule = Array.from({ length: T }, (_, t) => ({
    session: t + 1,
    slots: Array.from({ length: p.groups }, (_, g) => {
      const s = best.ring[(t + g) % T];
      return { group: g + 1, experimentId: s ? p.exps[s.exp]!.manifest.id : null, modules: { ...(pools[(t + g) % T] ?? {}) } };
    }),
  }));

  const cost = costOf(best.add, p.prices);
  const plan: KitPlan = {
    method: exact ? 'exact' : 'heuristic',
    coveredWeight: best.score.weight,
    totalWeight: p.goals.reduce((w, g) => w + g.weight, 0),
    additions: { ...best.add },
    perStation: homeStations(p, best.ring, best.add),
    pool,
    experiments,
    schedule,
    goals,
    cost: { ...cost, status: poolSize(best.add) === 0 ? 'none' : cost.total === null ? 'unknown' : 'known' },
  };
  if (!exact) {
    plan.bound =
      'With no module or budget limit binding, greedy weighted maximum coverage under the session limit reaches at least (1 - 1/e) ~ 63% of the optimal goal weight. ' +
      'When module or budget limits bind, experiments share units, so costs are not additive and no constant factor is guaranteed; the plan is the better of the greedy set and the best single experiment.';
  }
  return plan;
}
