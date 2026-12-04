// Replication and comparison: pure logic. Two runs of the same package are checked for compatibility,
// reduced to one value per trial, grouped by condition and compared against their combined uncertainty.
// Nothing here picks a winner: a difference outside the uncertainty is a reason to investigate, not a verdict.
import type { ExperimentManifest, Sample, SourceKind, Trial } from '@together/protocol';
import { SOURCE_LABEL } from '@together/protocol';
import { diffManifests } from '@together/library';
import { convert, sameDimension } from '@together/units';

// ---------------------------------------------------------------------------------------------
// Normalized run
// ---------------------------------------------------------------------------------------------

export interface CompareTrial {
  id: string;
  index: number;
  state: Trial['state'];
  exclusionReason?: string;
  /** Condition values, including conditions entered as manual measurements. */
  conditions: Record<string, number>;
  manual: Trial['manual'];
  samples: Sample[];
  /** Derived outputs stored with the run (used when no manifest is available to recompute). */
  storedDerived?: Record<string, unknown>;
}

export interface CompareStation {
  stationId: string;
  label?: string;
  boardId?: string;
  firmware?: string;
  transport?: string;
  configurationHash: string;
  observedRateHz?: number;
}

export interface CompareRun {
  key: string;
  label: string;
  origin: 'device' | 'file' | 'rehearsal';
  source: SourceKind;
  experiment: { id: string; version: string; manifestHash?: string };
  station: CompareStation;
  calibrations: string[];
  analysisVersion?: string;
  createdAt: string;
  trials: CompareTrial[];
}

/** One value per trial: what the comparison is made of. */
export interface TrialValue {
  run: 'a' | 'b';
  trialId: string;
  index: number;
  condKey: string;
  conditions: Record<string, number>;
  state: Trial['state'];
  /** In the comparison unit (B is converted when its unit differs). */
  value?: number;
  uncertainty?: number;
  unit?: string;
  /** True when the value enters the statistics. */
  included: boolean;
  /** Why the trial has no value or is left out. */
  reason?: string;
  /** Non-ok quality flags in the trial's samples, with counts. */
  flags: Record<string, number>;
  /** Time of the first detected event (s, sample clock), used to align traces. */
  firstEventT?: number;
}

export function qualityCounts(samples: readonly Sample[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of samples) for (const q of s.quality) if (q !== 'ok') out[q] = (out[q] ?? 0) + 1;
  return out;
}

const isPhysical = (s: SourceKind) => s === 'physical-live' || s === 'physical-recorded';

// ---------------------------------------------------------------------------------------------
// Conditions
// ---------------------------------------------------------------------------------------------

export function conditionVariables(manifest: ExperimentManifest | undefined): string[] {
  return manifest?.acquisition.trials.conditions.map((c) => c.variable) ?? [];
}

/** Condition values of a trial: explicit conditions first, then manual entries for condition variables. */
export function trialConditions(trial: Pick<Trial, 'conditions' | 'manual'>, vars: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of vars) {
    const x = trial.conditions[v] ?? trial.manual[v]?.value;
    if (typeof x === 'number' && Number.isFinite(x)) out[v] = x;
  }
  if (!vars.length) Object.assign(out, trial.conditions);
  return out;
}

const roundKey = (x: number) => String(Math.round(x * 1e6) / 1e6);

export function conditionKey(c: Record<string, number>): string {
  const keys = Object.keys(c).sort();
  return keys.length ? keys.map((k) => `${k}=${roundKey(c[k]!)}`).join('&') : 'all';
}

export function conditionLabel(c: Record<string, number>, units: Record<string, string>, names: Record<string, string> = {}): string {
  const keys = Object.keys(c).sort();
  if (!keys.length) return 'All trials';
  return keys.map((k) => `${names[k] ?? k} = ${formatNumber(c[k]!, 3)}${units[k] ? ` ${units[k]}` : ''}`).join(', ');
}

/** Short symbol for a condition variable: a single capital in its label ("Pendulum length L (...)" -> "L"), else the id. */
export function conditionName(manifest: ExperimentManifest | undefined, id: string): string {
  const v = manifest?.variables.find((x) => x.id === id);
  const m = v ? /\b([A-Z])\b(?![a-z])/.exec(v.label) : null;
  return m ? m[1]! : id;
}

export function formatNumber(x: number, sig = 3): string {
  if (!Number.isFinite(x)) return '—';
  if (x === 0) return '0';
  const mag = Math.floor(Math.log10(Math.abs(x)));
  const decimals = Math.max(0, sig - 1 - mag);
  return x.toFixed(Math.min(decimals, 6));
}

// ---------------------------------------------------------------------------------------------
// Compatibility
// ---------------------------------------------------------------------------------------------

export type CheckLevel = 'ok' | 'info' | 'warn' | 'refuse';

export interface Check {
  id: 'experiment' | 'source' | 'version' | 'quantity' | 'conditions' | 'station' | 'calibration' | 'coverage';
  label: string;
  level: CheckLevel;
  detail: string[];
}

export interface Compatibility {
  canCompare: boolean;
  /** The first refusal, in plain language. */
  refusal?: string;
  checks: Check[];
  /** Comparison unit (A's unit). */
  unit?: string;
  /** Converts a B value into the comparison unit. */
  convertB: (v: number) => number;
  sharedConditions: string[];
}

export interface CompatibilityInput {
  a: CompareRun;
  b: CompareRun;
  manifestA?: ExperimentManifest;
  manifestB?: ExperimentManifest;
  /** Result unit of the dependent quantity in each run (from the analysis). */
  unitA?: string;
  unitB?: string;
  condKeysA: string[];
  condKeysB: string[];
}

/** The variable a comparison is about: the first derived dependent variable. */
export function dependentVariable(m: ExperimentManifest | undefined) {
  return m?.variables.find((v) => v.role === 'dependent' && v.source.kind === 'derived')
    ?? m?.variables.find((v) => v.role === 'dependent');
}

export function checkCompatibility(input: CompatibilityInput): Compatibility {
  const { a, b, manifestA, manifestB } = input;
  const checks: Check[] = [];
  let convertB = (v: number) => v;
  let unit = input.unitA ?? input.unitB;

  // 1. Same experiment.
  checks.push(a.experiment.id === b.experiment.id
    ? { id: 'experiment', label: 'Same experiment', level: 'ok', detail: [a.experiment.id] }
    : { id: 'experiment', label: 'Different experiments', level: 'refuse', detail: [`A ran ${a.experiment.id}; B ran ${b.experiment.id}.`] });

  // 2. Evidence source.
  if (a.source === 'theoretical' || b.source === 'theoretical') {
    checks.push({ id: 'source', label: 'Theory is not a run', level: 'refuse', detail: ['A replication compares two recorded runs. Theory belongs in the model comparison.'] });
  } else if (isPhysical(a.source) !== isPhysical(b.source)) {
    checks.push({ id: 'source', label: 'Rehearsal and physical runs mixed', level: 'refuse', detail: [`A is ${SOURCE_LABEL[a.source]}, B is ${SOURCE_LABEL[b.source]}. Rehearsal data cannot replicate a physical measurement.`] });
  } else {
    checks.push({ id: 'source', label: a.source === 'synthetic-fixture' ? 'Both runs are rehearsals' : 'Both runs are physical', level: a.source === 'synthetic-fixture' ? 'info' : 'ok',
      detail: a.source === 'synthetic-fixture' ? [] : [`${SOURCE_LABEL[a.source]} and ${SOURCE_LABEL[b.source]}`] });
  }

  // 3. Version and manifest.
  if (a.experiment.id === b.experiment.id) {
    const sameVersion = a.experiment.version === b.experiment.version;
    const hashA = a.experiment.manifestHash;
    const hashB = b.experiment.manifestHash;
    const knownHashes = !!hashA && !!hashB && hashA !== 'local' && hashB !== 'local';
    if (sameVersion && (!knownHashes || hashA === hashB)) {
      checks.push({ id: 'version', label: 'Same package version', level: 'ok', detail: [`v${a.experiment.version}${knownHashes ? `, manifest ${short(hashA!)}` : ''}`] });
    } else if (manifestA && manifestB) {
      const diff = diffManifests(manifestA, manifestB);
      const blocking = diff.changes.filter((c) => c.scope === 'protocol' || c.scope === 'apparatus');
      const analysis = diff.changes.filter((c) => c.scope === 'analysis');
      const head = `A used v${a.experiment.version}, B used v${b.experiment.version}.`;
      if (blocking.length) {
        checks.push({ id: 'version', label: 'Protocol changed between versions', level: 'refuse',
          detail: [`${head} The measurement protocol changed, so the runs measured different things:`, ...blocking.slice(0, 5).map((c) => c.summary)] });
      } else if (analysis.length) {
        checks.push({ id: 'version', label: 'Analysis changed between versions', level: 'warn',
          detail: [`${head} Each run is analysed with its own version; differences may come from the analysis:`, ...analysis.slice(0, 5).map((c) => c.summary)] });
      } else {
        checks.push({ id: 'version', label: 'Versions differ in wording only', level: 'info', detail: [head, ...diff.changes.slice(0, 3).map((c) => c.summary)] });
      }
    } else if (!sameVersion) {
      checks.push({ id: 'version', label: 'Versions differ', level: 'warn',
        detail: [`A used v${a.experiment.version}, B used v${b.experiment.version}. Both manifests are needed to check whether the protocol changed.`] });
    } else {
      checks.push({ id: 'version', label: 'Same version, different manifest', level: 'warn',
        detail: [`Both say v${a.experiment.version} but the manifest hashes differ (${short(hashA!)} vs ${short(hashB!)}). One package was edited without a version bump.`] });
    }
  }

  // 4. Quantity and unit of the compared value.
  const depA = dependentVariable(manifestA);
  const depB = dependentVariable(manifestB ?? manifestA);
  if (!input.unitA || !input.unitB) {
    checks.push({ id: 'quantity', label: 'No comparable value', level: 'refuse',
      detail: [`${!input.unitA ? 'A' : 'B'} has no analysed ${depA ? lowerFirst(depA.label) : 'result'} in any trial, so there is nothing to compare.`] });
  } else if (depA && depB && (depA.id !== depB.id || depA.quantity !== depB.quantity)) {
    checks.push({ id: 'quantity', label: 'Different quantities', level: 'refuse', detail: [`A reports ${depA.label} (${depA.quantity}); B reports ${depB.label} (${depB.quantity}).`] });
  } else if (input.unitA === input.unitB) {
    checks.push({ id: 'quantity', label: 'Same quantity and unit', level: 'ok', detail: [`${depA?.label ?? 'Result'} in ${input.unitA}`] });
  } else if (safeSameDimension(input.unitA, input.unitB)) {
    const from = input.unitB;
    const to = input.unitA;
    convertB = (v) => convert(v, from, to);
    checks.push({ id: 'quantity', label: 'Units converted', level: 'info', detail: [`B converted from ${from} to ${to}.`] });
  } else {
    unit = undefined;
    checks.push({ id: 'quantity', label: 'Incompatible units', level: 'refuse', detail: [`A reports ${input.unitA}, B reports ${input.unitB}: these measure different dimensions.`] });
  }

  // 5. Condition variables and their units.
  if (manifestA && manifestB) {
    const ca = conditionVariables(manifestA).map((id) => `${id} [${manifestA.variables.find((v) => v.id === id)?.unit ?? '?'}]`);
    const cb = conditionVariables(manifestB).map((id) => `${id} [${manifestB.variables.find((v) => v.id === id)?.unit ?? '?'}]`);
    if (ca.join() !== cb.join()) {
      checks.push({ id: 'conditions', label: 'Conditions are defined differently', level: 'refuse', detail: [`A varies ${ca.join(', ') || 'nothing'}; B varies ${cb.join(', ') || 'nothing'}.`] });
    }
  }

  // 6. Station configuration.
  const sa = a.station;
  const sb = b.station;
  const stationDiffs: string[] = [];
  const field = (label: string, x?: string, y?: string) => { if ((x ?? '') !== (y ?? '')) stationDiffs.push(`${label}: ${x ?? 'unknown'} vs ${y ?? 'unknown'}`); };
  field('Board', sa.boardId, sb.boardId);
  field('Firmware', sa.firmware, sb.firmware);
  field('Transport', sa.transport, sb.transport);
  if (sa.observedRateHz && sb.observedRateHz && Math.abs(sa.observedRateHz - sb.observedRateHz) / Math.max(sa.observedRateHz, sb.observedRateHz) > 0.1) {
    stationDiffs.push(`Observed sample rate: ${sa.observedRateHz.toFixed(1)} Hz vs ${sb.observedRateHz.toFixed(1)} Hz`);
  }
  field('Configuration hash', sa.configurationHash, sb.configurationHash);
  if (sa.stationId === sb.stationId && sa.configurationHash === sb.configurationHash) {
    checks.push({ id: 'station', label: 'Same station', level: 'warn', detail: ['A repeat, not an independent replication.'] });
  } else {
    checks.push({ id: 'station', label: stationDiffs.length ? 'Station configurations differ' : 'Matching station configurations', level: stationDiffs.length ? 'info' : 'ok',
      detail: stationDiffs });
  }

  // 7. Calibrations.
  const onlyA = a.calibrations.filter((c) => !b.calibrations.includes(c));
  const onlyB = b.calibrations.filter((c) => !a.calibrations.includes(c));
  if (onlyA.length || onlyB.length) {
    checks.push({ id: 'calibration', label: 'Calibrations differ', level: 'warn', detail: [
      ...(onlyA.length ? [`Only A: ${onlyA.join(', ')}`] : []), ...(onlyB.length ? [`Only B: ${onlyB.join(', ')}`] : []),
      ...(!a.calibrations.length ? ['A recorded no calibration.'] : []), ...(!b.calibrations.length ? ['B recorded no calibration.'] : []),
    ] });
  } else {
    checks.push({ id: 'calibration', label: a.calibrations.length ? 'Same calibrations' : 'Neither run is calibrated', level: 'ok', detail: a.calibrations });
  }

  // 8. Condition coverage.
  const shared = input.condKeysA.filter((k) => input.condKeysB.includes(k));
  const onlyCA = input.condKeysA.filter((k) => !input.condKeysB.includes(k));
  const onlyCB = input.condKeysB.filter((k) => !input.condKeysA.includes(k));
  if (!shared.length && input.condKeysA.length && input.condKeysB.length) {
    checks.push({ id: 'coverage', label: 'No shared conditions', level: 'refuse', detail: ['No condition was measured by both runs, so there is nothing to compare like with like.'] });
  } else if (onlyCA.length || onlyCB.length) {
    checks.push({ id: 'coverage', label: 'Some conditions measured by one run only', level: 'info', detail: [
      `${shared.length} shared condition${shared.length === 1 ? '' : 's'} compared.`,
      ...(onlyCA.length ? [`Only A: ${onlyCA.map(prettyKey).join('; ')}`] : []),
      ...(onlyCB.length ? [`Only B: ${onlyCB.map(prettyKey).join('; ')}`] : []),
    ] });
  } else if (shared.length) {
    checks.push({ id: 'coverage', label: 'Same conditions', level: 'ok', detail: [`${shared.length} condition${shared.length === 1 ? '' : 's'} measured by both runs.`] });
  }

  const refused = checks.find((c) => c.level === 'refuse');
  return {
    canCompare: !refused, ...(refused ? { refusal: `${refused.label}. ${refused.detail.join(' ')}` } : {}),
    checks, ...(unit ? { unit } : {}), convertB, sharedConditions: shared,
  };
}

function safeSameDimension(x: string, y: string): boolean {
  try { return sameDimension(x, y); } catch { return false; }
}

/** Lower-case the first letter unless the word is an acronym or symbol ("Pendulum length L" -> "pendulum length L"). */
export const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);

const short = (h: string) => (h.length > 14 ? `${h.slice(0, 14)}…` : h);
const prettyKey = (k: string) => k.replace(/&/g, ', ').replace(/=/g, ' = ');

// ---------------------------------------------------------------------------------------------
// Statistics and difference summary
// ---------------------------------------------------------------------------------------------

export interface GroupStats {
  n: number;
  mean?: number;
  sd?: number;
  /** Standard error of the mean: sd/√n for n ≥ 2, or the single trial's own uncertainty for n = 1. */
  se?: number;
  seBasis?: 'repeats' | 'single-trial';
}

export function groupStats(values: readonly { value: number; uncertainty?: number }[]): GroupStats {
  const n = values.length;
  if (!n) return { n: 0 };
  const mean = values.reduce((s, v) => s + v.value, 0) / n;
  if (n === 1) {
    const u = values[0]!.uncertainty;
    return { n, mean, ...(u !== undefined ? { se: u, seBasis: 'single-trial' as const } : {}) };
  }
  const sd = Math.sqrt(values.reduce((s, v) => s + (v.value - mean) ** 2, 0) / (n - 1));
  return { n, mean, sd, se: sd / Math.sqrt(n), seBasis: 'repeats' };
}

/** Coverage factor for "within the combined uncertainty". */
export const COVERAGE_K = 2;

export type Verdict = 'within' | 'outside' | 'undetermined';

export interface ConditionComparison {
  key: string;
  label: string;
  conditions: Record<string, number>;
  a: GroupStats;
  b: GroupStats;
  /** meanB − meanA. */
  difference?: number;
  /** Relative to meanA. */
  relative?: number;
  /** Combined standard uncertainty √(seA² + seB²). */
  combined?: number;
  verdict: Verdict;
  sentence: string;
}

export interface SummaryContext {
  unit: string;
  /** Plural noun for the compared quantity, e.g. "periods". */
  noun: string;
  nameA: string;
  nameB: string;
  conditionUnits: Record<string, string>;
  conditionNames?: Record<string, string>;
}

export function compareConditions(values: readonly TrialValue[], shared: readonly string[], ctx: SummaryContext): ConditionComparison[] {
  const out: ConditionComparison[] = [];
  for (const key of shared) {
    const pick = (run: 'a' | 'b') => values.filter((v) => v.run === run && v.condKey === key && v.included && v.value !== undefined) as (TrialValue & { value: number })[];
    const va = pick('a');
    const vb = pick('b');
    const conditions = (va[0] ?? vb[0] ?? values.find((v) => v.condKey === key))?.conditions ?? {};
    const label = conditionLabel(conditions, ctx.conditionUnits, ctx.conditionNames);
    const a = groupStats(va);
    const b = groupStats(vb);
    const row: ConditionComparison = { key, label, conditions, a, b, verdict: 'undetermined', sentence: '' };
    if (a.mean !== undefined && b.mean !== undefined) {
      row.difference = b.mean - a.mean;
      if (a.mean !== 0) row.relative = row.difference / Math.abs(a.mean);
      if (a.se !== undefined && b.se !== undefined) {
        row.combined = Math.sqrt(a.se ** 2 + b.se ** 2);
        row.verdict = Math.abs(row.difference) <= COVERAGE_K * row.combined ? 'within' : 'outside';
      }
    }
    row.sentence = differenceSentence(row, ctx);
    out.push(row);
  }
  return out;
}

export function differenceSentence(r: ConditionComparison, ctx: SummaryContext): string {
  if (r.a.mean === undefined || r.b.mean === undefined) {
    const missing = r.a.mean === undefined ? ctx.nameA : ctx.nameB;
    return `At ${r.label}, ${missing} has no usable trial.`;
  }
  const d = r.difference!;
  const rel = r.relative;
  const size = rel !== undefined ? `${formatNumber(Math.abs(rel) * 100, 2)}%` : `${formatNumber(Math.abs(d), 2)} ${ctx.unit}`;
  const direction = d === 0 ? 'the same' : d > 0 ? `${size} ${higherWord(ctx.noun)}` : `${size} ${lowerWord(ctx.noun)}`;
  const head = d === 0 ? `${ctx.nameB} and ${ctx.nameA} measured the same mean ${ctx.noun} at ${r.label}` : `${ctx.nameB} measured ${ctx.noun} ${direction} than ${ctx.nameA} at ${r.label}`;
  if (r.verdict === 'undetermined') {
    return `${head}; ${Math.min(r.a.n, r.b.n)} trial${Math.min(r.a.n, r.b.n) === 1 ? '' : 's'} and no stated uncertainty, so it cannot be judged yet.`;
  }
  const u = `±${formatNumber(COVERAGE_K * r.combined!, 2)} ${ctx.unit}, k = ${COVERAGE_K}`;
  return r.verdict === 'within'
    ? `${head}; the difference is within the combined uncertainty (${u}).`
    : `${head}; the difference is outside the combined uncertainty (${u}): investigate before pooling.`;
}

const higherWord = (noun: string) => (/period|time|duration/.test(noun) ? 'longer' : 'higher');
const lowerWord = (noun: string) => (/period|time|duration/.test(noun) ? 'shorter' : 'lower');

export interface Investigation { text: string; basis: string }

export interface InvestigationInput {
  rows: readonly ConditionComparison[];
  compat: Compatibility;
  manifest?: ExperimentManifest;
  a: CompareRun;
  b: CompareRun;
}

/** Proposed next steps, derived from the data and the package. Never names a correct station. */
export function proposeInvestigations({ rows, compat, manifest, a, b }: InvestigationInput): Investigation[] {
  const out: Investigation[] = [];
  const outside = rows.filter((r) => r.verdict === 'outside');
  const undetermined = rows.filter((r) => r.verdict === 'undetermined');
  const condVars = conditionVariables(manifest);

  if (outside.length) {
    // A relative difference that shrinks as the condition grows is the signature of a constant offset in that condition.
    if (condVars.length === 1 && outside.length >= 2) {
      const cv = condVars[0]!;
      const pts = rows.filter((r) => r.relative !== undefined && r.conditions[cv] !== undefined).sort((x, y) => x.conditions[cv]! - y.conditions[cv]!);
      const sameSign = pts.every((p) => Math.sign(p.relative!) === Math.sign(pts[0]!.relative!));
      const shrinking = pts.length >= 2 && pts.every((p, i) => i === 0 || Math.abs(p.relative!) <= Math.abs(pts[i - 1]!.relative!) + 1e-12);
      const v = manifest?.variables.find((x) => x.id === cv);
      if (sameSign && shrinking && Math.abs(pts[0]!.relative!) > Math.abs(pts.at(-1)!.relative!) * 1.2) {
        out.push({ text: `The relative difference shrinks as ${v ? lowerFirst(v.label) : cv} grows. A constant offset in how ${cv} is set or measured at one station would do that.`, basis: 'Pattern across conditions' });
      } else if (sameSign) {
        out.push({ text: 'Every outside difference has the same sign: look for a systematic difference between the stations.', basis: 'Pattern across conditions' });
      }
    }
    for (const v of manifest?.variables ?? []) {
      if (v.source.kind !== 'manual' || !(condVars.includes(v.id) || v.role === 'independent')) continue;
      const res = v.source.resolution !== undefined ? ` to ${v.source.resolution} ${v.unit}` : '';
      out.push({ text: `Re-measure ${lowerFirst(v.label)} at both stations with the same ${v.source.instrument}${res}, read by two people.`, basis: `Manual measurement (${v.source.instrument})` });
    }
    const checks = manifest?.apparatus.setup.filter((s) => s.check) ?? [];
    if (checks.length) {
      out.push({ text: `Walk through the setup checks together at both stations: ${checks.map((s) => s.id).join(', ')}.`, basis: 'Package setup checks' });
    }
    for (const c of compat.checks) {
      if (c.id === 'calibration' && c.level === 'warn') out.push({ text: `Calibrations differ (${c.detail.join('; ')}). Check whether either calibration touches the channel behind this result.`, basis: 'Calibration difference' });
      if (c.id === 'station' && c.level === 'info') {
        const rate = c.detail.find((d) => d.startsWith('Observed sample rate'));
        if (rate) out.push({ text: `${rate}. Coarser sampling blurs event timing; compare the per-trial spread at each station.`, basis: 'Station configuration' });
        const fw = c.detail.find((d) => d.startsWith('Firmware'));
        if (fw) out.push({ text: `${fw}. Record a short static capture on both stations to rule out a firmware difference.`, basis: 'Station configuration' });
      }
      if (c.id === 'version' && c.level === 'warn') out.push({ text: 'The package changed between the runs. Re-analyse both runs with one version before drawing conclusions.', basis: 'Package version' });
    }
    const flagged = (run: CompareRun) => run.trials.filter((t) => Object.keys(qualityCounts(t.samples)).some((q) => q !== 'gap-before')).length;
    const fa = flagged(a);
    const fb = flagged(b);
    if (fa || fb) out.push({ text: `Inspect flagged trials (!) (A: ${fa}, B: ${fb}); a dropped sample can move a mean.`, basis: 'Quality flags' });
  }
  if (undetermined.length) {
    out.push({ text: `Record at least two trials per condition at each station so ${undetermined.map((r) => r.label).join('; ')} can be judged.`, basis: 'Too few trials' });
  }
  if (!outside.length && !undetermined.length && rows.length) {
    out.push({ text: 'Nothing to investigate here. More repeats would narrow the uncertainty.', basis: 'All within uncertainty' });
  }
  return out;
}

/** One sentence over all conditions. */
export function overallVerdict(rows: readonly ConditionComparison[], ctx: Pick<SummaryContext, 'nameA' | 'nameB'>): string {
  if (!rows.length) return 'No shared condition to compare.';
  const w = rows.filter((r) => r.verdict === 'within').length;
  const o = rows.filter((r) => r.verdict === 'outside').length;
  const u = rows.length - w - o;
  const parts = [`${w} of ${rows.length} condition${rows.length === 1 ? '' : 's'} agree${w === 1 && rows.length === 1 ? 's' : ''} within the combined uncertainty`];
  if (o) parts.push(`${o} differ${o === 1 ? 's' : ''} by more and need${o === 1 ? 's' : ''} investigating`);
  if (u) parts.push(`${u} cannot be judged yet`);
  void ctx;
  return `${parts.join('; ')}.`;
}

// ---------------------------------------------------------------------------------------------
// Alignment
// ---------------------------------------------------------------------------------------------

export type AlignMethod = 'first-event' | 'trial-start';

export const ALIGN_TEXT: Record<AlignMethod, string> = {
  'first-event': 't = 0 at each trial’s first detected event (the package’s own detector); trials without one start at their first sample.',
  'trial-start': 't = 0 at each trial’s first sample; traces are not in phase.',
};

/** Origin for a trial's trace under a method, and whether it fell back. */
export function alignOrigin(samples: readonly Sample[], firstEventT: number | undefined, method: AlignMethod): { t0: number; fallback: boolean } {
  const start = samples[0]?.t ?? 0;
  if (method === 'first-event') return firstEventT !== undefined ? { t0: firstEventT, fallback: false } : { t0: start, fallback: true };
  return { t0: start, fallback: false };
}

// ---------------------------------------------------------------------------------------------
// Replication record
// ---------------------------------------------------------------------------------------------

export interface RecordInput {
  a: CompareRun;
  b: CompareRun;
  packageHash?: string;
  compat: Compatibility;
  rows: readonly ConditionComparison[];
  values: readonly TrialValue[];
  verdict: string;
  investigations: readonly Investigation[];
  align: AlignMethod;
  unit: string;
  quantity: string;
  approvedForSharing: boolean;
  now?: () => Date;
}

function trialCounts(run: 'a' | 'b', r: CompareRun, values: readonly TrialValue[]) {
  const mine = values.filter((v) => v.run === run);
  return {
    recorded: r.trials.length,
    usedInStatistics: mine.filter((v) => v.included && v.value !== undefined).length,
    excluded: r.trials.filter((t) => t.state === 'excluded').length,
    interrupted: r.trials.filter((t) => t.state === 'interrupted').length,
    withoutValue: mine.filter((v) => v.value === undefined && v.state !== 'excluded').length,
  };
}

/**
 * The shareable replication record. Built from an allow-list of fields so nothing personal can leak:
 * no annotations, notes, roles, authors or predictions are ever copied.
 */
export function replicationRecord(i: RecordInput) {
  const station = (r: CompareRun) => ({
    stationId: r.station.stationId, label: r.station.label ?? null, boardId: r.station.boardId ?? null, firmware: r.station.firmware ?? null,
    transport: r.station.transport ?? null, configurationHash: r.station.configurationHash,
    observedRateHz: r.station.observedRateHz !== undefined ? Number(r.station.observedRateHz.toFixed(2)) : null,
  });
  const run = (key: 'a' | 'b', r: CompareRun) => ({
    runId: r.key, createdAt: r.createdAt, source: r.source, sourceLabel: SOURCE_LABEL[r.source], experimentVersion: r.experiment.version,
    manifestHash: r.experiment.manifestHash ?? null, analysisVersion: r.analysisVersion ?? null,
    station: station(r), calibrations: [...r.calibrations], trials: trialCounts(key, r, i.values),
  });
  const stats = (g: GroupStats) => ({ n: g.n, mean: g.mean ?? null, sd: g.sd ?? null, se: g.se ?? null, seBasis: g.seBasis ?? null });
  return {
    format: 'together.replication/0.1',
    createdAt: (i.now ?? (() => new Date()))().toISOString(),
    package: { id: i.a.experiment.id, version: i.a.experiment.version, manifestHash: i.a.experiment.manifestHash ?? null, packageHash: i.packageHash ?? null },
    evidence: i.a.source === 'synthetic-fixture' ? 'Rehearsal (synthetic data, not a measurement)' : 'Physical measurements',
    quantity: { name: i.quantity, unit: i.unit },
    method: {
      perTrialValue: 'Each trial is reduced to one value by the package’s own analysis graph.',
      statistics: 'Mean of included trials per condition; standard error = SD/√n (or the trial’s own uncertainty when n = 1).',
      agreement: `A difference is within when |mean B − mean A| ≤ ${COVERAGE_K}·√(SE_A² + SE_B²).`,
      alignment: ALIGN_TEXT[i.align],
    },
    runs: { a: run('a', i.a), b: run('b', i.b) },
    compatibility: i.compat.checks.map((c) => ({ check: c.label, level: c.level, detail: c.detail })),
    conditions: i.rows.map((r) => ({
      condition: r.conditions, label: r.label, a: stats(r.a), b: stats(r.b),
      difference: r.difference ?? null, relative: r.relative ?? null, combinedStandardUncertainty: r.combined ?? null,
      verdict: r.verdict, summary: r.sentence,
    })),
    verdict: i.verdict,
    investigations: i.investigations.map((x) => x.text),
    approvedForSharing: i.approvedForSharing,
  };
}
