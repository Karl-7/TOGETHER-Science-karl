// Reads what the Hypothesis Arena needs from an experiment manifest: the controlled variable, the measured
// quantity, known constants and the teacher-approved conditions.
import type { ExperimentManifest } from '@together/protocol';
import type { CandidateSpec } from '@together/discovery';

export interface ArenaAxes {
  /** Symbol students write in hypotheses, e.g. "L". */
  symbol: string;
  xLabel: string;
  xUnit: string;
  /** Symbol of the measured quantity, e.g. "T". */
  ySymbol: string;
  yLabel: string;
  yUnit: string;
  /** Named constants from the experiment's models, e.g. { g: 9.82 }. */
  constants: Record<string, number>;
}

export function arenaAxes(m: ExperimentManifest): ArenaAxes {
  const x = m.variables.find((v) => v.role === 'independent');
  const y = m.variables.find((v) => v.role === 'dependent') ?? m.variables.find((v) => v.role === 'observed');
  const model = m.models[0];
  const symbolFor = (id: string | undefined) =>
    id && model ? Object.entries(model.symbols).find(([, s]) => s.from === `var:${id}`)?.[0] : undefined;
  const constants: Record<string, number> = {};
  for (const mod of m.models) for (const [k, s] of Object.entries(mod.symbols)) if (s.value !== undefined && !s.from) constants[k] = s.value;
  return {
    symbol: symbolFor(x?.id) ?? x?.id ?? 'x',
    xLabel: x?.label ?? 'Condition',
    xUnit: x?.unit ?? '',
    ySymbol: model?.output.symbol ?? y?.id ?? 'y',
    yLabel: y?.label ?? 'Result',
    yUnit: model?.output.unit ?? y?.unit ?? '',
    constants,
  };
}

/** The teacher's planned conditions for the controlled variable, or null when the manifest lists none. */
export function manifestCandidates(m: ExperimentManifest): CandidateSpec | null {
  const x = m.variables.find((v) => v.role === 'independent');
  const values = m.acquisition.trials.conditions.find((c) => c.variable === x?.id)?.values;
  return values && values.length ? values : null;
}

/** Round, readable axis ticks covering [lo, hi]. */
export function niceTicks(lo: number, hi: number, count = 5): number[] {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Number(v.toPrecision(10)));
  return out;
}
