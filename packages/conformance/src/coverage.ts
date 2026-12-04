import type { ExperimentManifest, ModuleDescriptor, Readiness } from '@together/protocol';
import { coverage, isBlocked, type CoverageOptions, type ExperimentCoverage, type InventoryItem } from '@together/planner';
import type { ConformanceReport } from './types';

export interface CoverageImpactEntry {
  experimentId: string;
  title: string;
  before: Readiness;
  after: Readiness;
  /** Why it is still blocked (first missing capability or compiler error). */
  reason?: string;
}

export interface CoverageImpact {
  moduleId: string;
  /** Experiments blocked before and runnable after adding one unit of the module. */
  unlocked: CoverageImpactEntry[];
  /** Runnable before; the module changes nothing for them. */
  alreadyRunnable: string[];
  /** Still blocked after adding the module; `after` says why. */
  stillBlocked: CoverageImpactEntry[];
  /** Rates used: the description's, or the conservative measured ones from a conformance report. */
  rates: 'declared' | 'measured';
}

export interface CoverageImpactOptions extends CoverageOptions {
  /** What the school already owns (default: nothing). */
  inventory?: InventoryItem[];
  /** When given, channel rates come from this capture (lower 95 % bound) instead of the description. */
  report?: ConformanceReport;
}

/** The description with each measured channel's rate replaced by the lower bound of its measured interval. */
export function applyMeasuredRates(desc: ModuleDescriptor, report: ConformanceReport): ModuleDescriptor {
  return {
    ...desc,
    channels: desc.channels.map((ch) => {
      const m = report.channels.find((c) => c.channelId === ch.id);
      return m?.rate ? { ...ch, rateHz: m.rate.ci95[0], evidence: 'measured-on-configuration' as const } : ch;
    }),
  };
}

/**
 * Readiness of an experiment on a hypothetical kit. The compiler labels every station whose transport
 * is not a live instrument "rehearsal-only", and an inventory is such a station; that label says
 * nothing about the module, so only the compiler's errors and the capability resolution count here.
 */
function kitReadiness(c: ExperimentCoverage): Readiness {
  if (c.compiler && 'readiness' in c.compiler && c.compiler.readiness === 'rehearsal-only') return c.capabilityReadiness;
  return c.readiness;
}

function blockReason(c: ExperimentCoverage): string | undefined {
  const missing = c.missing[0]?.missing?.detail;
  if (missing) return missing;
  if (c.compiler && 'diagnostics' in c.compiler) {
    const err = c.compiler.diagnostics.find((d) => d.severity === 'error');
    if (err) return `${err.code}: ${err.message}`;
  }
  return undefined;
}

/** Which experiment packages become runnable when `desc` is added to the registry and to the inventory. */
export function coverageImpact(desc: ModuleDescriptor, catalog: ExperimentManifest[], registry: ModuleDescriptor[], opts: CoverageImpactOptions = {}): CoverageImpact {
  const { inventory = [], report, ...coverageOpts } = opts;
  const module = report ? applyMeasuredRates(desc, report) : desc;
  const reg = [...registry.filter((m) => m.id !== desc.id), module];
  const before = coverage(inventory, catalog, reg, coverageOpts);
  const after = coverage([...inventory, { moduleId: desc.id, count: 1 }], catalog, reg, coverageOpts);
  const out: CoverageImpact = { moduleId: desc.id, unlocked: [], alreadyRunnable: [], stillBlocked: [], rates: report ? 'measured' : 'declared' };
  before.forEach((b, i) => {
    const a = after[i]!;
    const rb = kitReadiness(b);
    const ra = kitReadiness(a);
    const entry: CoverageImpactEntry = { experimentId: b.experimentId, title: b.title, before: rb, after: ra };
    if (!isBlocked(rb)) out.alreadyRunnable.push(b.experimentId);
    else if (!isBlocked(ra)) out.unlocked.push(entry);
    else {
      const reason = blockReason(a);
      out.stillBlocked.push(reason ? { ...entry, reason } : entry);
    }
  });
  return out;
}
