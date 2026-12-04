/**
 * Laboratory coverage: given the modules a school owns, what can each experiment do today?
 */
import type {
  ChannelCapability,
  CompileReport,
  CompilerDiagnostic,
  ExperimentManifest,
  ModuleDescriptor,
  Readiness,
  StationProfile,
} from '@together/protocol';
import * as compilerModule from '@together/compiler';
import {
  demandOptions,
  fits,
  poolFromInventory,
  poolKey,
  providersFor,
  shortfall,
  poolSize,
  type DemandOption,
  type InventoryItem,
  type Pool,
} from './capabilities.js';

export type MissingReason = 'not-in-inventory' | 'insufficient-count' | 'rate-too-low' | 'no-module-provides' | 'planned-module-only';

export interface CapabilityStatus {
  requirementId: string;
  accepts: string[];
  satisfiedBy?: { moduleId: string; channelId: string; instance: number; alternative: boolean };
  missing?: { reason: MissingReason; providers: string[]; detail: string };
}

export interface ExperimentCoverage {
  experimentId: string;
  title: string;
  readiness: Readiness;
  /** Readiness from capability resolution alone (before any compiler verdict). */
  capabilityReadiness: Readiness;
  requirements: CapabilityStatus[];
  /** Module units this experiment occupies at one station. Empty when it cannot run. */
  modulesUsed: Pool;
  missing: CapabilityStatus[];
  /** Chosen channels that need a calibration this inventory has not recorded. */
  needsCalibration: string[];
  /** Apparatus objects not confirmed present (only when `objects` is supplied). */
  apparatusMissing: string[];
  notes: string[];
  compiler?: { readiness: Readiness; diagnostics: CompilerDiagnostic[] } | { error: string };
}

export interface CoverageOptions {
  /** Channel ids with a recorded calibration. */
  calibrated?: string[];
  /** Physical objects available. When omitted, apparatus objects are not checked. */
  objects?: string[];
  /** 'auto' uses @together/compiler when it exports `compile`; 'off' uses capability resolution only. */
  compiler?: 'auto' | 'off';
}

/** Worst-last order used to merge verdicts. */
export const READINESS_ORDER: Readiness[] = [
  'ready',
  'compatible-alternative',
  'needs-calibration',
  'needs-apparatus',
  'missing-module',
  'rehearsal-only',
  'invalid',
];

export function worse(a: Readiness, b: Readiness): Readiness {
  return READINESS_ORDER.indexOf(a) >= READINESS_ORDER.indexOf(b) ? a : b;
}

/** Cannot run on this inventory without obtaining something or fixing the manifest. */
export function isBlocked(r: Readiness): boolean {
  return r === 'missing-module' || r === 'rehearsal-only' || r === 'invalid';
}

type CompileFn = (m: ExperimentManifest, ctx: { station?: StationProfile; registry: ModuleDescriptor[] }) => CompileReport;

function compilerCompile(): CompileFn | undefined {
  const f = (compilerModule as unknown as Record<string, unknown>)['compile'];
  return typeof f === 'function' ? (f as CompileFn) : undefined;
}

/**
 * A station-shaped view of an inventory so the compiler can check it like a real station. The transport
 * is a live one (`bridge-ws`) because it stands for hardware the school owns, not a rehearsal.
 */
export function inventoryStation(pool: Pool, registry: ModuleDescriptor[], calibrated: string[] = []): StationProfile {
  const modules: StationProfile['modules'] = [];
  const channels: ChannelCapability[] = [];
  const seen = new Set<string>();
  let port = 1;
  for (const mod of registry) {
    const n = pool[mod.id] ?? 0;
    for (let i = 0; i < n; i++) {
      const ports = Array.from({ length: mod.ports }, () => port++);
      modules.push({ moduleId: mod.id, instance: `${mod.id}_${i + 1}`, ports });
    }
    if (n > 0) {
      for (const ch of mod.channels) {
        if (!seen.has(ch.id)) {
          seen.add(ch.id);
          channels.push(ch);
        }
      }
    }
  }
  return {
    stationId: 'inventory',
    label: 'Inventory',
    boardId: 'inventory',
    firmware: { name: 'unspecified', version: '0.0.0' },
    transport: 'bridge-ws',
    modules,
    channels,
    calibrations: calibrated,
    configurationHash: `inventory:${poolKey(pool)}`,
  };
}

function explainMissing(m: ExperimentManifest, registry: ModuleDescriptor[]): Map<string, CapabilityStatus['missing']> {
  const out = new Map<string, CapabilityStatus['missing']>();
  for (const req of m.apparatus.requires) {
    if (providersFor(req, registry).length > 0) continue;
    const planned = providersFor(req, registry, { includePlanned: true });
    const anyRate = providersFor(req, registry, { includePlanned: true, checkRate: false });
    if (planned.length > 0) {
      const ids = [...new Set(planned.map((p) => p.moduleId))];
      out.set(req.id, { reason: 'planned-module-only', providers: ids, detail: `Only planned modules provide ${req.accepts.join(' / ')} (${ids.join(', ')}).` });
    } else if (anyRate.length > 0) {
      const ids = [...new Set(anyRate.map((p) => p.moduleId))];
      const rates = anyRate.map((p) => `${p.moduleId} ${p.channelId} at ${p.channel.rateHz} Hz`).join(', ');
      out.set(req.id, {
        reason: 'rate-too-low',
        providers: ids,
        detail: `Rate too low: needs streaming firmware. ${req.id} needs ${req.minRateHz} Hz; the registry documents ${rates} on current firmware.`,
      });
    } else {
      out.set(req.id, { reason: 'no-module-provides', providers: [], detail: `No module in the registry provides ${req.accepts.join(' / ')}.` });
    }
  }
  return out;
}

/** Coverage of one experiment against a pool of module units. */
export function experimentCoverage(m: ExperimentManifest, pool: Pool, registry: ModuleDescriptor[], opts: CoverageOptions = {}): ExperimentCoverage {
  const notes: string[] = [];
  const unobtainable = explainMissing(m, registry);
  const obtainableReqs = m.apparatus.requires.filter((r) => !unobtainable.has(r.id));
  const options = demandOptions(obtainableReqs, registry);

  // Prefer an option the pool can run; otherwise the one closest to runnable, to explain what is missing.
  let chosen: DemandOption | undefined = options.find((o) => fits(o.modules, pool));
  const runnable = chosen !== undefined && unobtainable.size === 0;
  if (!chosen && options.length > 0) {
    chosen = [...options].sort(
      (a, b) => poolSize(shortfall(a.modules, pool)) - poolSize(shortfall(b.modules, pool)) || a.rankSum - b.rankSum,
    )[0];
  }

  const requirements: CapabilityStatus[] = m.apparatus.requires.map((req) => {
    const base = { requirementId: req.id, accepts: [...req.accepts] };
    const un = unobtainable.get(req.id);
    if (un) return { ...base, missing: un };
    const pick = chosen?.picks.find((p) => p.requirementId === req.id);
    if (!pick) return base;
    const have = pool[pick.moduleId] ?? 0;
    if (pick.instance < have) {
      return { ...base, satisfiedBy: { moduleId: pick.moduleId, channelId: pick.channelId, instance: pick.instance, alternative: pick.rank > 0 } };
    }
    const providers = [...new Set(providersFor(req, registry).map((p) => p.moduleId))];
    const reason: MissingReason = have === 0 ? 'not-in-inventory' : 'insufficient-count';
    const detail =
      reason === 'not-in-inventory'
        ? `Needs ${req.accepts.join(' / ')}; add one of: ${providers.join(', ')}.`
        : `Needs ${pick.instance + 1} x ${pick.moduleId} (inventory has ${have}).`;
    return { ...base, missing: { reason, providers, detail } };
  });

  const missing = requirements.filter((r) => r.missing);
  const calibrated = new Set(opts.calibrated ?? []);
  const needsCalibration: string[] = [];
  if (runnable && chosen) {
    for (const p of chosen.picks) {
      const ch = registry.find((r) => r.id === p.moduleId)?.channels.find((c) => c.id === p.channelId);
      if (ch?.calibrationRequired && !calibrated.has(p.channelId) && !needsCalibration.includes(p.channelId)) needsCalibration.push(p.channelId);
    }
  }
  let apparatusMissing: string[] = [];
  if (opts.objects) {
    const have = new Set(opts.objects.map((o) => o.trim().toLowerCase()));
    apparatusMissing = m.apparatus.objects.filter((o) => !have.has(o.trim().toLowerCase()));
  } else if (m.apparatus.objects.length > 0) {
    notes.push(`Confirm apparatus: ${m.apparatus.objects.join(', ')}.`);
  }

  let capabilityReadiness: Readiness;
  if (unobtainable.size > 0) capabilityReadiness = 'rehearsal-only';
  else if (!runnable) capabilityReadiness = 'missing-module';
  else if (apparatusMissing.length > 0) capabilityReadiness = 'needs-apparatus';
  else if (needsCalibration.length > 0) capabilityReadiness = 'needs-calibration';
  else if (chosen!.picks.some((p) => p.rank > 0)) capabilityReadiness = 'compatible-alternative';
  else capabilityReadiness = 'ready';

  for (const p of runnable && chosen ? chosen.picks : []) {
    const req = m.apparatus.requires.find((r) => r.id === p.requirementId);
    const ch = registry.find((r) => r.id === p.moduleId)?.channels.find((c) => c.id === p.channelId);
    if (req?.minRateHz !== undefined && ch && ch.rateHz === undefined) {
      notes.push(`${p.channelId} has no documented rate; ${req.minRateHz} Hz needed for ${req.id} is unverified.`);
    }
  }

  const result: ExperimentCoverage = {
    experimentId: m.id,
    title: m.title,
    readiness: capabilityReadiness,
    capabilityReadiness,
    requirements,
    modulesUsed: runnable && chosen ? { ...chosen.modules } : {},
    missing,
    needsCalibration,
    apparatusMissing,
    notes,
  };

  const compile = opts.compiler === 'off' ? undefined : compilerCompile();
  if (compile) {
    try {
      // Readiness follows the hardware the school would own (capability resolution above). The compiler
      // contributes its diagnostics for that inventory, and marks the experiment invalid only when the
      // manifest is broken on its own, i.e. invalid even without any station.
      const report = compile(m, { station: inventoryStation(pool, registry, opts.calibrated), registry });
      result.compiler = { readiness: report.readiness, diagnostics: report.diagnostics };
      if (report.readiness === 'invalid' && compile(m, { registry }).readiness === 'invalid') result.readiness = 'invalid';
    } catch (e) {
      result.compiler = { error: e instanceof Error ? e.message : String(e) };
    }
  }
  return result;
}

/** Per-experiment readiness for an inventory. */
export function coverage(
  inventory: InventoryItem[],
  catalog: ExperimentManifest[],
  registry: ModuleDescriptor[],
  opts: CoverageOptions = {},
): ExperimentCoverage[] {
  const pool = poolFromInventory(inventory);
  return catalog.map((m) => experimentCoverage(m, pool, registry, opts));
}

export interface Unlock {
  experimentId: string;
  before: Readiness;
  after: Readiness;
}

export interface StillBlocked {
  experimentId: string;
  readiness: Readiness;
  /** Why the experiment stays blocked even with the candidate module, e.g. a firmware rate limit. */
  reasons: string[];
}

/**
 * What adding one unit of `candidateModuleId` does: experiments it unlocks, and experiments it would
 * contribute a channel to but which stay blocked, with the reasons.
 */
export function marginalImpact(
  inventory: InventoryItem[],
  candidateModuleId: string,
  catalog: ExperimentManifest[],
  registry: ModuleDescriptor[],
  opts: CoverageOptions = {},
): { unlocked: Unlock[]; stillBlocked: StillBlocked[] } {
  const before = coverage(inventory, catalog, registry, opts);
  const after = coverage([...inventory, { moduleId: candidateModuleId, count: 1 }], catalog, registry, opts);
  const channels = new Set(registry.find((r) => r.id === candidateModuleId)?.channels.map((c) => c.id) ?? []);
  const unlocked: Unlock[] = [];
  const stillBlocked: StillBlocked[] = [];
  before.forEach((b, i) => {
    const a = after[i]!;
    if (!isBlocked(b.readiness)) return;
    if (!isBlocked(a.readiness)) {
      unlocked.push({ experimentId: b.experimentId, before: b.readiness, after: a.readiness });
      return;
    }
    const touches = catalog[i]!.apparatus.requires.some((r) => r.accepts.some((c) => channels.has(c)));
    if (!touches) return;
    const reasons = a.missing.map((s) => s.missing!.detail);
    if (a.readiness === 'invalid') reasons.push('The experiment manifest does not compile.');
    stillBlocked.push({ experimentId: b.experimentId, readiness: a.readiness, reasons });
  });
  return { unlocked, stillBlocked };
}

/** Experiments that become runnable when one unit of `candidateModuleId` is added. */
export function marginalUnlocks(
  inventory: InventoryItem[],
  candidateModuleId: string,
  catalog: ExperimentManifest[],
  registry: ModuleDescriptor[],
  opts: CoverageOptions = {},
): Unlock[] {
  return marginalImpact(inventory, candidateModuleId, catalog, registry, opts).unlocked;
}
