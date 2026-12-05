// Saving a finished investigation as RunRecords (one per data source, never mixed) in this device's run
// store (the one Compare reads), and reading it back. Samples are written once, append-only.
import type { CompileReport, ExperimentManifest, RunRecord, Sample, SourceKind } from '@together/protocol';
import { getRun, saveRun } from '../state/runs';
import { quality, toTrial, type LabTrial } from './notebook';

export const ANALYSIS_VERSION = 'lab-1';

export interface SavedRef { runId: string; source: SourceKind; trials: number; samples: number; savedAt: string; trialIds: string[] }

/** Group trials by the source their samples carry; a run never mixes rehearsal and measurement. */
export function splitBySource(trials: LabTrial[]): Map<SourceKind, LabTrial[]> {
  const out = new Map<SourceKind, LabTrial[]>();
  for (const t of trials) {
    if (t.state === 'recording') continue;
    const sources = new Set(t.samples.map((s) => s.source));
    const src: SourceKind = sources.has('synthetic-fixture') ? 'synthetic-fixture' : sources.size === 1 ? [...sources][0]! : t.source;
    out.set(src, [...(out.get(src) ?? []), t]);
  }
  return out;
}

export function toRunRecord(args: {
  runId: string; manifest: ExperimentManifest; report: CompileReport | null; trials: LabTrial[]; source: SourceKind; explanation?: string; createdAt?: string;
}): { run: RunRecord; samples: Sample[] } {
  const { runId, manifest, report, trials, source } = args;
  const samples: Sample[] = [];
  const recTrials = trials.map((t, i) => {
    const start = samples.length;
    for (const s of t.samples) { const { raw: _raw, ...rest } = s; samples.push(rest as Sample); }
    return { ...toTrial(t), index: i + 1, sampleRange: [start, samples.length] as [number, number] };
  });
  const q = quality(samples);
  const first = trials[0];
  const createdAt = args.createdAt ?? new Date().toISOString();
  const annotations: RunRecord['annotations'] = trials.flatMap((t) => t.notes.map((n) => ({
    id: n.id, author: n.author, createdAt: n.createdAt, text: n.text, anchor: { trialId: t.id, ...(n.t0 !== undefined ? { t0: n.t0, t1: n.t1 } : {}) },
  })));
  if (args.explanation?.trim()) annotations.push({ id: `explanation-${runId}`, author: 'group', createdAt, text: args.explanation.trim(), anchor: {} });
  const derived: Record<string, unknown> = {};
  for (const t of trials) for (const r of t.results) if (r.ok && r.value !== undefined) derived[`${r.nodeId}@${t.id}`] = { value: r.value, uncertainty: r.uncertainty, unit: r.unit };
  const run: RunRecord = {
    runId,
    experiment: { id: manifest.id, version: manifest.version, manifestHash: report?.manifestHash ?? 'unknown' },
    station: {
      stationId: first?.samples[0]?.stationId ?? 'unknown',
      configurationHash: first?.station?.configurationHash ?? 'unknown',
      boardId: first?.station?.transport === 'synthetic' ? 'rehearsal' : 'unknown',
      firmware: first?.station?.label ?? 'unknown',
    },
    source, createdAt, calibrations: [], trials: recTrials, analysisVersion: ANALYSIS_VERSION, derived,
    quality: { samples: q.samples, gaps: q.gaps, invalid: q.invalid, ...(q.observedRateHz ? { observedRateHz: q.observedRateHz } : {}) },
    annotations, revisions: [],
    state: trials.every((t) => t.state === 'interrupted') ? 'interrupted' : 'completed',
  };
  return { run, samples };
}

/** Save every source's trials as its own run. Returns one reference per saved run. */
export async function saveInvestigation(args: {
  sessionId: string; manifest: ExperimentManifest; report: CompileReport | null; trials: LabTrial[]; explanation?: string;
}): Promise<SavedRef[]> {
  const refs: SavedRef[] = [];
  for (const [source, trials] of splitBySource(args.trials)) {
    const runId = `${args.sessionId}-${source}`;
    const { run, samples } = toRunRecord({ runId, manifest: args.manifest, report: args.report, trials, source, explanation: args.explanation });
    await saveRun(run, samples);
    refs.push({ runId, source, trials: trials.length, samples: samples.length, savedAt: run.createdAt, trialIds: trials.map((t) => t.id) });
  }
  return refs;
}

/** Read a saved run back into Lab trials (results are recomputed by the caller from raw samples). */
export async function loadRun(runId: string): Promise<{ run: RunRecord; trials: LabTrial[] } | undefined> {
  let run: RunRecord | undefined;
  let samples: Sample[] = [];
  try {
    const r = await getRun(runId);
    run = r?.run;
    samples = r?.samples ?? [];
  } catch { return undefined; }
  if (!run) return undefined;
  const trials: LabTrial[] = run.trials.map((t) => {
    const mine = samples.slice(t.sampleRange?.[0] ?? 0, t.sampleRange?.[1] ?? 0);
    const notes = run!.annotations.filter((a) => a.anchor.trialId === t.id).map((a) => ({ id: a.id, text: a.text, author: a.author, createdAt: a.createdAt, t0: a.anchor.t0, t1: a.anchor.t1 }));
    return {
      id: t.id, index: t.index, conditions: t.conditions, manual: t.manual, prediction: t.prediction as LabTrial['prediction'],
      startedAt: t.startedAt, endedAt: t.endedAt, state: t.state, source: run!.source,
      station: { label: run!.station.firmware, transport: run!.station.boardId === 'rehearsal' ? 'synthetic' : 'unknown', configurationHash: run!.station.configurationHash },
      t0: mine[0]?.t ?? 0, samples: mine, derived: {}, results: [], notes, analysisBy: 'lab',
    };
  });
  return { run, trials };
}
