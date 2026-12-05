import type { AnalysisNode, CompileReport, EvidenceClass, ExperimentManifest, GridValue, QualityFlag, Sample, Trial } from '@together/protocol';
import { OPERATORS, runOperator } from '@together/operators';

/** Structural mirror of the operator result (kept local so the runtime only depends on `runOperator`). */
interface OpResult {
  output: unknown;
  warnings: string[];
  refusal?: { code: string; message: string };
  unit?: string;
}

export interface DerivedOutput {
  nodeId: string;
  op: string;
  evidence: EvidenceClass;
  /** Output for the focus trial (per-trial nodes) or across trials (aggregate nodes); null when refused. */
  value: unknown;
  unit?: string;
  /** Per-trial outputs, keyed by trial id (per-trial nodes only). */
  byTrial?: Record<string, unknown>;
  scope: 'trial' | 'across-trials';
  warnings: string[];
  refusal?: { code: string; message: string };
}

export interface AnalysisResult {
  derived: Record<string, DerivedOutput>;
  evidence: Record<string, EvidenceClass>;
  warnings: string[];
  /** Trials whose samples entered the analysis, in order. */
  trialsUsed: string[];
  focusTrialId?: string;
}

export interface ExecuteOptions {
  /** Trial whose per-trial outputs fill `value` (default: last trial used). */
  focusTrialId?: string;
}

/** Ops whose output is the same measurement, only re-expressed or cropped. */
const PASSTHROUGH = new Set(['unit_convert', 'window', 'grid_select_zone']);
const NOT_DATA: QualityFlag[] = ['duplicate', 'clock-regression'];
const UNUSABLE: QualityFlag[] = ['invalid', 'out-of-range', 'stale'];

type Ref = { kind: 'channel' | 'var' | 'node' | 'model'; id: string };

/** True when the operator's input only takes a trial set (one value per trial), e.g. trial_aggregate.trials. */
function expectsTrialSet(op: string, input: string): boolean {
  const spec = OPERATORS[op]?.inputs.find((i) => i.name === input);
  return !!spec && spec.shapes.includes('trials') && !spec.shapes.some((s) => s === 'series' || s === 'scalar');
}

function parseRef(ref: string): Ref | undefined {
  const m = /^(channel|var|node|model):(.+)$/.exec(ref);
  return m ? { kind: m[1] as Ref['kind'], id: m[2]! } : undefined;
}

interface Scope {
  id: string;
  trial?: Trial;
  samples: Sample[];
}

/** Build a Series (scalar channels) or GridFrames (grid channels) from one trial's samples. */
function channelValue(samples: Sample[], channelId: string, warn: (w: string) => void): unknown {
  const rows = samples.filter((s) => s.channelId === channelId && !s.quality.some((q) => NOT_DATA.includes(q)));
  if (!rows.length) return undefined;
  const first = rows[0]!;
  if (typeof first.value === 'object' && first.value !== null && 'rows' in first.value) {
    const t: number[] = [];
    const frames: GridValue[] = [];
    for (const s of rows) {
      if (typeof s.value === 'object' && s.value !== null && 'rows' in s.value) {
        t.push(s.t);
        frames.push(s.value);
      }
    }
    return { t, frames, unit: first.unit };
  }
  const t: number[] = [];
  const v: number[] = [];
  const quality: QualityFlag[][] = [];
  let dropped = 0;
  let gap = false;
  for (const s of rows) {
    if (typeof s.value !== 'number' || s.quality.some((q) => UNUSABLE.includes(q))) {
      dropped++;
      gap = true;
      continue;
    }
    t.push(s.t);
    v.push(s.value);
    const q = s.quality.filter((x) => x !== 'ok');
    if (gap && !q.includes('gap-before')) q.push('gap-before');
    quality.push(q.length ? q : ['ok']);
    gap = false;
  }
  if (dropped) warn(`${dropped} invalid or out-of-range ${channelId} sample(s) left out; following samples are marked gap-before.`);
  return { t, v, unit: first.unit, quality };
}

/**
 * Run the experiment's analysis graph in the compiler's plan order.
 * Nodes run once per included trial; `trial_aggregate` and everything downstream of it run once
 * across trials, receiving per-trial scalars as a TrialSet. Interrupted trials are included with a
 * warning under `missingData: flag`, and left out under `flag-and-exclude`. Excluded trials never enter.
 */
export function executeAnalysis(
  manifest: ExperimentManifest,
  report: CompileReport,
  samples: readonly Sample[],
  trials: readonly Trial[],
  opts: ExecuteOptions = {},
): AnalysisResult {
  const warnings: string[] = [];
  const nodes = new Map(manifest.analysis.map((n) => [n.id, n]));
  const variables = new Map(manifest.variables.map((v) => [v.id, v]));
  const models = new Map(manifest.models.map((m) => [m.id, m]));

  let order = report.plan.filter((id) => nodes.has(id));
  if (!order.length && manifest.analysis.length) {
    warnings.push('Compile report has no plan; analysis not run.');
    order = [];
  }

  // Scopes: one per usable trial, or the whole recording when there are no trials.
  const scopes: Scope[] = [];
  if (!trials.length) scopes.push({ id: 'all', samples: [...samples] });
  for (const t of trials) {
    if (t.state === 'excluded' || t.state === 'recording') continue;
    if (t.state === 'interrupted') {
      if (manifest.acquisition.missingData === 'flag-and-exclude') {
        warnings.push(`Trial ${t.index} was interrupted and is excluded (missingData: flag-and-exclude).`);
        continue;
      }
      warnings.push(`Trial ${t.index} was interrupted; its partial data is included and flagged.`);
    }
    const range = t.sampleRange ?? [0, 0];
    scopes.push({ id: t.id, trial: t, samples: samples.slice(range[0], range[1]) });
  }
  const focusId = opts.focusTrialId && scopes.some((s) => s.id === opts.focusTrialId) ? opts.focusTrialId : scopes[scopes.length - 1]?.id;

  // Classify nodes: across-trials if an input takes a trial set, or downstream of such a node.
  const across = new Set<string>();
  for (const id of order) {
    const n = nodes.get(id)!;
    const isAcross = Object.entries(n.inputs).some(([name, r]) => {
      const p = parseRef(r);
      return (p?.kind === 'node' && across.has(p.id)) || expectsTrialSet(n.op, name);
    });
    if (isAcross) across.add(id);
  }

  /** Condition values of a trial; conditions entered by hand may live in the trial's manual entries. */
  const conditionsOf = (trial: Trial | undefined): Record<string, number> => {
    const out: Record<string, number> = { ...(trial?.conditions ?? {}) };
    for (const c of manifest.acquisition.trials.conditions) {
      const m = trial?.manual[c.variable];
      if (out[c.variable] === undefined && m) out[c.variable] = m.value;
    }
    return out;
  };

  // Evidence classes.
  const evidence: Record<string, EvidenceClass> = {};
  const refEvidence = (r: Ref): EvidenceClass => {
    if (r.kind === 'model') return 'predicted';
    if (r.kind === 'node') return evidence[r.id] ?? 'derived';
    if (r.kind === 'var') {
      const v = variables.get(r.id);
      if (v?.source.kind === 'model') return 'predicted';
      if (v?.source.kind === 'derived') return evidence[v.source.node] ?? 'derived';
    }
    return 'measured';
  };
  for (const id of order) {
    const n = nodes.get(id)!;
    const ins = Object.values(n.inputs).map(parseRef).filter((x): x is Ref => !!x).map(refEvidence);
    if (n.op === 'model_eval') evidence[id] = 'predicted';
    else if (n.op === 'residual') evidence[id] = 'derived';
    else if (ins.includes('predicted')) evidence[id] = 'predicted';
    else if (PASSTHROUGH.has(n.op) && ins.length > 0 && ins.every((e) => e === 'measured')) evidence[id] = 'measured';
    else evidence[id] = 'derived';
  }

  const perTrial = new Map<string, Map<string, OpResult>>(); // nodeId -> scopeId -> result
  const acrossResults = new Map<string, OpResult>();
  const derived: Record<string, DerivedOutput> = {};

  const refusal = (code: string, message: string): OpResult => ({ output: null, warnings: [], refusal: { code, message } });

  const resolveInTrial = (ref: Ref, scope: Scope, warn: (w: string) => void): unknown => {
    switch (ref.kind) {
      case 'channel': {
        const ch = report.resolvedChannels[ref.id] ?? ref.id;
        return channelValue(scope.samples, ch, warn);
      }
      case 'node': {
        const r = perTrial.get(ref.id)?.get(scope.id);
        return r?.output ?? undefined;
      }
      case 'model':
        return models.get(ref.id);
      case 'var': {
        const v = variables.get(ref.id);
        if (!v) return undefined;
        switch (v.source.kind) {
          case 'condition':
          case 'manual': {
            const m = scope.trial?.manual[ref.id];
            if (m) return { value: m.value, unit: m.unit };
            const x = scope.trial?.conditions[ref.id];
            return x === undefined ? undefined : { value: x, unit: v.unit };
          }
          case 'derived':
            return perTrial.get(v.source.node)?.get(scope.id)?.output ?? undefined;
          case 'channel':
            return channelValue(scope.samples, report.resolvedChannels[v.source.capability] ?? v.source.capability, warn);
          case 'model':
            return models.get(v.source.model);
        }
      }
    }
    return undefined;
  };

  /** Per-trial values (scalar outputs, conditions or manual entries) as a TrialSet. */
  const trialSet = (ref: Ref): unknown => {
    const items: { id: string; conditions: Record<string, number>; value: number; uncertainty?: number; state?: Trial['state'] }[] = [];
    let unit: string | undefined;
    for (const scope of scopes) {
      const val = resolveInTrial(ref, scope, () => {}) as { value?: unknown; unit?: unknown; uncertainty?: unknown; kind?: unknown } | undefined;
      // A summary has several statistics and none is "the" value; picking one silently would change the
      // science. The manifest must say which one it means (summary_stat).
      if (val && val.kind === 'summary') return new SummaryInput();
      if (!val || typeof val.value !== 'number' || !Number.isFinite(val.value)) continue;
      unit ??= typeof val.unit === 'string' ? val.unit : undefined;
      items.push({
        id: scope.id, conditions: conditionsOf(scope.trial), value: val.value,
        ...(typeof val.uncertainty === 'number' ? { uncertainty: val.uncertainty } : {}),
        ...(scope.trial ? { state: scope.trial.state } : {}),
      });
    }
    if (!items.length || unit === undefined) return undefined;
    const conditionUnits: Record<string, string> = {};
    for (const c of manifest.acquisition.trials.conditions) {
      const v = variables.get(c.variable);
      if (v) conditionUnits[c.variable] = v.unit;
    }
    return { unit, conditionUnits, trials: items };
  };

  /** model_eval takes its ModelSpec in params.model: accept a model id there, or a `model:<id>` input. */
  const paramsFor = (node: AnalysisNode, inputs: Record<string, unknown>): Record<string, unknown> => {
    const params: Record<string, unknown> = { ...(node.params ?? {}) };
    if (node.op !== 'model_eval') return params;
    if (typeof params.model === 'string') params.model = models.get(params.model) ?? params.model;
    for (const [name, raw] of Object.entries(node.inputs)) {
      const ref = parseRef(raw);
      if (ref?.kind !== 'model') continue;
      params.model ??= models.get(ref.id);
      delete inputs[name];
    }
    return params;
  };

  const call = (node: AnalysisNode, inputs: Record<string, unknown>): OpResult => {
    try {
      const params = paramsFor(node, inputs);
      const r = runOperator(node.op, inputs as never, params) as unknown as OpResult;
      return { output: r.output ?? null, warnings: [...(r.warnings ?? [])], ...(r.refusal ? { refusal: r.refusal } : {}), ...(r.unit ? { unit: r.unit } : {}) };
    } catch (e) {
      return refusal('INTERNAL', e instanceof Error ? e.message : String(e));
    }
  };

  for (const id of order) {
    const node = nodes.get(id)!;
    const refs = Object.entries(node.inputs).map(([name, raw]) => [name, raw, parseRef(raw)] as const);
    const bad = refs.find(([, , r]) => !r);
    if (across.has(id)) {
      let result: OpResult;
      if (bad) result = refusal('MISSING_INPUT', `Input "${bad[0]}" has an unreadable reference "${bad[1]}".`);
      else {
        const inputs: Record<string, unknown> = {};
        let missing: string | undefined;
        let summaryInput: string | undefined;
        for (const [name, , ref] of refs) {
          let v: unknown;
          if (ref!.kind === 'node' && across.has(ref!.id)) v = acrossResults.get(ref!.id)?.output ?? undefined;
          else if (ref!.kind === 'model') v = models.get(ref!.id);
          else v = trialSet(ref!);
          if (v instanceof SummaryInput) summaryInput ??= name;
          else if (v === undefined) missing ??= name;
          else inputs[name] = v;
        }
        result = summaryInput
          ? refusal('SUMMARY_NOT_SCALAR', `Input "${summaryInput}" gets a summary for each trial (mean, sd, n and more), not one value. Add a summary_stat step that picks the statistic to compare across trials.`)
          : missing ? refusal('MISSING_INPUT', `No value for input "${missing}".`) : call(node, inputs);
      }
      acrossResults.set(id, result);
      derived[id] = {
        nodeId: id, op: node.op, evidence: evidence[id]!, value: result.output, scope: 'across-trials', warnings: result.warnings,
        ...(result.unit ? { unit: result.unit } : {}), ...(result.refusal ? { refusal: result.refusal } : {}),
      };
      continue;
    }

    const byScope = new Map<string, OpResult>();
    const nodeWarnings = new Set<string>();
    for (const scope of scopes) {
      const warn = (w: string) => nodeWarnings.add(scope.trial ? `Trial ${scope.trial.index}: ${w}` : w);
      let result: OpResult;
      if (bad) result = refusal('MISSING_INPUT', `Input "${bad[0]}" has an unreadable reference "${bad[1]}".`);
      else {
        const inputs: Record<string, unknown> = {};
        let missing: string | undefined;
        for (const [name, , ref] of refs) {
          const v = resolveInTrial(ref!, scope, warn);
          if (v === undefined) missing ??= name;
          else inputs[name] = v;
        }
        result = missing ? refusal('MISSING_INPUT', `No value for input "${missing}".`) : call(node, inputs);
      }
      for (const w of result.warnings) warn(w);
      byScope.set(scope.id, result);
    }
    perTrial.set(id, byScope);
    const focus = focusId ? byScope.get(focusId) : undefined;
    const byTrial: Record<string, unknown> = {};
    for (const [sid, r] of byScope) byTrial[sid] = r.output;
    derived[id] = {
      nodeId: id, op: node.op, evidence: evidence[id]!, value: focus?.output ?? null, byTrial, scope: 'trial',
      warnings: [...nodeWarnings],
      ...(focus?.unit ? { unit: focus.unit } : {}), ...(focus?.refusal ? { refusal: focus.refusal } : {}),
    };
  }

  return { derived, evidence, warnings, trialsUsed: scopes.filter((s) => s.trial).map((s) => s.id), ...(focusId ? { focusTrialId: focusId } : {}) };
}

/** Marker: a trial-set input whose per-trial values are summaries, which are refused (see trialSet). */
class SummaryInput {}
