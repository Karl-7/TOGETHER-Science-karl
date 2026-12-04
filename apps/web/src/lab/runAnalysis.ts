// Runs a trial's analysis graph: runtime.executeAnalysis when present, otherwise a small local subset
// (period_estimate, robust_summary and the series steps that feed them). Results become plain sentences.
import type { CompileReport, ExperimentManifest, Sample } from '@together/protocol';
import { estimatePeriod, formatWithUncertainty, median, periodFromEvents, readDerived, robustSummary, sentence, thresholdEvents, validPoints } from './analysis';
import { convert, evaluate, runtimeAnalysis } from './integrations';
import { toTrial, type LabTrial, type ResultLine } from './notebook';

type Series = { t: number[]; v: number[]; unit: string };
const PASS_THROUGH = new Set(['window', 'moving_median', 'resample_uniform', 'quality_classify']);

export function channelFor(manifest: ExperimentManifest, report: CompileReport | null, ref: string): string | undefined {
  if (ref.startsWith('channel:')) { const cap = ref.slice(8); return report?.resolvedChannels[cap] ?? cap; }
  if (ref.startsWith('var:')) {
    const v = manifest.variables.find((x) => x.id === ref.slice(4));
    if (v?.source.kind === 'channel') return report?.resolvedChannels[v.source.capability] ?? v.source.capability;
  }
  return undefined;
}

/** The variable the scene and live plot show: first channel-backed variable. */
export function primaryVariable(manifest: ExperimentManifest) {
  return manifest.variables.find((v) => v.source.kind === 'channel');
}

function localAnalysis(manifest: ExperimentManifest, report: CompileReport | null, samples: Sample[], conditions: Record<string, number>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const events = new Map<string, number[]>();
  const series = new Map<string, Series>();
  const input = (ref: string | undefined): Series | undefined => {
    if (!ref) return undefined;
    if (ref.startsWith('node:')) return series.get(ref.slice(5));
    const ch = channelFor(manifest, report, ref);
    if (!ch) return undefined;
    const mine = samples.filter((s) => s.channelId === ch);
    return { ...validPoints(mine), unit: mine[0]?.unit ?? '' };
  };
  const order = report?.plan.length ? report.plan : manifest.analysis.map((n) => n.id);
  for (const id of order) {
    const node = manifest.analysis.find((n) => n.id === id);
    if (!node) continue;
    const first = input(Object.values(node.inputs)[0]);
    if (PASS_THROUGH.has(node.op) && first) series.set(node.id, first);
    else if (node.op === 'unit_convert' && first) {
      const to = String(node.params.to ?? node.params.unit ?? first.unit);
      const k = convert(1, first.unit, to);
      if (k !== undefined) series.set(node.id, { t: first.t, v: first.v.map((x) => x * k), unit: to });
    } else if (node.op === 'threshold_events' && first) {
      const p = node.params as { level?: number; direction?: string; hysteresis?: number };
      const ev = thresholdEvents(first.t, first.v, Number(p.level ?? median(first.v)), p.direction === 'rising' ? 'rising' : 'falling', Number(p.hysteresis ?? 0));
      events.set(node.id, ev);
      out[node.id] = { t: ev, unit: 's', count: ev.length };
    } else if (node.op === 'period_estimate') {
      const ref = Object.values(node.inputs)[0] ?? '';
      const ev = ref.startsWith('node:') ? events.get(ref.slice(5)) : undefined;
      const p = node.params as { eventsPerCycle?: number; minCycles?: number };
      if (ev) out[node.id] = periodFromEvents(ev, Number(p.eventsPerCycle ?? 1), Number(p.minCycles ?? 2));
      else if (first) out[node.id] = estimatePeriod(first.t, first.v);
    } else if (node.op === 'robust_summary' && first) out[node.id] = robustSummary(first.v, first.unit);
    else if (node.op === 'model_eval') {
      const x = Object.values(node.inputs).find((r) => r.startsWith('var:'))?.slice(4);
      const v = x && conditions[x] !== undefined ? modelAt(manifest, conditions[x]!) : undefined;
      if (v !== undefined) out[node.id] = { value: v, unit: comparisonSpec(manifest).model?.output.unit ?? '' };
    } else if (node.op === 'residual') {
      const m = readDerived(out[String(node.inputs.measured ?? '').slice(5)]);
      const t = readDerived(out[String(node.inputs.model ?? '').slice(5)]);
      if (m.ok && t.ok) out[node.id] = { value: m.value! - t.value!, uncertainty: m.uncertainty, unit: m.unit };
    }
  }
  return out;
}

/** Runtime outputs arrive wrapped ({nodeId, value, unit, refusal, scope}); local outputs are bare. */
export function unwrapDerived(x: unknown): { value: unknown; unit?: string; refusal?: string; scope?: string } {
  if (x && typeof x === 'object' && 'nodeId' in x && 'scope' in x) {
    const o = x as unknown as { value: unknown; unit?: string; refusal?: { message: string }; scope: string };
    return { value: o.value, unit: o.unit, refusal: o.refusal?.message, scope: o.scope };
  }
  return { value: x };
}

const isNonScalar = (x: unknown) => {
  if (!x || typeof x !== 'object') return false;
  const o = x as Record<string, unknown>;
  return Array.isArray(x) || Array.isArray(o.t) || Array.isArray(o.events) || o.kind === 'events' || o.kind === 'aggregate' || o.kind === 'power-fit' || o.kind === 'xy';
};

/** Event times (seconds, sample clock) from either the runtime Events shape or the local {t: []} shape. */
export function eventTimes(x: unknown): { times: number[]; level?: number } | undefined {
  const v = unwrapDerived(x).value as { t?: unknown; events?: { t: number }[]; level?: number } | undefined;
  if (!v || typeof v !== 'object') return undefined;
  if (Array.isArray(v.events)) return { times: v.events.map((e) => e.t).filter((t) => typeof t === 'number'), level: v.level };
  if (Array.isArray(v.t) && v.t.every((t) => typeof t === 'number')) return { times: v.t as number[] };
  return undefined;
}

/** Across-trial results (aggregates, fits) for the Compare view; runtime only. */
export function analyseAcross(manifest: ExperimentManifest, report: CompileReport | null, trials: LabTrial[]): string[] {
  const exec = runtimeAnalysis();
  const done = trials.filter((t) => t.state === 'completed' || t.state === 'interrupted');
  if (!exec || !report || !done.length) return [];
  const samples: Sample[] = [];
  const ts = done.map((t) => { const start = samples.length; samples.push(...t.samples); return { ...toTrial(t), sampleRange: [start, samples.length] as [number, number] }; });
  let derived: Record<string, unknown> = {};
  try { derived = (exec(manifest, report, samples, ts) as { derived?: Record<string, unknown> }).derived ?? {}; } catch { return []; }
  const lines: string[] = [];
  for (const node of manifest.analysis) {
    const d = unwrapDerived(derived[node.id]);
    if (d.scope !== 'across-trials') continue;
    const label = node.label ?? humanise(node.id);
    if (d.refusal) { lines.push(`${label}: ${d.refusal}`); continue; }
    const v = d.value as { kind?: string; exponent?: { value: number; uncertainty?: number }; prefactor?: { value: number; uncertainty?: number }; r2?: number; groups?: { mean: number; sem: number; n: number; conditions: Record<string, number> }[] } | null;
    if (v?.kind === 'power-fit' && v.exponent && v.prefactor) {
      lines.push(`${label}: b = ${formatWithUncertainty(v.exponent.value, v.exponent.uncertainty, '')}, a = ${formatWithUncertainty(v.prefactor.value, v.prefactor.uncertainty, '')}${v.r2 !== undefined ? `, R² = ${v.r2.toFixed(3)}` : ''}`);
    } else if (v?.kind === 'aggregate' && v.groups) {
      lines.push(`${label}: ${v.groups.map((g) => `${Object.values(g.conditions).join(', ')} → ${formatWithUncertainty(g.mean, g.n > 1 ? g.sem : undefined, d.unit ?? '')} (n = ${g.n})`).join('; ')}`);
    } else {
      const view = readDerived(d.value, d.unit);
      if (view.ok) lines.push(sentence(label, view));
    }
  }
  return lines;
}

export function analyseTrial(manifest: ExperimentManifest, report: CompileReport | null, trial: LabTrial): Pick<LabTrial, 'derived' | 'results' | 'analysisBy' | 'model'> {
  let derived: Record<string, unknown> = {};
  let analysisBy: LabTrial['analysisBy'] = 'lab';
  const exec = runtimeAnalysis();
  if (exec && report) {
    try {
      const r = exec(manifest, report, trial.samples, [toTrial(trial)]) as { derived?: Record<string, unknown> };
      derived = r.derived ?? (r as Record<string, unknown>);
      analysisBy = 'runtime';
    } catch { derived = localAnalysis(manifest, report, trial.samples, trial.conditions); }
  } else derived = localAnalysis(manifest, report, trial.samples, trial.conditions);

  // One honest line per failure chain: a failed step reports the first upstream reason, and intermediate
  // steps (event detection, model value, residual) stay out of the result list.
  const results: ResultLine[] = [];
  const failed = new Map<string, string>();
  for (const node of manifest.analysis) {
    if (!(node.id in derived)) continue;
    const d = unwrapDerived(derived[node.id]);
    if (d.scope === 'across-trials') continue;
    const label = node.label ?? humanise(node.id);
    const quiet = QUIET_OPS.has(node.op);
    const upstream = Object.values(node.inputs).map((r) => (r.startsWith('node:') ? r.slice(5) : '')).find((id) => failed.has(id));
    const view = d.refusal || d.value == null || isNonScalar(d.value) ? undefined : readDerived(d.value, d.unit);
    if (!d.refusal && d.value != null && isNonScalar(d.value)) continue;
    if (view?.ok) {
      if (!quiet) results.push({ nodeId: node.id, label, text: sentence(label, view), ok: true, value: view.value, uncertainty: view.uncertainty, unit: view.unit });
      continue;
    }
    const reason = (upstream ? failed.get(upstream) : undefined) ?? d.refusal ?? view?.reason ?? 'not enough data.';
    failed.set(node.id, reason);
    if (!quiet) results.push({ nodeId: node.id, label, text: `${label}: ${reason}`, ok: false });
  }
  return { derived, results, analysisBy, model: modelComparison(manifest, trial.conditions, results) };
}

const QUIET_OPS = new Set(['threshold_events', 'zero_crossings', 'peak_detect', 'model_eval', 'residual', 'quality_classify']);

export function humanise(id: string) { const s = id.replace(/_/g, ' '); return s[0]!.toUpperCase() + s.slice(1); }

/** Scatter plot that compares trials (x = condition variable, y = derived node, overlay = model). */
export function comparisonSpec(manifest: ExperimentManifest) {
  const plot = manifest.visualization.plots.find((p) => p.kind === 'scatter');
  const xVar = plot?.x.startsWith('var:') ? plot.x.slice(4) : manifest.acquisition.trials.conditions[0]?.variable;
  const yNode = plot?.y.find((y) => y.startsWith('node:'))?.slice(5);
  const modelId = (plot?.overlays.find((o) => o.startsWith('model:')) ?? '').slice(6) || manifest.models[0]?.id;
  const model = manifest.models.find((m) => m.id === modelId);
  const variable = manifest.variables.find((v) => v.id === xVar);
  return { plot, xVar, yNode, model, variable };
}

/** Model prediction for a condition value given in the variable's own unit. */
export function modelAt(manifest: ExperimentManifest, x: number): number | undefined {
  const { model, xVar, variable } = comparisonSpec(manifest);
  if (!model || !xVar || !variable) return undefined;
  const symbols: Record<string, number> = {};
  for (const [name, sym] of Object.entries(model.symbols)) {
    if (sym.from === `var:${xVar}` || (!sym.from && sym.value === undefined && name === xVar)) {
      const v = convert(x, variable.unit, sym.unit);
      if (v === undefined) return undefined;
      symbols[name] = v;
    } else if (sym.value !== undefined) symbols[name] = sym.value;
  }
  return evaluate(model.expression, symbols);
}

function modelComparison(manifest: ExperimentManifest, conditions: Record<string, number>, results: ResultLine[]): LabTrial['model'] {
  const { model, xVar, yNode } = comparisonSpec(manifest);
  if (!model || !xVar || conditions[xVar] === undefined) return undefined;
  const theory = modelAt(manifest, conditions[xVar]!);
  if (theory === undefined) return undefined;
  const measured = results.find((r) => r.nodeId === yNode) ?? results.find((r) => r.ok);
  let verdict = '';
  if (measured?.ok && measured.value !== undefined) {
    const m = convert(measured.value, measured.unit ?? model.output.unit, model.output.unit) ?? measured.value;
    const diff = m - theory;
    const pct = Math.abs(diff / theory) * 100;
    const u = measured.uncertainty ?? 0;
    verdict = Math.abs(diff) <= 2 * u
      ? `Agrees with theory within the uncertainty (${pct.toFixed(1)} % apart).`
      : `Differs from theory by ${pct.toFixed(1)} %, more than the uncertainty explains.`;
  }
  return { label: model.label, value: theory, unit: model.output.unit, verdict };
}

/**
 * Event times for the live view, from the manifest's own event-detection step applied to the live window
 * (derived from measured data; used for the scene's pass marks before a trial is analysed).
 */
export function liveEvents(manifest: ExperimentManifest, samples: Sample[]): { times: number[]; perCycle: number } | undefined {
  const node = manifest.analysis.find((n) => n.op === 'threshold_events');
  if (!node) return undefined;
  const { t, v } = validPoints(samples);
  if (v.length < 3) return { times: [], perCycle: 1 };
  const p = node.params as { level?: number; direction?: string; hysteresis?: number };
  const consumer = manifest.analysis.find((n) => n.op === 'period_estimate' && Object.values(n.inputs).includes(`node:${node.id}`));
  const perCycle = Number((consumer?.params as { eventsPerCycle?: number } | undefined)?.eventsPerCycle ?? 1);
  return { times: thresholdEvents(t, v, Number(p.level ?? median(v)), p.direction === 'rising' ? 'rising' : 'falling', Number(p.hysteresis ?? 0)), perCycle };
}
