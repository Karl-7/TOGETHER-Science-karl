import type { EvidenceClass, GridValue, QualityFlag, SceneBinding } from '@together/protocol';
import type { Transform } from './math';
import type {
  BindableTarget, BindingIssue, GapReason, NodeData, NodeState, ParamValue, ResolveOptions, SceneNodeDef,
  SceneState, SceneTemplate, SceneValues, SourceTrack, TargetState, TimedValue,
} from './types';
import { tryConvert } from './units';
import { validateBindings } from './validate';

export const DEFAULT_RESOLVE_OPTIONS: Required<ResolveOptions> = {
  staleAfterS: 0.5,
  interpolateForDisplay: false,
  maxInterpolationSpanS: 0.25,
  traceWindowS: 10,
};

/** Sample qualities that make a value unusable: it is shown as a gap. */
const BAD_QUALITY: QualityFlag[] = ['invalid', 'out-of-range', 'saturated', 'stale', 'clock-regression'];

const isGrid = (v: unknown): v is GridValue =>
  typeof v === 'object' && v !== null && 'rows' in v && 'cols' in v && Array.isArray((v as GridValue).values);

const usable = (s: TimedValue): boolean =>
  s.value !== null && !(s.quality ?? []).some((q) => BAD_QUALITY.includes(q)) && (typeof s.value !== 'number' || Number.isFinite(s.value));

/** Index of the last sample with t <= time, or -1. Samples must be sorted by t. */
export function lastIndexAtOrBefore(samples: TimedValue[], time: number): number {
  let lo = 0;
  let hi = samples.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid]!.t <= time) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

function convertGrid(g: GridValue, from: string, to: string): GridValue | null {
  const f = tryConvert(1, from, to);
  if (f === null) return null;
  if (from === to) return { rows: g.rows, cols: g.cols, values: [...g.values] };
  const values: Array<number | null> = [];
  for (const v of g.values) {
    if (v === null) values.push(null);
    else {
      const c = tryConvert(v, from, to);
      if (c === null) return null;
      values.push(c);
    }
  }
  return { rows: g.rows, cols: g.cols, values };
}

function baseTarget(target: BindableTarget, binding?: SceneBinding, issues: BindingIssue[] = []): TargetState {
  return {
    id: target.id,
    status: binding ? 'ok' : 'unbound',
    ...(binding ? { binding, evidence: binding.evidence } : {}),
    unit: target.unit,
    interpolated: false,
    quality: [],
    issues,
  };
}

const gapTarget = (base: TargetState, reason: GapReason, extra: Partial<TargetState> = {}): TargetState => ({
  ...base,
  ...extra,
  status: 'gap',
  reason,
});

/** Sample one bound source at time t. Missing, stale or invalid data becomes a gap, never a held value. */
export function sampleTarget(
  target: BindableTarget,
  binding: SceneBinding,
  track: SourceTrack | undefined,
  t: number,
  options: Required<ResolveOptions>,
): TargetState {
  const base = baseTarget(target, binding);
  if (!track) return gapTarget(base, 'no-source');

  if (track.kind === 'function') {
    if (binding.evidence !== 'predicted' && binding.evidence !== 'illustrative') return gapTarget(base, 'function-source-not-allowed');
    if (target.shape === 'grid') return gapTarget(base, 'wrong-shape');
    if (target.shape === 'series') {
      const series: Array<{ t: number; v: number | null }> = [];
      const step = 0.05;
      const n = Math.max(1, Math.round(options.traceWindowS / step));
      for (let i = n; i >= 0; i--) {
        const ti = t - i * step;
        const raw = track.evaluate(ti);
        series.push({ t: ti, v: raw === null || !Number.isFinite(raw) ? null : tryConvert(raw, track.unit, target.unit) });
      }
      return { ...base, series, sampleT: t, ageS: 0 };
    }
    const raw = track.evaluate(t);
    if (raw === null || !Number.isFinite(raw)) return gapTarget(base, 'invalid');
    const value = tryConvert(raw, track.unit, target.unit);
    if (value === null) return gapTarget(base, 'unit-error');
    return { ...base, value, sampleT: t, ageS: 0 };
  }

  const stale = target.persistent ? Infinity : (track.staleAfterS ?? options.staleAfterS);
  const samples = track.samples;

  if (target.shape === 'series') {
    const series: Array<{ t: number; v: number | null; gap?: true }> = [];
    const end = lastIndexAtOrBefore(samples, t);
    let prev: TimedValue | undefined;
    for (let i = 0; i <= end; i++) {
      const s = samples[i]!;
      if (s.t < t - options.traceWindowS) continue;
      if (prev && (s.t - prev.t > stale || (s.quality ?? []).includes('gap-before'))) {
        series.push({ t: (prev.t + s.t) / 2, v: null, gap: true });
      }
      const v = usable(s) && typeof s.value === 'number' ? tryConvert(s.value, track.unit, target.unit) : null;
      series.push({ t: s.t, v });
      prev = s;
    }
    if (prev && t - prev.t > stale) series.push({ t, v: null, gap: true });
    if (!series.some((p) => p.v !== null)) return gapTarget(base, end < 0 ? 'missing' : 'stale', { series });
    return { ...base, series, ...(prev ? { sampleT: prev.t, ageS: t - prev.t } : {}) };
  }

  const i = lastIndexAtOrBefore(samples, t);
  if (i < 0) return gapTarget(base, 'missing');
  const s = samples[i]!;
  const ageS = t - s.t;
  const quality = [...(s.quality ?? [])];
  const timing = { sampleT: s.t, ageS, quality };
  if (!usable(s)) return gapTarget(base, 'invalid', timing);

  const wantGrid = target.shape === 'grid';
  if (wantGrid !== isGrid(s.value) || (!wantGrid && typeof s.value !== 'number')) return gapTarget(base, 'wrong-shape', timing);

  // Display interpolation: only between two valid scalar samples bracketing t, never past the last one.
  const next = samples[i + 1];
  if (
    options.interpolateForDisplay && !wantGrid && ageS > 0 && next && usable(next) && typeof next.value === 'number' &&
    next.t - s.t <= options.maxInterpolationSpanS && !(next.quality ?? []).includes('gap-before')
  ) {
    const a = s.value as number;
    const f = (t - s.t) / (next.t - s.t);
    const value = tryConvert(a + (next.value - a) * f, track.unit, target.unit);
    if (value === null) return gapTarget(base, 'unit-error', timing);
    const q = [...new Set<QualityFlag>([...quality, ...(next.quality ?? []), 'interpolated-for-display'])].filter((x) => x !== 'ok');
    return { ...base, value, sampleT: s.t, ageS, interpolated: true, quality: q };
  }

  if (ageS > stale) return gapTarget(base, 'stale', timing);

  const value = wantGrid ? convertGrid(s.value as GridValue, track.unit, target.unit) : tryConvert(s.value as number, track.unit, target.unit);
  if (value === null) return gapTarget(base, 'unit-error', timing);
  return { ...base, value, ...timing, interpolated: quality.includes('interpolated-for-display') };
}

// ---------------------------------------------------------------------------------------------
// Node state helpers (used by template resolvers)
// ---------------------------------------------------------------------------------------------

export function staticNode(def: SceneNodeDef): NodeState {
  return {
    id: def.id, kind: def.kind, status: 'static', visible: true, valid: true,
    transform: structuredCloneTransform(def.rest), evidence: def.evidence, interpolated: false, quality: [], params: { ...def.params },
    ...(def.data ? { data: def.data } : {}),
  };
}

export function unboundNode(def: SceneNodeDef): NodeState {
  return {
    id: def.id, kind: def.kind, status: 'unbound', visible: false, valid: false,
    transform: null, evidence: def.evidence, interpolated: false, quality: [], params: { ...def.params },
  };
}

export function gapNode(def: SceneNodeDef, reason: GapReason, evidence: EvidenceClass = def.evidence, status: 'gap' | 'invalid' = 'gap'): NodeState {
  return { ...unboundNode(def), status, evidence, reason };
}

export function placedNode(
  def: SceneNodeDef,
  transform: Transform,
  evidence: EvidenceClass,
  extra: { interpolated?: boolean; quality?: QualityFlag[]; params?: Record<string, ParamValue>; data?: NodeData } = {},
): NodeState {
  return {
    id: def.id, kind: def.kind, status: 'ok', visible: true, valid: true, transform, evidence,
    interpolated: extra.interpolated ?? false, quality: extra.quality ?? [],
    params: { ...def.params, ...(extra.params ?? {}) },
    ...(extra.data ? { data: extra.data } : {}),
  };
}

function structuredCloneTransform(t: Transform): Transform {
  return { position: [...t.position], rotation: [...t.rotation], scale: [...t.scale] };
}

/** The state of a node that depends on several targets: first non-ok target decides. */
export function blockingReason(...targets: Array<TargetState | undefined>): GapReason | 'unbound' | null {
  for (const t of targets) {
    if (!t || t.status === 'unbound' || t.status === 'invalid-binding') return 'unbound';
    if (t.status === 'gap') return t.reason ?? 'missing';
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// resolveFrame
// ---------------------------------------------------------------------------------------------

function latestTime(values: SceneValues): number {
  let t = 0;
  for (const tr of Object.values(values)) {
    if (tr.kind === 'series') {
      const last = tr.samples[tr.samples.length - 1];
      if (last && last.t > t) t = last.t;
    }
  }
  return t;
}

/**
 * Resolve a template, its bindings and source values at time t into plain scene state.
 * Pure: same inputs give the same output. t defaults to the latest sample time across sources.
 */
export function resolveFrame(
  template: SceneTemplate,
  bindings: SceneBinding[],
  values: SceneValues,
  t?: number,
  options: ResolveOptions = {},
): SceneState {
  const opts: Required<ResolveOptions> = { ...DEFAULT_RESOLVE_OPTIONS, ...options };
  const time = t ?? latestTime(values);
  const validations = validateBindings(template, bindings);
  const issues = validations.flatMap((v) => v.issues);

  const targets: Record<string, TargetState> = {};
  for (const target of template.targets) {
    const mine = validations.map((v, i) => ({ v, b: bindings[i]! })).filter((x) => x.v.targetId === target.id);
    const good = mine.find((x) => x.v.ok);
    if (good) targets[target.id] = sampleTarget(target, good.b, values[good.b.source], time, opts);
    else if (mine.length > 0) {
      const first = mine[0]!;
      targets[target.id] = { ...baseTarget(target, first.b, first.v.issues), status: 'invalid-binding' };
    } else targets[target.id] = baseTarget(target);
  }

  const dynamic = template.resolve({ template, t: time, targets, options: opts });
  const nodes: Record<string, NodeState> = {};
  for (const def of template.nodes) {
    nodes[def.id] = def.dynamic ? (dynamic[def.id] ?? unboundNode(def)) : staticNode(def);
  }
  return { templateId: template.id, t: time, nodes, targets, issues };
}
