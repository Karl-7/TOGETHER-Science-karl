// Lab trial records and their notebook/export forms. Samples are copied verbatim; nothing is resampled.
import type { ExperimentManifest, Sample, SourceKind, StationProfile, Trial } from '@together/protocol';

export interface Prediction { kind: 'choice' | 'value' | 'sketch'; value: string; unit?: string; committedAt: string }
export interface Note { id: string; t0?: number; t1?: number; text: string; author: string; createdAt: string }
export interface ResultLine { nodeId: string; label: string; text: string; ok: boolean; value?: number; uncertainty?: number; unit?: string }

export interface LabTrial {
  id: string;
  index: number;
  conditions: Record<string, number>;
  manual: Trial['manual'];
  prediction?: Prediction;
  startedAt: string;
  endedAt?: string;
  state: Trial['state'];
  source: SourceKind;
  station: { label: string; transport: string; configurationHash: string } | null;
  /** First sample time (s, sample clock) so plots can show time from the start of the trial. */
  t0: number;
  samples: Sample[];
  derived: Record<string, unknown>;
  results: ResultLine[];
  model?: { label: string; value: number; unit: string; verdict: string };
  roles?: Record<string, string>;
  notes: Note[];
  analysisBy: 'runtime' | 'lab';
}

export function quality(samples: Sample[]) {
  let invalid = 0;
  let gaps = 0;
  const dts: number[] = [];
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]!;
    if (s.quality.some((q) => q !== 'ok')) invalid += s.quality.includes('gap-before') && s.quality.length === 1 ? 0 : 1;
    if (i) dts.push(s.t - samples[i - 1]!.t);
  }
  const sorted = [...dts].sort((a, b) => a - b);
  const typical = sorted[sorted.length >> 1] ?? 0;
  for (const dt of dts) if (typical > 0 && dt > 3 * typical) gaps++;
  const span = samples.length > 1 ? samples.at(-1)!.t - samples[0]!.t : 0;
  return { samples: samples.length, invalid, gaps, observedRateHz: span > 0 ? (samples.length - 1) / span : undefined, typicalDt: typical };
}

export function toTrial(t: LabTrial): Trial {
  return {
    id: t.id, index: t.index, conditions: t.conditions, manual: t.manual, prediction: t.prediction, startedAt: t.startedAt,
    endedAt: t.endedAt, state: t.state, sampleRange: [0, t.samples.length],
  };
}

export function notebookJson(manifest: ExperimentManifest, trials: LabTrial[], station: StationProfile | null, explanation: string) {
  return {
    format: 'together.notebook/0.1',
    exportedAt: new Date().toISOString(),
    experiment: { id: manifest.id, version: manifest.version, title: manifest.title, question: manifest.learning.question },
    station: station ? { stationId: station.stationId, label: station.label, transport: station.transport, configurationHash: station.configurationHash } : null,
    explanation,
    trials: trials.map((t) => ({
      ...toTrial(t), source: t.source, station: t.station, roles: t.roles, results: t.results, model: t.model, notes: t.notes,
      derived: t.derived, analysisBy: t.analysisBy, quality: quality(t.samples), samples: t.samples.map(({ raw: _raw, ...s }) => s),
    })),
  };
}

const csvCell = (v: unknown) => {
  const s = v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One row per sample, with the trial's conditions alongside so the file stands on its own. */
export function samplesCsv(trials: LabTrial[]): string {
  const condKeys = [...new Set(trials.flatMap((t) => Object.keys(t.conditions)))];
  const head = ['trial', 'source', ...condKeys, 't_s', 'channel', 'value', 'unit', 'quality'];
  const rows = trials.flatMap((t) => t.samples.map((s) => [
    t.index, s.source, ...condKeys.map((k) => t.conditions[k]), (s.t - t.t0).toFixed(3), s.channelId, s.value, s.unit, s.quality.join('|'),
  ]));
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

export function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
