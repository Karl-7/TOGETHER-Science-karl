/**
 * Reference solver for verification. It searches a different space from `planKits`: every vector of
 * added units, and for each resulting pool every experiment set, option choice and ring placement.
 * Exponential; use only on small instances.
 */
import { fits, poolSize, type Pool } from './capabilities.js';
import {
  arrangements,
  checkAdditions,
  compareScore,
  coveredWeight,
  optionCombos,
  prepare,
  requiredPool,
  ringPools,
  scoreOf,
  subsets,
  type Goal,
  type PlanConstraints,
  type Prepared,
  type Ring,
  type Score,
} from './model.js';

export interface BruteResult {
  coveredWeight: number;
  additions: Pool;
  additionsCount: number;
  unknownPriceCount: number;
  knownCost: number;
  experimentIds: string[];
}

function runnable(p: Prepared, set: number[], pool: Pool): boolean {
  for (const combo of optionCombos(p, set)) {
    for (const pos of arrangements(set.length, p.sessions)) {
      const ring: Ring = new Array(p.sessions).fill(null);
      pos.forEach((q, i) => (ring[q] = { exp: set[i]!, option: combo[i]! }));
      if (fits(requiredPool(ringPools(p, ring), p.groups), pool)) return true;
    }
  }
  return false;
}

export function bruteForce(goals: Goal[], constraints: PlanConstraints): BruteResult {
  const p = prepare(goals, constraints);
  const n = p.exps.length;
  // Any useful addition of module m is at most groups x its largest per-experiment demand.
  const caps: Pool = {};
  for (const e of p.exps) for (const o of e.options) for (const [m, k] of Object.entries(o.modules)) caps[m] = Math.max(caps[m] ?? 0, k * p.groups);
  const modules = Object.keys(caps).sort();
  const totalCap = Math.min(p.maxExtra, modules.reduce((s, m) => s + caps[m]!, 0));

  let best: { score: Score; add: Pool; set: number[] } = { score: scoreOf(0, {}, p.prices, 0), add: {}, set: [] };
  const add: Pool = {};
  const visit = (i: number, used: number): void => {
    if (i === modules.length) {
      const clean: Pool = Object.fromEntries(Object.entries(add).filter(([, k]) => k > 0));
      if (checkAdditions(p, clean)) return;
      const pool: Pool = { ...p.existing };
      for (const [m, k] of Object.entries(clean)) pool[m] = (pool[m] ?? 0) + k;
      for (const set of subsets(n, p.sessions)) {
        const score = scoreOf(coveredWeight(p, set), clean, p.prices, set.length);
        if (compareScore(score, best.score) >= 0) continue;
        if (runnable(p, set, pool)) best = { score, add: clean, set };
      }
      return;
    }
    const m = modules[i]!;
    for (let k = 0; k <= Math.min(caps[m]!, totalCap - used); k++) {
      add[m] = k;
      visit(i + 1, used + k);
    }
    delete add[m];
  };
  visit(0, 0);
  return {
    coveredWeight: best.score.weight,
    additions: best.add,
    additionsCount: poolSize(best.add),
    unknownPriceCount: best.score.unknown,
    knownCost: best.score.cost,
    experimentIds: best.set.map((i) => p.exps[i]!.manifest.id),
  };
}
