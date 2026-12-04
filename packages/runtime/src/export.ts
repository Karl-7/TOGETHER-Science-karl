import { PROTOCOL_VERSION, SOURCE_LABEL, type RunRecord, type Sample, type SampleValue } from '@together/protocol';

function csvCell(v: unknown): string {
  const s = v === undefined || v === null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function row(cells: unknown[]): string {
  return cells.map(csvCell).join(',');
}

function valueCell(v: SampleValue): string {
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return v.join(';');
  if ('rows' in v) return `${v.rows}x${v.cols}:` + v.values.map((x) => (x === null ? '' : x)).join(';');
  return `${v.rateHz}Hz:` + v.samples.join(';');
}

export interface RunExport {
  json: string;
  /** One row per sample, with unit, source and source label on every row. */
  samplesCsv: string;
  /** One row per trial with conditions and manual measurements (value + unit + instrument). */
  trialsCsv: string;
}

/** Export a run: full JSON (record + samples) and CSVs that keep units and evidence labels. */
export function exportRun(run: RunRecord, samples: readonly Sample[]): RunExport {
  const trialAt = (i: number) => run.trials.find((t) => t.sampleRange && i >= t.sampleRange[0] && i < t.sampleRange[1]);
  const json = JSON.stringify({ format: 'together.run/0.1', protocol: PROTOCOL_VERSION, run, samples }, null, 2);

  const sHead = ['run_id', 'trial_index', 'trial_state', 'station_id', 'channel', 'seq', 't_s', 'clock_domain', 'value', 'unit', 'source', 'source_label', 'evidence', 'quality'];
  const sRows = samples.map((s, i) => {
    const t = trialAt(i);
    return row([run.runId, t?.index ?? '', t?.state ?? '', s.stationId, s.channelId, s.seq ?? '', s.t, s.clockDomain, valueCell(s.value), s.unit, s.source, SOURCE_LABEL[s.source], 'measured', s.quality.join('|')]);
  });

  const condKeys = [...new Set(run.trials.flatMap((t) => Object.keys(t.conditions)))].sort();
  const manualKeys = [...new Set(run.trials.flatMap((t) => Object.keys(t.manual)))].sort();
  const tHead = ['run_id', 'trial_index', 'trial_id', 'state', 'started_at', 'ended_at', 'samples', 'exclusion_reason',
    ...condKeys.map((k) => `condition:${k}`),
    ...manualKeys.flatMap((k) => [`manual:${k}`, `manual:${k}:unit`, `manual:${k}:instrument`])];
  const tRows = run.trials.map((t) => row([
    run.runId, t.index, t.id, t.state, t.startedAt, t.endedAt ?? '', t.sampleRange ? t.sampleRange[1] - t.sampleRange[0] : '', t.exclusionReason ?? '',
    ...condKeys.map((k) => t.conditions[k] ?? ''),
    ...manualKeys.flatMap((k) => {
      const m = t.manual[k];
      return m ? [m.value, m.unit, m.instrument] : ['', '', ''];
    }),
  ]));

  return {
    json,
    samplesCsv: [row(sHead), ...sRows].join('\n') + '\n',
    trialsCsv: [row(tHead), ...tRows].join('\n') + '\n',
  };
}
