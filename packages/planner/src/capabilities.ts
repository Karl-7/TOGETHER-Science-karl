/**
 * Capability resolution: which registry modules can satisfy an experiment's `apparatus.requires`.
 *
 * Everything is derived from manifest `requires[].accepts` (preference order) and registry channels.
 * One module instance provides each of its channels once, so two requirements that resolve to the
 * same channel need two instances of that module.
 */
import type { ChannelCapability, ExperimentManifest, ModuleDescriptor, RequiredCapability } from '@together/protocol';

export interface InventoryItem {
  moduleId: string;
  count: number;
}

/** Module id -> number of units. */
export type Pool = Record<string, number>;

export interface Provider {
  moduleId: string;
  channelId: string;
  /** Index in `accepts`; 0 is the experiment's first choice. */
  rank: number;
  channel: ChannelCapability;
}

export interface Pick {
  requirementId: string;
  moduleId: string;
  channelId: string;
  rank: number;
  /** 0-based instance of `moduleId` this requirement reads from. */
  instance: number;
}

/** One way to satisfy every requirement: the module units it needs and which requirement reads which channel. */
export interface DemandOption {
  modules: Pool;
  picks: Pick[];
  rankSum: number;
}

export interface ProviderQuery {
  /** Include modules with status `planned` (cannot be obtained yet). Default false. */
  includePlanned?: boolean;
  /** Apply `minRateHz` against documented channel rates. Default true. */
  checkRate?: boolean;
}

/** Registry channels that can serve a requirement, in the manifest's preference order. */
export function providersFor(req: RequiredCapability, registry: ModuleDescriptor[], q: ProviderQuery = {}): Provider[] {
  const out: Provider[] = [];
  req.accepts.forEach((channelId, rank) => {
    for (const mod of registry) {
      if (mod.status === 'planned' && !q.includePlanned) continue;
      for (const channel of mod.channels) {
        if (channel.id !== channelId) continue;
        if (q.checkRate !== false && req.minRateHz !== undefined && channel.rateHz !== undefined && channel.rateHz < req.minRateHz) continue;
        out.push({ moduleId: mod.id, channelId, rank, channel });
      }
    }
  });
  return out;
}

export function poolFromInventory(inventory: InventoryItem[]): Pool {
  const pool: Pool = {};
  for (const { moduleId, count } of inventory) {
    if (count > 0) pool[moduleId] = (pool[moduleId] ?? 0) + count;
  }
  return pool;
}

export function poolKey(p: Pool): string {
  return Object.keys(p)
    .filter((k) => (p[k] ?? 0) > 0)
    .sort()
    .map((k) => `${k}:${p[k]}`)
    .join(',');
}

export function fits(need: Pool, have: Pool): boolean {
  return Object.entries(need).every(([m, n]) => n <= (have[m] ?? 0));
}

export function shortfall(need: Pool, have: Pool): Pool {
  const out: Pool = {};
  for (const [m, n] of Object.entries(need)) {
    const d = n - (have[m] ?? 0);
    if (d > 0) out[m] = d;
  }
  return out;
}

export function poolSize(p: Pool): number {
  return Object.values(p).reduce((a, b) => a + b, 0);
}

const MAX_COMBINATIONS = 20000;

function optionFrom(reqs: RequiredCapability[], choice: Provider[]): DemandOption {
  const perChannel = new Map<string, number>();
  const modules: Pool = {};
  const picks: Pick[] = [];
  let rankSum = 0;
  choice.forEach((p, i) => {
    const key = `${p.moduleId}\u0000${p.channelId}`;
    const instance = perChannel.get(key) ?? 0;
    perChannel.set(key, instance + 1);
    modules[p.moduleId] = Math.max(modules[p.moduleId] ?? 0, instance + 1);
    picks.push({ requirementId: reqs[i]!.id, moduleId: p.moduleId, channelId: p.channelId, rank: p.rank, instance });
    rankSum += p.rank;
  });
  return { modules, picks, rankSum };
}

/**
 * Every non-dominated way to satisfy `reqs` from the registry. Empty array when some requirement
 * has no provider at all. An experiment with no requirements has one option that needs nothing.
 */
export function demandOptions(reqs: RequiredCapability[], registry: ModuleDescriptor[], q: ProviderQuery = {}): DemandOption[] {
  const lists = reqs.map((r) => providersFor(r, registry, q));
  if (lists.some((l) => l.length === 0)) return [];
  let combos = 1;
  for (const l of lists) combos *= l.length;
  if (combos > MAX_COMBINATIONS) {
    // Pathological registry: fall back to first-choice providers only.
    return [optionFrom(reqs, lists.map((l) => l[0]!))];
  }
  const byPool = new Map<string, DemandOption>();
  const choice: Provider[] = [];
  const walk = (i: number): void => {
    if (i === lists.length) {
      const opt = optionFrom(reqs, choice);
      const k = poolKey(opt.modules);
      const prev = byPool.get(k);
      if (!prev || opt.rankSum < prev.rankSum) byPool.set(k, opt);
      return;
    }
    for (const p of lists[i]!) {
      choice.push(p);
      walk(i + 1);
      choice.pop();
    }
  };
  walk(0);
  const all = [...byPool.values()];
  const kept = all.filter(
    (b) => !all.some((a) => a !== b && fits(a.modules, b.modules) && a.rankSum <= b.rankSum && poolKey(a.modules) !== poolKey(b.modules)),
  );
  return kept.sort((a, b) => a.rankSum - b.rankSum || poolSize(a.modules) - poolSize(b.modules) || poolKey(a.modules).localeCompare(poolKey(b.modules)));
}

/** Demand options for a whole experiment, using only modules that can be obtained. */
export function experimentOptions(m: ExperimentManifest, registry: ModuleDescriptor[]): DemandOption[] {
  return demandOptions(m.apparatus.requires, registry);
}
