// Where comparison runs come from (this device's run store, imported run files, a generated rehearsal set),
// and how each trial becomes one value: the package's own analysis graph, run per trial.
import type { ExperimentManifest, RunRecord, Sample, SourceKind, Trial } from '@together/protocol';
import { compile, hashManifest, parseManifest } from '@together/compiler';
import { checkRunBundle, DEFAULT_MODULES, executeAnalysis, RUN_FILE_LIMITS } from '@together/runtime';
import { parseJsonSafely } from '@together/library';
import { Sample as SampleSchema } from '@together/protocol';
import { refForRun, resolveManifest, type ManifestRef } from '../library/data/manifests';
import { getRun } from '../state/runs';
import {
  conditionKey, conditionVariables, dependentVariable, qualityCounts, trialConditions,
  type CompareRun, type CompareTrial, type TrialValue,
} from './model';
import { TEXT, type Lang } from './text';

// ---------------------------------------------------------------------------------------------
// Manifests
// ---------------------------------------------------------------------------------------------

const YAML = import.meta.glob('../../../../experiments/*/experiment.yaml', { query: '?raw', import: 'default' });
const cache = new Map<string, Promise<ExperimentManifest | undefined>>();

/** A package manifest through the app's one resolver (built library, installed and forked packages, drafts). */
export async function resolveFor(ref: ManifestRef): Promise<ExperimentManifest | undefined> {
  return (await resolveWithCode(ref)).manifest;
}

async function resolveWithCode(ref: ManifestRef): Promise<{ manifest?: ExperimentManifest; code?: string }> {
  try {
    const r = await resolveManifest(ref);
    return r.ok ? { manifest: r.manifest } : { code: r.error.code };
  } catch {
    return { code: 'index-unavailable' };
  }
}

/** The newest manifest with this id: the resolver first, then this workspace's experiment sources. */
export async function loadManifest(id: string): Promise<ExperimentManifest | undefined> {
  return (await resolveFor({ id })) ?? loadRepoManifest(id);
}

function loadRepoManifest(id: string): Promise<ExperimentManifest | undefined> {
  let p = cache.get(id);
  if (!p) {
    const key = Object.keys(YAML).find((k) => k.endsWith(`/experiments/${id}/experiment.yaml`));
    p = key ? (YAML[key]!() as Promise<string>).then((src) => parseManifest(src).manifest) : Promise.resolve(undefined);
    cache.set(id, p);
  }
  return p;
}

export function manifestHash(m: ExperimentManifest): string | undefined {
  try { return hashManifest(m); } catch { return undefined; }
}

/**
 * The manifest a run was analysed with: the one attached to its file, else the exact version (and content hash,
 * when the run carries one) from the resolver. A package edited since the run was recorded is never swapped in.
 */
export async function manifestForRun(run: CompareRun, attached?: ExperimentManifest): Promise<ExperimentManifest | undefined> {
  if (attached && attached.id === run.experiment.id && attached.version === run.experiment.version) return attached;
  const { id, version, manifestHash } = run.experiment;
  const got = await resolveWithCode(manifestHash ? refForRun({ experiment: { id, version, manifestHash } }) : { id, version });
  if (got.manifest) return got.manifest;
  // The package content changed since the run: analyse with nothing rather than with a different manifest.
  if (got.code === 'hash-mismatch') return undefined;
  const m = await loadRepoManifest(id);
  return m && m.version === version ? m : undefined;
}

// ---------------------------------------------------------------------------------------------
// Per-trial values
// ---------------------------------------------------------------------------------------------

const EVENT_OPS = new Set(['threshold_events', 'zero_crossings', 'peak_detect']);

/** Node that feeds the dependent result with events (for alignment), walking inputs upstream. */
function eventNode(m: ExperimentManifest, nodeId: string, seen = new Set<string>()): string | undefined {
  const node = m.analysis.find((n) => n.id === nodeId);
  if (!node || seen.has(nodeId)) return undefined;
  seen.add(nodeId);
  if (EVENT_OPS.has(node.op)) return node.id;
  for (const ref of Object.values(node.inputs)) {
    if (ref.startsWith('node:')) {
      const hit = eventNode(m, ref.slice(5), seen);
      if (hit) return hit;
    }
  }
  return undefined;
}

/** The raw channel behind the result, for drawing traces. */
export function traceChannel(m: ExperimentManifest | undefined): string | undefined {
  const v = m?.variables.find((x) => x.source.kind === 'channel');
  return v?.source.kind === 'channel' ? v.source.capability : undefined;
}

function readNumber(x: unknown): { value?: number; uncertainty?: number; unit?: string } {
  if (x && typeof x === 'object' && 'nodeId' in x && 'scope' in x) x = (x as unknown as { value: unknown }).value;
  if (typeof x === 'number') return { value: x };
  if (x && typeof x === 'object') {
    const o = x as { value?: unknown; uncertainty?: unknown; unit?: unknown };
    return {
      ...(typeof o.value === 'number' && Number.isFinite(o.value) ? { value: o.value } : {}),
      ...(typeof o.uncertainty === 'number' ? { uncertainty: o.uncertainty } : {}),
      ...(typeof o.unit === 'string' ? { unit: o.unit } : {}),
    };
  }
  return {};
}

export interface RunValues {
  values: TrialValue[];
  unit?: string;
  analysedWith: 'package' | 'stored' | 'none';
}

/** Reduce each trial to one value with the manifest's analysis graph (or the run's stored outputs). */
export function computeValues(run: CompareRun, slot: 'a' | 'b', manifest: ExperimentManifest | undefined, storedNode?: string, lang: Lang = 'en'): RunValues {
  const T = TEXT[lang];
  const dep = dependentVariable(manifest);
  const nodeId = dep?.source.kind === 'derived' ? dep.source.node : undefined;
  const storedKey = nodeId ?? storedNode;
  const vars = conditionVariables(manifest);
  const report = manifest ? safeCompile(manifest) : undefined;
  const evNode = manifest && nodeId ? eventNode(manifest, nodeId) : undefined;
  const excludeInterrupted = manifest?.acquisition.missingData === 'flag-and-exclude';
  let unit: string | undefined;
  let analysedWith: RunValues['analysedWith'] = 'none';

  const values = run.trials.map((t): TrialValue => {
    const conditions = trialConditions(t, vars);
    const base: TrialValue = {
      run: slot, trialId: t.id, index: t.index, condKey: conditionKey(conditions), conditions, state: t.state,
      included: false, flags: qualityCounts(t.samples),
    };
    let got: ReturnType<typeof readNumber> = {};
    let reason: string | undefined;
    if (manifest && report && nodeId) {
      analysedWith = 'package';
      const trial: Trial = { id: t.id, index: t.index, conditions: t.conditions, manual: t.manual, startedAt: '', state: t.state === 'excluded' ? 'completed' : t.state, sampleRange: [0, t.samples.length] };
      const res = executeAnalysis(manifest, report, t.samples, [trial], { focusTrialId: t.id });
      const d = res.derived[nodeId];
      if (d?.refusal) reason = d.refusal.message;
      got = readNumber(d?.value);
      if (!got.unit && d?.unit) got.unit = d.unit;
      if (evNode) {
        const ev = res.derived[evNode]?.value as { events?: { t: number }[] } | null;
        const first = ev?.events?.[0]?.t;
        if (first !== undefined) base.firstEventT = first;
      }
    } else if (!manifest && storedKey && t.storedDerived?.[storedKey] !== undefined) {
      analysedWith = 'stored';
      got = readNumber(t.storedDerived[storedKey]);
    } else {
      reason = manifest ? T.noDependent : T.noManifest(run.experiment.version, run.experiment.id);
    }
    if (got.value !== undefined) {
      unit ??= got.unit ?? dep?.unit;
      base.value = got.value;
      if (got.uncertainty !== undefined) base.uncertainty = got.uncertainty;
      base.unit = got.unit ?? dep?.unit;
    }
    if (t.state === 'excluded') base.reason = T.excluded(t.exclusionReason ?? T.noReason);
    else if (t.state === 'recording') base.reason = T.stillRecording;
    else if (t.state === 'interrupted' && excludeInterrupted) base.reason = T.interruptedExcluded;
    else if (base.value === undefined) base.reason = reason ?? T.noTrialValue;
    else base.included = true;
    if (base.included && t.state === 'interrupted') base.reason = T.interruptedIncluded;
    return base;
  });
  return { values, ...(unit ? { unit } : {}), analysedWith };
}

function safeCompile(m: ExperimentManifest) {
  try { return compile(m, { registry: DEFAULT_MODULES }); } catch { return undefined; }
}

// ---------------------------------------------------------------------------------------------
// From a RunRecord + samples (the run store and together.run files)
// ---------------------------------------------------------------------------------------------

function observedRate(samples: readonly Sample[]): number | undefined {
  const bych = new Map<string, number[]>();
  for (const s of samples) if (s.quality.every((q) => q === 'ok' || q === 'gap-before')) (bych.get(s.channelId) ?? bych.set(s.channelId, []).get(s.channelId)!).push(s.t);
  let best: number | undefined;
  for (const ts of bych.values()) {
    if (ts.length < 3) continue;
    const dts = ts.slice(1).map((t, i) => t - ts[i]!).filter((d) => d > 0).sort((a, b) => a - b);
    const med = dts[dts.length >> 1];
    if (med && (!best || 1 / med > best)) best = 1 / med;
  }
  return best;
}

export function fromRunRecord(run: RunRecord, samples: readonly Sample[], origin: CompareRun['origin'], label?: string): CompareRun {
  const trials: CompareTrial[] = run.trials.map((t) => {
    const s = t.sampleRange ? samples.slice(t.sampleRange[0], t.sampleRange[1]) : [];
    const stored: Record<string, unknown> = {};
    for (const [node, d] of Object.entries(run.derived ?? {})) {
      const byTrial = (d as { byTrial?: Record<string, unknown> })?.byTrial;
      if (byTrial && t.id in byTrial) stored[node] = byTrial[t.id];
    }
    return {
      id: t.id, index: t.index, state: t.state, ...(t.exclusionReason ? { exclusionReason: t.exclusionReason } : {}),
      conditions: t.conditions, manual: t.manual, samples: s, ...(Object.keys(stored).length ? { storedDerived: stored } : {}),
    };
  });
  const rate = run.quality?.observedRateHz ?? observedRate(samples);
  return {
    key: run.runId, label: label ?? `${run.station.stationId} · ${new Date(run.createdAt).toLocaleString()}`, origin, source: run.source,
    experiment: { ...run.experiment },
    station: { stationId: run.station.stationId, boardId: run.station.boardId, firmware: run.station.firmware, configurationHash: run.station.configurationHash, ...(rate ? { observedRateHz: rate } : {}) },
    calibrations: [...run.calibrations], analysisVersion: run.analysisVersion, createdAt: run.createdAt, trials,
  };
}

// ---------------------------------------------------------------------------------------------
// Imported files: together.run/0.1 (runtime export) and together.notebook/0.1 (Lab export)
// ---------------------------------------------------------------------------------------------

type Bag = Record<string, unknown>;
const SOURCES: SourceKind[] = ['physical-live', 'physical-recorded', 'synthetic-fixture', 'theoretical'];

export interface ParsedFile { run?: CompareRun; manifest?: ExperimentManifest; error?: string }

/**
 * Reads an imported file with the same checks as the run import (size limit, prototype-safe JSON, schema,
 * limits and, for together.run files, the checksum). An edited or malformed file never becomes evidence.
 */
export function parseRunFile(text: string, fileName: string): ParsedFile {
  const parsed = parseJsonSafely(text, { maxBytes: RUN_FILE_LIMITS.bytes });
  if (!parsed.ok) return { error: `${fileName}: ${parsed.reason}` };
  const body = parsed.value as Bag;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: `${fileName} is not a run export.` };
  const attached = body.manifest ? parseManifest(body.manifest).manifest : undefined;
  if (body.format === 'together.run/0.1') {
    const checked = checkRunBundle(body);
    if (!checked.ok) return { error: `${fileName}: ${checked.reason}` };
    return { run: fromRunRecord(checked.run, checked.samples, 'file', `${fileName} · ${checked.run.station.stationId}`), ...(attached ? { manifest: attached } : {}) };
  }
  if (body.format === 'together.notebook/0.1' && Array.isArray(body.trials)) return fromNotebook(body, fileName, attached);
  return { error: `${fileName} is not a run export (expected a together.run or together.notebook file).` };
}

function fromNotebook(body: Bag, fileName: string, attached?: ExperimentManifest): ParsedFile {
  const exp = body.experiment as { id?: string; version?: string } | undefined;
  if (!exp?.id || !exp.version) return { error: `${fileName}: the notebook has no experiment id and version.` };
  const raw = body.trials as Bag[];
  const sources = new Set(raw.map((t) => String(t.source ?? '')));
  if (sources.size !== 1 || !SOURCES.includes([...sources][0] as SourceKind)) {
    return { error: `${fileName} mixes evidence sources (${[...sources].join(', ') || 'none'}); split it into one file per source before comparing.` };
  }
  const st = body.station as { stationId?: string; label?: string; transport?: string; configurationHash?: string } | null;
  const firstStation = raw[0]?.station as { label?: string; transport?: string; configurationHash?: string } | null | undefined;
  let bad: string | undefined;
  const trials: CompareTrial[] = raw.map((t, i) => {
    const samples: Sample[] = [];
    for (const [j, x] of (Array.isArray(t.samples) ? (t.samples as Bag[]) : []).entries()) {
      const s = SampleSchema.safeParse({ quality: ['ok'], ...x });
      if (!s.success) { bad ??= `trial ${i + 1}, sample ${j + 1}`; continue; }
      if (s.data.source !== t.source) { bad ??= `trial ${i + 1}, sample ${j + 1} (source)`; continue; }
      samples.push(s.data);
    }
    return {
      id: String(t.id ?? `trial-${i + 1}`), index: Number(t.index ?? i + 1), state: (t.state as Trial['state']) ?? 'completed',
      ...(typeof t.exclusionReason === 'string' ? { exclusionReason: t.exclusionReason } : {}),
      conditions: (t.conditions as Record<string, number>) ?? {}, manual: (t.manual as Trial['manual']) ?? {}, samples,
      ...(t.derived ? { storedDerived: t.derived as Record<string, unknown> } : {}),
    };
  });
  if (bad) return { error: `${fileName}: ${bad} is not a valid measurement, so the notebook is not used.` };
  if (raw.length > RUN_FILE_LIMITS.trials) return { error: `${fileName}: too many trials.` };
  const all = trials.flatMap((t) => t.samples);
  const rate = observedRate(all);
  const run: CompareRun = {
    key: `file:${fileName}:${String(body.exportedAt ?? '')}`, label: `${fileName} · ${st?.label ?? firstStation?.label ?? 'station'}`, origin: 'file',
    source: [...sources][0] as SourceKind, experiment: { id: exp.id, version: exp.version },
    station: {
      stationId: st?.stationId ?? all[0]?.stationId ?? 'unknown', label: st?.label ?? firstStation?.label, transport: st?.transport ?? firstStation?.transport,
      configurationHash: st?.configurationHash ?? firstStation?.configurationHash ?? 'unknown', ...(rate ? { observedRateHz: rate } : {}),
    },
    calibrations: [...new Set(all.map((s) => s.calibrationRef).filter((c): c is string => !!c))],
    createdAt: String(body.exportedAt ?? new Date().toISOString()), trials,
  };
  return { run, ...(attached ? { manifest: attached } : {}) };
}

// ---------------------------------------------------------------------------------------------
// This device's run store (the list itself comes from useRuns() in state/runs)
// ---------------------------------------------------------------------------------------------

export async function loadDeviceRun(runId: string): Promise<CompareRun | undefined> {
  const got = await getRun(runId);
  return got ? fromRunRecord(got.run, got.samples, 'device') : undefined;
}
