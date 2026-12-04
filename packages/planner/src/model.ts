/**
 * The planning model shared by `planKits` and `bruteForce`.
 *
 * A class has `groups` groups and `sessions` sessions. Every group carries out every chosen experiment
 * exactly once, on a carousel: experiments (and idle slots) sit in a ring of `sessions` positions and
 * group g in session t does position (t + g) mod sessions. Module units move between groups between
 * sessions, so the class needs, for each module, the largest number of units in use in any one session.
 */
import type { ExperimentManifest, ModuleDescriptor } from '@together/protocol';
import { experimentOptions, poolFromInventory, poolSize, shortfall, type DemandOption, type InventoryItem, type Pool } from './capabilities.js';

export type Goal = { experimentId: string; weight?: number } | { objective: string; weight?: number };

export interface PlanConstraints {
  catalog: ExperimentManifest[];
  registry: ModuleDescriptor[];
  inventory: InventoryItem[];
  /** Groups working at the same time (one station each). */
  groups: number;
  sessions: number;
  /** Most extra module units the plan may add. Default: unlimited. */
  maxExtraModules?: number;
  /** Spending limit in the same currency as `prices`. Only known prices count toward it. */
  budget?: number;
  /** Unit price per module id. `null` or absent means unknown; unknown prices are never estimated. */
  prices?: Record<string, number | null>;
  /** With a budget set, permit buying modules whose price is unknown. Default false. */
  allowUnknownPrices?: boolean;
  /** Force a method. Default 'auto' (exact when the search is small). */
  method?: 'auto' | 'exact' | 'heuristic';
  /** Largest estimated number of evaluations for which 'auto' chooses exact search. */
  exactLimit?: number;
}

export interface PreparedGoal {
  label: string;
  weight: number;
  /** Indexes into `exps` that satisfy this goal. */
  matches: number[];
  /** Ids of every catalog experiment that addresses this goal, runnable or not. */
  catalogMatches: string[];
}

export interface PreparedExperiment {
  manifest: ExperimentManifest;
  options: DemandOption[];
}

export interface Prepared {
  goals: PreparedGoal[];
  /** Experiments that some obtainable module set can run. */
  exps: PreparedExperiment[];
  existing: Pool;
  groups: number;
  sessions: number;
  maxExtra: number;
  budget: number | undefined;
  prices: Record<string, number | null>;
  allowUnknown: boolean;
}

export function goalLabel(g: Goal): string {
  return 'experimentId' in g ? g.experimentId : g.objective;
}

function norm(s: string): string {
  return s.trim().toLowerCase();
}

/** A goal names an experiment id, or an objective matched against learning.objective or curriculum codes. */
export function goalMatches(g: Goal, m: ExperimentManifest): boolean {
  if ('experimentId' in g) return g.experimentId === m.id;
  const o = norm(g.objective);
  if (norm(m.learning.objective) === o) return true;
  return m.learning.curriculum.some((c) => norm(c.code) === o || norm(`${c.framework}:${c.code}`) === o);
}

export function prepare(goals: Goal[], c: PlanConstraints): Prepared {
  if (!Number.isInteger(c.groups) || c.groups < 1) throw new Error('groups must be a positive integer');
  if (!Number.isInteger(c.sessions) || c.sessions < 1) throw new Error('sessions must be a positive integer');
  const exps: PreparedExperiment[] = [];
  for (const manifest of c.catalog) {
    const options = experimentOptions(manifest, c.registry);
    if (options.length > 0) exps.push({ manifest, options });
  }
  return {
    goals: goals.map((g) => ({
      label: goalLabel(g),
      weight: g.weight ?? 1,
      matches: exps.map((e, i) => (goalMatches(g, e.manifest) ? i : -1)).filter((i) => i >= 0),
      catalogMatches: c.catalog.filter((m) => goalMatches(g, m)).map((m) => m.id),
    })),
    exps,
    existing: poolFromInventory(c.inventory),
    groups: c.groups,
    sessions: c.sessions,
    maxExtra: c.maxExtraModules ?? Number.POSITIVE_INFINITY,
    budget: c.budget,
    prices: c.prices ?? {},
    allowUnknown: c.budget === undefined ? true : c.allowUnknownPrices === true,
  };
}

export function coveredWeight(p: Prepared, set: number[]): number {
  const s = new Set(set);
  return p.goals.reduce((w, g) => (g.matches.some((i) => s.has(i)) ? w + g.weight : w), 0);
}

/** Units of each module in use in the busiest session of the carousel `ring` (length = sessions). */
export function requiredPool(ring: (Pool | null)[], groups: number): Pool {
  const T = ring.length;
  const out: Pool = {};
  for (let t = 0; t < T; t++) {
    const col: Pool = {};
    for (let g = 0; g < groups; g++) {
      const d = ring[(t + g) % T];
      if (!d) continue;
      for (const [m, n] of Object.entries(d)) col[m] = (col[m] ?? 0) + n;
    }
    for (const [m, n] of Object.entries(col)) out[m] = Math.max(out[m] ?? 0, n);
  }
  return out;
}

export interface Cost {
  /** Sum over additions with a known price. */
  known: number;
  /** Module ids added whose price is unknown. */
  unknownModules: string[];
  /** Total, or null when any added module's price is unknown. */
  total: number | null;
}

export function costOf(add: Pool, prices: Record<string, number | null>): Cost {
  let known = 0;
  const unknownModules: string[] = [];
  for (const [m, n] of Object.entries(add)) {
    if (n <= 0) continue;
    const price = prices[m];
    if (typeof price === 'number' && Number.isFinite(price)) known += price * n;
    else unknownModules.push(m);
  }
  unknownModules.sort();
  return { known, unknownModules, total: unknownModules.length > 0 ? null : known };
}

export type Infeasibility = { kind: 'max-extra'; needed: number } | { kind: 'unknown-price'; modules: string[] } | { kind: 'budget'; cost: number };

export function checkAdditions(p: Prepared, add: Pool): Infeasibility | null {
  const n = poolSize(add);
  if (n > p.maxExtra) return { kind: 'max-extra', needed: n };
  if (p.budget !== undefined) {
    const cost = costOf(add, p.prices);
    if (!p.allowUnknown && cost.unknownModules.length > 0) return { kind: 'unknown-price', modules: cost.unknownModules };
    if (cost.known > p.budget + 1e-9) return { kind: 'budget', cost: cost.known };
  }
  return null;
}

/** Lexicographic score: more goal weight, then fewer added units, fewer unknown prices, lower known cost, fewer experiments. */
export interface Score {
  weight: number;
  count: number;
  unknown: number;
  cost: number;
  experiments: number;
}

export function scoreOf(weight: number, add: Pool, prices: Record<string, number | null>, experiments: number): Score {
  const c = costOf(add, prices);
  return { weight, count: poolSize(add), unknown: c.unknownModules.length, cost: c.known, experiments };
}

const EPS = 1e-9;
/** Negative when `a` is better than `b`. */
export function compareScore(a: Score, b: Score): number {
  if (Math.abs(a.weight - b.weight) > EPS) return b.weight - a.weight;
  if (a.count !== b.count) return a.count - b.count;
  if (a.unknown !== b.unknown) return a.unknown - b.unknown;
  if (Math.abs(a.cost - b.cost) > EPS) return a.cost - b.cost;
  return a.experiments - b.experiments;
}

export function additionsFor(p: Prepared, ring: (Pool | null)[]): Pool {
  return shortfall(requiredPool(ring, p.groups), p.existing);
}

/**
 * Placements of k experiments on a ring of T positions. The first experiment is fixed at position 0,
 * since rotating the ring only relabels sessions.
 */
export function* arrangements(k: number, T: number): Generator<number[]> {
  if (k === 0) {
    yield [];
    return;
  }
  if (k > T) return;
  const pos = [0];
  const used = new Array<boolean>(T).fill(false);
  used[0] = true;
  function* rec(): Generator<number[]> {
    if (pos.length === k) {
      yield [...pos];
      return;
    }
    for (let q = 1; q < T; q++) {
      if (used[q]) continue;
      used[q] = true;
      pos.push(q);
      yield* rec();
      pos.pop();
      used[q] = false;
    }
  }
  yield* rec();
}

export function* optionCombos(p: Prepared, set: number[]): Generator<number[]> {
  const idx = new Array<number>(set.length).fill(0);
  if (set.length === 0) {
    yield [];
    return;
  }
  while (true) {
    yield [...idx];
    let i = set.length - 1;
    while (i >= 0) {
      idx[i]!++;
      if (idx[i]! < p.exps[set[i]!]!.options.length) break;
      idx[i] = 0;
      i--;
    }
    if (i < 0) return;
  }
}

export function* subsets(n: number, maxSize: number): Generator<number[]> {
  const cur: number[] = [];
  function* rec(start: number): Generator<number[]> {
    yield [...cur];
    if (cur.length === maxSize) return;
    for (let i = start; i < n; i++) {
      cur.push(i);
      yield* rec(i + 1);
      cur.pop();
    }
  }
  yield* rec(0);
}

/** A concrete carousel: ring position -> {experiment index, option index} or idle. */
export type Ring = ({ exp: number; option: number } | null)[];

export function ringPools(p: Prepared, ring: Ring): (Pool | null)[] {
  return ring.map((s) => (s ? p.exps[s.exp]!.options[s.option]!.modules : null));
}
