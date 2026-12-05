// Replication and comparison: pure logic. Two runs of the same package are checked for compatibility,
// reduced to one value per trial, grouped by condition and compared against their combined uncertainty.
// Nothing here picks a winner: a difference outside the uncertainty is a reason to investigate, not a verdict.
import type { ExperimentManifest, Sample, SourceKind, Trial } from '@together/protocol';
import { diffManifests } from '@together/library';
import { convert, sameDimension } from '@together/units';
import { sourceLabel, TEXT, type Lang } from './text';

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

export function conditionLabel(c: Record<string, number>, units: Record<string, string>, names: Record<string, string> = {}, lang: Lang = 'en'): string {
  const keys = Object.keys(c).sort();
  if (!keys.length) return TEXT[lang].allTrials;
  return keys.map((k) => `${names[k] ?? k} = ${formatNumber(c[k]!, 3, lang)}${units[k] ? ` ${units[k]}` : ''}`).join(', ');
}

/** Short symbol for a condition variable: a single capital in its label ("Pendulum length L (...)" -> "L"), else the id. */
export function conditionName(manifest: ExperimentManifest | undefined, id: string): string {
  const v = manifest?.variables.find((x) => x.id === id);
  const m = v ? /\b([A-Z])\b(?![a-z])/.exec(v.label) : null;
  return m ? m[1]! : id;
}

/** A stated value as written (0.001 stays 0.001), with the locale's decimal sign. */
export const plainNumber = (x: number, lang: Lang = 'en') => (lang === 'sv' ? String(x).replace('.', ',').replace('-', '−') : String(x));

/** Significant-figure formatting; Swedish uses a decimal comma and a true minus sign. */
export function formatNumber(x: number, sig = 3, lang: Lang = 'en'): string {
  if (!Number.isFinite(x)) return '–';
  if (x === 0) return '0';
  const mag = Math.floor(Math.log10(Math.abs(x)));
  const decimals = Math.max(0, sig - 1 - mag);
  const text = x.toFixed(Math.min(decimals, 6));
  return lang === 'sv' ? text.replace('.', ',').replace('-', '−') : text;
}

// ---------------------------------------------------------------------------------------------
// Compatibility
// ---------------------------------------------------------------------------------------------

export type CheckLevel = 'ok' | 'info' | 'warn' | 'refuse';

export interface Check {
  id: 'experiment' | 'source' | 'version' | 'quantity' | 'conditions' | 'instrument' | 'station' | 'calibration' | 'coverage';
  label: string;
  level: CheckLevel;
  detail: string[];
  /** Structured facts the investigations reuse (so they never parse translated text). */
  facts?: { rate?: string; firmware?: string };
}

export interface Compatibility {
  canCompare: boolean;
  /** Every refusal, in plain language: one line per refusing check. */
  refusals: string[];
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
  lang?: Lang;
}

/** The variable a comparison is about: the first derived dependent variable. */
export function dependentVariable(m: ExperimentManifest | undefined) {
  return m?.variables.find((v) => v.role === 'dependent' && v.source.kind === 'derived')
    ?? m?.variables.find((v) => v.role === 'dependent');
}

/**
 * Sensor channels a run actually recorded for each required capability of the package (or all channels when
 * there is no manifest). Empty when the run carries no samples (a notebook with stored results only).
 */
export function recordedChannels(run: CompareRun, manifest?: ExperimentManifest): string[] {
  const seen = new Set<string>();
  for (const t of run.trials) for (const s of t.samples) seen.add(s.channelId);
  if (!seen.size) return [];
  const groups = manifest?.apparatus.requires.map((r) => r.accepts) ?? [];
  if (!groups.length) return [...seen].sort();
  return groups.map((accepts) => accepts.filter((c) => seen.has(c)).sort().join('+') || '–');
}

export function checkCompatibility(input: CompatibilityInput): Compatibility {
  const { a, b, manifestA, manifestB } = input;
  const lang = input.lang ?? 'en';
  const T = TEXT[lang];
  const checks: Check[] = [];
  let convertB = (v: number) => v;
  let unit = input.unitA ?? input.unitB;

  // 1. Same experiment.
  checks.push(a.experiment.id === b.experiment.id
    ? { id: 'experiment', label: T.sameExperiment, level: 'ok', detail: [a.experiment.id] }
    : { id: 'experiment', label: T.differentExperiments, level: 'refuse', detail: [T.differentExperimentsDetail(a.experiment.id, b.experiment.id)] });

  // 2. Evidence source.
  if (a.source === 'theoretical' || b.source === 'theoretical') {
    checks.push({ id: 'source', label: T.theoryNotRun, level: 'refuse', detail: [T.theoryNotRunDetail] });
  } else if (isPhysical(a.source) !== isPhysical(b.source)) {
    checks.push({ id: 'source', label: T.mixed, level: 'refuse', detail: [T.mixedDetail(sourceLabel(a.source, lang), sourceLabel(b.source, lang))] });
  } else {
    const rehearsal = a.source === 'synthetic-fixture';
    checks.push({ id: 'source', label: rehearsal ? T.bothRehearsal : T.bothPhysical, level: rehearsal ? 'info' : 'ok',
      detail: rehearsal ? [] : [`${sourceLabel(a.source, lang)}, ${sourceLabel(b.source, lang)}`] });
  }

  // 3. Version and manifest: a protocol, apparatus or acquisition change means the runs measured different things.
  if (a.experiment.id === b.experiment.id) {
    const sameVersion = a.experiment.version === b.experiment.version;
    const hashA = a.experiment.manifestHash;
    const hashB = b.experiment.manifestHash;
    const knownHashes = !!hashA && !!hashB && hashA !== 'local' && hashB !== 'local';
    if (sameVersion && (!knownHashes || hashA === hashB)) {
      checks.push({ id: 'version', label: T.sameVersion, level: 'ok', detail: [`v${a.experiment.version}${knownHashes ? `, ${T.manifestShort(short(hashA!))}` : ''}`] });
    } else if (manifestA && manifestB) {
      const diff = diffManifests(manifestA, manifestB);
      const blocking = diff.changes.filter((c) => c.scope === 'protocol' || c.scope === 'apparatus');
      const analysis = diff.changes.filter((c) => c.scope === 'analysis');
      const head = T.versionHead(a.experiment.version, b.experiment.version);
      if (blocking.length) {
        checks.push({ id: 'version', label: T.protocolChanged, level: 'refuse', detail: [`${head} ${T.protocolChangedDetail}`, ...blocking.slice(0, 5).map((c) => c.summary)] });
      } else if (analysis.length) {
        checks.push({ id: 'version', label: T.analysisChanged, level: 'warn', detail: [`${head} ${T.analysisChangedDetail}`, ...analysis.slice(0, 5).map((c) => c.summary)] });
      } else {
        checks.push({ id: 'version', label: T.wordingOnly, level: 'info', detail: [head, ...diff.changes.slice(0, 3).map((c) => c.summary)] });
      }
    } else if (!sameVersion) {
      checks.push({ id: 'version', label: T.versionsDiffer, level: 'warn', detail: [T.versionsDifferDetail(a.experiment.version, b.experiment.version)] });
    } else {
      checks.push({ id: 'version', label: T.sameVersionOtherManifest, level: 'warn', detail: [T.sameVersionOtherManifestDetail(a.experiment.version, short(hashA!), short(hashB!))] });
    }
  }

  // 4. Quantity and unit of the compared value.
  const depA = dependentVariable(manifestA);
  const depB = dependentVariable(manifestB ?? manifestA);
  if (!input.unitA || !input.unitB) {
    checks.push({ id: 'quantity', label: T.noValue, level: 'refuse', detail: [T.noValueDetail(!input.unitA ? 'A' : 'B', depA ? lowerFirst(depA.label) : T.result)] });
  } else if (depA && depB && (depA.id !== depB.id || depA.quantity !== depB.quantity)) {
    checks.push({ id: 'quantity', label: T.differentQuantities, level: 'refuse', detail: [T.differentQuantitiesDetail(`${depA.label} (${depA.quantity})`, `${depB.label} (${depB.quantity})`)] });
  } else if (input.unitA === input.unitB) {
    checks.push({ id: 'quantity', label: T.sameQuantity, level: 'ok', detail: [T.inUnit(depA?.label ?? T.result, input.unitA)] });
  } else if (safeSameDimension(input.unitA, input.unitB)) {
    const from = input.unitB;
    const to = input.unitA;
    convertB = (v) => convert(v, from, to);
    checks.push({ id: 'quantity', label: T.unitsConverted, level: 'info', detail: [T.unitsConvertedDetail(from, to)] });
  } else {
    unit = undefined;
    checks.push({ id: 'quantity', label: T.incompatibleUnits, level: 'refuse', detail: [T.incompatibleUnitsDetail(input.unitA, input.unitB)] });
  }

  // 5. Condition variables and their units.
  if (manifestA && manifestB) {
    const ca = conditionVariables(manifestA).map((id) => `${id} [${manifestA.variables.find((v) => v.id === id)?.unit ?? '?'}]`);
    const cb = conditionVariables(manifestB).map((id) => `${id} [${manifestB.variables.find((v) => v.id === id)?.unit ?? '?'}]`);
    if (ca.join() !== cb.join()) {
      checks.push({ id: 'conditions', label: T.conditionsDiffer, level: 'refuse', detail: [T.conditionsDifferDetail(ca.join(', ') || T.nothing, cb.join(', ') || T.nothing)] });
    }
  }

  // 6. Instrument configuration: the channels behind the result must be the same kind of reading.
  const chA = recordedChannels(a, manifestA);
  const chB = recordedChannels(b, manifestB ?? manifestA);
  if (chA.length && chB.length && chA.join() !== chB.join()) {
    checks.push({ id: 'instrument', label: T.instrumentDiffers, level: 'refuse', detail: [T.instrumentDiffersDetail(chA.join(', '), chB.join(', '))] });
  }

  // 7. Station configuration.
  const sa = a.station;
  const sb = b.station;
  const stationDiffs: string[] = [];
  const facts: NonNullable<Check['facts']> = {};
  const field = (label: string, x?: string, y?: string) => {
    if ((x ?? '') === (y ?? '')) return undefined;
    const line = T.versus(label, x ?? T.unknown, y ?? T.unknown);
    stationDiffs.push(line);
    return line;
  };
  field(T.board, sa.boardId, sb.boardId);
  const fw = field(T.firmware, sa.firmware, sb.firmware);
  if (fw) facts.firmware = fw;
  field(T.transport, sa.transport, sb.transport);
  if (sa.observedRateHz && sb.observedRateHz && Math.abs(sa.observedRateHz - sb.observedRateHz) / Math.max(sa.observedRateHz, sb.observedRateHz) > 0.1) {
    const line = T.versus(T.sampleRate, `${formatNumber(sa.observedRateHz, 3, lang)} Hz`, `${formatNumber(sb.observedRateHz, 3, lang)} Hz`);
    stationDiffs.push(line);
    facts.rate = line;
  }
  field(T.configHash, sa.configurationHash, sb.configurationHash);
  if (sa.stationId === sb.stationId && sa.configurationHash === sb.configurationHash) {
    checks.push({ id: 'station', label: T.sameStation, level: 'warn', detail: [T.sameStationDetail] });
  } else {
    checks.push({ id: 'station', label: stationDiffs.length ? T.stationsDiffer : T.stationsMatch, level: stationDiffs.length ? 'info' : 'ok', detail: stationDiffs, facts });
  }

  // 8. Calibrations.
  const onlyA = a.calibrations.filter((c) => !b.calibrations.includes(c));
  const onlyB = b.calibrations.filter((c) => !a.calibrations.includes(c));
  if (onlyA.length || onlyB.length) {
    checks.push({ id: 'calibration', label: T.calibrationsDiffer, level: 'warn', detail: [
      ...(onlyA.length ? [T.onlyA(onlyA.join(', '))] : []), ...(onlyB.length ? [T.onlyB(onlyB.join(', '))] : []),
      ...(!a.calibrations.length ? [T.noCalA] : []), ...(!b.calibrations.length ? [T.noCalB] : []),
    ] });
  } else {
    checks.push({ id: 'calibration', label: a.calibrations.length ? T.sameCalibrations : T.uncalibrated, level: 'ok', detail: a.calibrations });
  }

  // 9. Condition coverage.
  const shared = input.condKeysA.filter((k) => input.condKeysB.includes(k));
  const onlyCA = input.condKeysA.filter((k) => !input.condKeysB.includes(k));
  const onlyCB = input.condKeysB.filter((k) => !input.condKeysA.includes(k));
  if (!shared.length && input.condKeysA.length && input.condKeysB.length) {
    checks.push({ id: 'coverage', label: T.noShared, level: 'refuse', detail: [T.noSharedDetail] });
  } else if (onlyCA.length || onlyCB.length) {
    checks.push({ id: 'coverage', label: T.someShared, level: 'info', detail: [
      T.sharedCount(shared.length),
      ...(onlyCA.length ? [T.onlyA(onlyCA.map(prettyKey).join('; '))] : []),
      ...(onlyCB.length ? [T.onlyB(onlyCB.map(prettyKey).join('; '))] : []),
    ] });
  } else if (shared.length) {
    checks.push({ id: 'coverage', label: T.sameConditions, level: 'ok', detail: [T.sameConditionsDetail(shared.length)] });
  }

  const refusals = checks.filter((c) => c.level === 'refuse').map((c) => `${c.label}. ${c.detail.join(' ')}`);
  return {
    canCompare: !refusals.length, refusals, ...(refusals.length ? { refusal: refusals[0] } : {}),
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

/**
 * Coverage factor for "within the combined uncertainty". A defined heuristic: two means count as agreeing
 * when they differ by at most COVERAGE_K combined standard errors. It is not a significance test and does
 * not prove the two stations are equivalent.
 */
export const COVERAGE_K = 2;

export type Verdict = 'within' | 'outside' | 'undetermined';

/** The agreement rule itself, kept separate so tests and the explanation use the same definition. */
export function judge(difference: number, seA: number, seB: number): { combined: number; verdict: Exclude<Verdict, 'undetermined'> } {
  const combined = Math.sqrt(seA ** 2 + seB ** 2);
  return { combined, verdict: Math.abs(difference) <= COVERAGE_K * combined ? 'within' : 'outside' };
}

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
  lang?: Lang;
}

export function compareConditions(values: readonly TrialValue[], shared: readonly string[], ctx: SummaryContext): ConditionComparison[] {
  const out: ConditionComparison[] = [];
  for (const key of shared) {
    const pick = (run: 'a' | 'b') => values.filter((v) => v.run === run && v.condKey === key && v.included && v.value !== undefined) as (TrialValue & { value: number })[];
    const va = pick('a');
    const vb = pick('b');
    const conditions = (va[0] ?? vb[0] ?? values.find((v) => v.condKey === key))?.conditions ?? {};
    const label = conditionLabel(conditions, ctx.conditionUnits, ctx.conditionNames, ctx.lang);
    const a = groupStats(va);
    const b = groupStats(vb);
    const row: ConditionComparison = { key, label, conditions, a, b, verdict: 'undetermined', sentence: '' };
    if (a.mean !== undefined && b.mean !== undefined) {
      row.difference = b.mean - a.mean;
      if (a.mean !== 0) row.relative = row.difference / Math.abs(a.mean);
      if (a.se !== undefined && b.se !== undefined) {
        const j = judge(row.difference, a.se, b.se);
        row.combined = j.combined;
        row.verdict = j.verdict;
      }
    }
    row.sentence = differenceSentence(row, ctx);
    out.push(row);
  }
  return out;
}

const timeLike = (noun: string) => /period|time|duration/.test(noun);

export function differenceSentence(r: ConditionComparison, ctx: SummaryContext): string {
  const lang = ctx.lang ?? 'en';
  const T = TEXT[lang];
  if (r.a.mean === undefined || r.b.mean === undefined) {
    return T.noUsable(r.label, r.a.mean === undefined ? ctx.nameA : ctx.nameB);
  }
  const d = r.difference!;
  const rel = r.relative;
  const size = rel !== undefined ? `${formatNumber(Math.abs(rel) * 100, 2, lang)}${lang === 'sv' ? ' %' : '%'}` : `${formatNumber(Math.abs(d), 2, lang)} ${ctx.unit}`;
  const head = d === 0
    ? T.sameMean(ctx.nameB, ctx.nameA, ctx.noun, r.label)
    : T.differs(ctx.nameB, ctx.noun, size, d > 0 ? T.higher(timeLike(ctx.noun)) : T.lower(timeLike(ctx.noun)), ctx.nameA, r.label);
  if (r.verdict === 'undetermined') return `${head}${T.cannotJudge(Math.min(r.a.n, r.b.n))}`;
  const u = `±${formatNumber(COVERAGE_K * r.combined!, 2, lang)} ${ctx.unit}, k = ${COVERAGE_K}`;
  return `${head}${r.verdict === 'within' ? T.within(u) : T.outside(u)}`;
}

export interface Investigation { text: string; basis: string }

export interface InvestigationInput {
  rows: readonly ConditionComparison[];
  compat: Compatibility;
  manifest?: ExperimentManifest;
  a: CompareRun;
  b: CompareRun;
  lang?: Lang;
}

/** Proposed next steps, derived from the data and the package. Never names a correct station. */
export function proposeInvestigations({ rows, compat, manifest, a, b, lang = 'en' }: InvestigationInput): Investigation[] {
  const T = TEXT[lang];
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
        out.push({ text: T.shrinking(v ? lowerFirst(v.label) : cv, cv), basis: 'pattern' });
      } else if (sameSign) {
        out.push({ text: T.sameSign, basis: 'pattern' });
      }
    }
    for (const v of manifest?.variables ?? []) {
      if (v.source.kind !== 'manual' || !(condVars.includes(v.id) || v.role === 'independent')) continue;
      const res = v.source.resolution !== undefined ? T.toResolution(plainNumber(v.source.resolution, lang), v.unit) : '';
      out.push({ text: T.remeasure(lowerFirst(v.label), v.source.instrument, res), basis: 'manual' });
    }
    const checks = manifest?.apparatus.setup.filter((s) => s.check) ?? [];
    if (checks.length) out.push({ text: T.setupChecks(checks.map((s) => s.id).join(', ')), basis: 'setup' });
    for (const c of compat.checks) {
      if (c.id === 'calibration' && c.level === 'warn') out.push({ text: T.calibrationCheck(c.detail.join('; ')), basis: 'calibration' });
      if (c.id === 'station' && c.facts?.rate) out.push({ text: T.rateCheck(c.facts.rate), basis: 'station' });
      if (c.id === 'station' && c.facts?.firmware) out.push({ text: T.firmwareCheck(c.facts.firmware), basis: 'station' });
      if (c.id === 'version' && c.level === 'warn') out.push({ text: T.versionCheck, basis: 'version' });
    }
    const flagged = (run: CompareRun) => run.trials.filter((t) => Object.keys(qualityCounts(t.samples)).some((q) => q !== 'gap-before')).length;
    const fa = flagged(a);
    const fb = flagged(b);
    if (fa || fb) out.push({ text: T.flagged(fa, fb), basis: 'quality' });
  }
  if (undetermined.length) out.push({ text: T.moreTrials(undetermined.map((r) => r.label).join('; ')), basis: 'trials' });
  if (!outside.length && !undetermined.length && rows.length) out.push({ text: T.nothingToDo, basis: 'none' });
  return out;
}

/** One sentence over all conditions. */
export function overallVerdict(rows: readonly ConditionComparison[], ctx: Pick<SummaryContext, 'nameA' | 'nameB' | 'lang'>): string {
  const T = TEXT[ctx.lang ?? 'en'];
  if (!rows.length) return T.noSharedCondition;
  const w = rows.filter((r) => r.verdict === 'within').length;
  const o = rows.filter((r) => r.verdict === 'outside').length;
  const u = rows.length - w - o;
  const parts = [T.agree(w, rows.length)];
  if (o) parts.push(T.differMore(o));
  if (u) parts.push(T.notYet(u));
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
    // File-based keys are built from the file name, which can carry a person's name: never export them.
    runId: r.key.startsWith('file:') ? null : r.key, createdAt: r.createdAt, source: r.source, sourceLabel: sourceLabel(r.source), experimentVersion: r.experiment.version,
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
      agreement: `A difference is within when |mean B − mean A| ≤ ${COVERAGE_K}·√(SE_A² + SE_B²). This is a defined heuristic for spotting differences worth investigating, not a significance test or a proof of equivalence.`,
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
