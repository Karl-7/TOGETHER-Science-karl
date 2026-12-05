/**
 * compile(manifest, { station, registry }) -> CompileReport.
 *
 * Checks an experiment against a real instrument: which channels satisfy each requirement, whether every
 * variable can actually be observed, whether the analysis graph is well typed in units and shapes, whether
 * the sampling is fast enough, and what a teacher must do before running it.
 */
import type {
  CompileReport, CompilerDiagnostic, ExperimentManifest, ModuleDescriptor, QuantityKind, Readiness, Remedy, StationProfile,
} from '@together/protocol';
import { CompileContext, describeChannel, parseRef, type ValueInfo } from './context';
import { KIND_UNIT, convertValue, convertible, dimEqLoose, formatDim, isAffineUnit, kindAccepts, knownUnit, unitDim } from './dims';
import { checkExpressionDimensions, expressionSymbols, FUNCTIONS, parseExpression } from './expression';
import { hashManifest } from './hash';
import { closestOperator, getOperator, isKindRule, levenshtein, shapeAccepts } from './ops';
import { REPAIRS } from './repairs';
import * as scenePkg from '@together/scene';

interface SceneTarget { id: string; aliases: string[]; label: string; quantity: string; unit: string; frame?: string | null; allowedEvidence?: string[] }
interface SceneIssue { severity: 'error' | 'warning'; code: string; message: string }
interface SceneTemplateLike { id: string; targets: SceneTarget[] }
const sceneApi = scenePkg as unknown as {
  getTemplate?: (id: string) => SceneTemplateLike | undefined;
  validateBindings?: (t: SceneTemplateLike, b: unknown[], ctx: { variables?: unknown[] }) => { ok: boolean; issues: SceneIssue[] }[];
  allowedEvidenceForSource?: (source: string, ctx: { variables?: unknown[] }) => string[] | null;
};
function sceneTarget(scene: string, target: string): SceneTarget | undefined {
  try {
    return sceneApi.getTemplate?.(scene)?.targets.find((t) => t.id === target || t.aliases.includes(target));
  } catch {
    return undefined;
  }
}

export const COMPILER_VERSION = '0.1.0';
export const SCENE_IDS = ['tof-lattice', 'pendulum', 'linear-track', 'sensor-bench'];

export interface CompileOptions {
  station?: StationProfile;
  registry: ModuleDescriptor[];
  /** Clock for `compiledAt` (tests). */
  now?: () => Date;
}

/** Stated values a teacher may choose for an open symbol. */
const KNOWN_VALUES: Partial<Record<QuantityKind, { value: number; unit: string; note: string }>> = {
  acceleration: { value: 9.82, unit: 'm/s^2', note: 'g in Sweden, 9.82 m/s^2' },
};

/** Own-property lookup for records keyed by manifest strings (never Object.prototype names). */
const own = <T>(rec: Record<string, T>, key: string): T | undefined => (Object.prototype.hasOwnProperty.call(rec, key) ? rec[key] : undefined);
/** A record that cannot inherit: "constructor" or "__proto__" keys behave like any other name. */
const dict = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;

const MANUAL_INSTRUMENT: Record<string, string> = {
  length: 'ruler', time: 'stopwatch', temperature: 'thermometer', mass: 'balance', angle: 'protractor',
};

export function compile(manifest: ExperimentManifest, opts: CompileOptions): CompileReport {
  const ctx = new CompileContext(manifest, opts.station, opts.registry ?? []);
  const flags = { alternative: false };

  checkDuplicates(ctx);
  resolveCapabilities(ctx, flags);
  checkStationChannels(ctx);
  checkConditions(ctx);
  const plan = planAnalysis(ctx);
  typeNodes(ctx, plan);
  checkVariables(ctx);
  checkModels(ctx);
  const traces = manifest.variables.map((v) => ctx.trace(v.id));
  checkObservability(ctx);
  checkVisualization(ctx);
  checkSafety(ctx);
  for (const rule of REPAIRS) {
    try {
      for (const d of rule.check(ctx)) ctx.diagnostics.push(d);
    } catch (e) {
      ctx.add('warning', 'COMPILER_INTERNAL', '', `The ${rule.id} check could not run: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const diagnostics = dedupe(ctx.diagnostics);
  return {
    manifestHash: hashManifest(manifest),
    stationConfigurationHash: opts.station?.configurationHash,
    readiness: readinessOf(diagnostics, opts.station, flags.alternative),
    diagnostics,
    traces,
    resolvedChannels: { ...ctx.resolved },
    plan,
    compiledAt: (opts.now?.() ?? new Date()).toISOString(),
    compilerVersion: COMPILER_VERSION,
  };
}

/** Diagnostics that depend only on the station being connected (the experiment itself is sound). */
const MISSING_MODULE_CODES = new Set(['CAPABILITY_MISSING']);

export function readinessOf(diags: CompilerDiagnostic[], station: StationProfile | undefined, alternative: boolean): Readiness {
  const errors = diags.filter((d) => d.severity === 'error');
  if (errors.some((d) => !MISSING_MODULE_CODES.has(d.code))) return 'invalid';
  if (errors.length) return 'missing-module';
  if (!station || station.transport === 'synthetic' || station.transport === 'recorded') return 'rehearsal-only';
  if (diags.some((d) => d.code === 'CALIBRATION_REQUIRED')) return 'needs-calibration';
  if (alternative) return 'compatible-alternative';
  return 'ready';
}

function dedupe(diags: CompilerDiagnostic[]): CompilerDiagnostic[] {
  const seen = new Set<string>();
  const order = { error: 0, warning: 1, 'pending-test': 2, suggestion: 3 } as const;
  return diags
    .filter((d) => {
      const k = `${d.code}|${d.path}|${d.message}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((d, i) => ({ d, i }))
    .sort((a, b) => order[a.d.severity] - order[b.d.severity] || a.i - b.i)
    .map((x) => x.d);
}

// ---------------------------------------------------------------------------------------------

function checkDuplicates(ctx: CompileContext) {
  const m = ctx.manifest;
  const groups: [string, { id: string }[]][] = [
    ['variables', m.variables], ['analysis', m.analysis], ['models', m.models], ['apparatus/requires', m.apparatus.requires],
    ['visualization/plots', m.visualization.plots],
  ];
  for (const [where, list] of groups) {
    const seen = new Set<string>();
    list.forEach((x, i) => {
      if (seen.has(x.id)) ctx.add('error', 'DUPLICATE_ID', `/${where}/${i}/id`, `The id "${x.id}" is used twice in ${where.split('/').pop()}. Each id must be unique.`);
      seen.add(x.id);
    });
  }
  const nodeIds = new Set(m.analysis.map((n) => n.id));
  m.variables.forEach((v, i) => {
    if (nodeIds.has(v.id) && !(v.source.kind === 'derived' && v.source.node === v.id)) {
      ctx.add('suggestion', 'AMBIGUOUS_ID', ['variables', i, 'id'], `"${v.id}" names both a variable and an analysis step; references use var:${v.id} or node:${v.id}.`);
    }
  });
}

function resolveCapabilities(ctx: CompileContext, flags: { alternative: boolean }) {
  const { manifest, station } = ctx;
  manifest.apparatus.requires.forEach((req, i) => {
    const path = ['apparatus', 'requires', i];
    if (station) {
      const idx = req.accepts.findIndex((a) => ctx.stationChannel(a));
      if (idx >= 0) {
        ctx.resolved[req.id] = req.accepts[idx]!;
        if (idx > 0) {
          flags.alternative = true;
          const ch = ctx.stationChannel(req.accepts[idx])!;
          ctx.add('suggestion', 'CAPABILITY_ALTERNATIVE', path, `"${req.id}" uses ${describeChannel(ch)}, an accepted alternative to ${req.accepts[0]}.`);
        }
        return;
      }
    } else {
      const found = req.accepts.find((a) => ctx.registryChannel(a));
      if (found) { ctx.resolved[req.id] = found; return; }
    }
    const wanted = req.accepts.map((a) => { const c = ctx.registryChannel(a)?.channel; return c ? describeChannel(c) : a; }).join(' or ');
    ctx.add('error', 'CAPABILITY_MISSING', path, station
      ? `The connected instrument cannot provide "${req.id}": it has no ${wanted} channel.`
      : `No known module can provide "${req.id}": none has a ${wanted} channel.`, capabilityRemedies(ctx, i));
  });
}

function capabilityRemedies(ctx: CompileContext, reqIndex: number): Remedy[] {
  const req = ctx.manifest.apparatus.requires[reqIndex]!;
  const wanted = req.accepts.map((a) => ctx.registryChannel(a)?.channel).find(Boolean);
  const remedies: Remedy[] = [];
  if (wanted) {
    for (const { channel, onStation } of ctx.allChannels()) {
      if (req.accepts.includes(channel.id) || channel.quantity.kind !== wanted.quantity.kind || channel.shape !== wanted.shape) continue;
      remedies.push({
        label: `Accept ${describeChannel(channel)}${onStation ? ', which this station has' : ''}`,
        patch: [{ op: 'add', path: `/apparatus/requires/${reqIndex}/accepts/-`, value: channel.id }],
      });
    }
    const mod = ctx.registryChannel(wanted.id)?.module;
    if (mod && ctx.station) remedies.push({ label: `Connect the ${mod.name} module, which provides ${wanted.id}` });
  }
  // Manual measurement for variables read straight from this capability.
  ctx.manifest.variables.forEach((v, vi) => {
    if (v.source.kind !== 'channel') return;
    const cap = v.source.capability;
    if (cap !== req.id && !req.accepts.includes(cap)) return;
    const instrument = own(MANUAL_INSTRUMENT, v.quantity) ?? 'measuring instrument';
    remedies.push({
      label: `Measure "${v.label}" by hand with a ${instrument} instead`,
      patch: [{ op: 'replace', path: `/variables/${vi}/source`, value: { kind: 'manual', instrument } }],
    });
  });
  remedies.push({ label: 'Run it as a labelled rehearsal with synthetic data (not a measurement)' });
  return remedies;
}

function checkStationChannels(ctx: CompileContext) {
  const { manifest } = ctx;
  manifest.apparatus.requires.forEach((req, i) => {
    const chosen = ctx.resolved[req.id];
    const ch = ctx.channel(chosen);
    if (!ch) return;
    const path = ['apparatus', 'requires', i];
    const need = Math.max(req.minRateHz ?? 0, manifest.acquisition.minRateHz ?? 0);
    const where = ctx.station ? 'on this station' : 'in the module description';
    if (ch.rateHz === undefined || ch.evidence === 'unknown') {
      ctx.add('pending-test', 'RATE_UNVERIFIED', path,
        `The sampling rate of ${describeChannel(ch)} is not known ${where}${need ? `; the experiment needs ${need} Hz` : ''}. A hardware test will measure it.`,
        [{ label: 'Record a short test run to measure the real rate' }]);
    } else if (need > 0 && ch.rateHz < need && !ctx.station) {
      // A documented configuration is a fact about firmware, not a fault in the experiment.
      ctx.add('pending-test', 'SAMPLING_RATE_LOW', path,
        `Needs a faster firmware profile: "${req.id}" requires ${need} Hz, but ${describeChannel(ch)} gives ${ch.rateHz} Hz on its ${ch.evidence === 'measured-on-configuration' ? 'measured' : 'documented'} stock configuration. A station test will confirm the real rate.`,
        [{ label: 'Run it on a station with streaming firmware and check the measured rate' }, { label: 'Run it as a labelled rehearsal until then' }]);
    } else if (need > 0 && ch.rateHz < need) {
      const remedies: Remedy[] = [];
      for (const alt of ctx.allChannels()) {
        if (alt.channel.id === ch.id || alt.channel.quantity.kind !== ch.quantity.kind || (alt.channel.rateHz ?? 0) < need) continue;
        remedies.push({ label: `Accept ${describeChannel(alt.channel)} (${alt.channel.rateHz} Hz)`, patch: [{ op: 'add', path: `/apparatus/requires/${i}/accepts/-`, value: alt.channel.id }] });
      }
      const ptr = req.minRateHz !== undefined && req.minRateHz >= need ? `/apparatus/requires/${i}/minRateHz` : '/acquisition/minRateHz';
      remedies.push({ label: `Slow the experiment down so ${ch.rateHz} Hz is enough, then lower the required rate`, patch: [{ op: 'replace', path: ptr, value: ch.rateHz }] });
      ctx.add('error', 'SAMPLING_RATE_LOW', path, `Too slow: ${describeChannel(ch)} gives ${ch.rateHz} Hz (readings per second) ${where}, but "${req.id}" needs at least ${need} Hz.`, remedies);
    }
    if (ch.calibrationRequired && !ctx.isCalibrated(ch.id)) {
      ctx.add('pending-test', 'CALIBRATION_REQUIRED', path, `${describeChannel(ch)} must be calibrated on this station before its values can be trusted.`,
        [{ label: `Calibrate ${ch.label} in the station panel` }, { label: 'Compare only relative changes until it is calibrated' }]);
    }
    for (const caution of ch.cautions ?? []) ctx.add('suggestion', 'CHANNEL_CAUTION', path, `${ch.label}: ${caution}`);
  });
}

function checkConditions(ctx: CompileContext) {
  ctx.manifest.acquisition.trials.conditions.forEach((c, i) => {
    if (!ctx.vars.has(c.variable)) {
      ctx.add('error', 'REF_UNRESOLVED', ['acquisition', 'trials', 'conditions', i, 'variable'], `A trial condition changes "${c.variable}", but the experiment has no variable with that id.`, closest(c.variable, [...ctx.vars.keys()], (s) => [
        { op: 'replace', path: `/acquisition/trials/conditions/${i}/variable`, value: s },
      ]));
    }
  });
}

function closest(id: string, candidates: string[], patch?: (s: string) => Remedy['patch']): Remedy[] {
  let best: string | undefined;
  let bd = Infinity;
  for (const c of candidates) { const dd = levenshtein(id, c); if (dd < bd) { bd = dd; best = c; } }
  if (!best || bd > Math.max(2, Math.floor(id.length / 3))) return [];
  return [{ label: `Did you mean "${best}"?`, patch: patch?.(best) }];
}

/** Topological order of analysis nodes (dependencies first). Cycles are reported and left out. */
function planAnalysis(ctx: CompileContext): string[] {
  const order: string[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];
  const inCycle = new Set<string>();
  const deps = (id: string) => {
    const n = ctx.nodes.get(id)?.n;
    const out = new Set<string>();
    if (!n) return out;
    for (const r of Object.values(n.inputs)) for (const d of ctx.nodeDeps(r)) out.add(d);
    if (n.op === 'model_eval' && typeof n.params.model === 'string') for (const d of ctx.nodeDeps(`model:${n.params.model}`)) out.add(d);
    return out;
  };
  const visit = (id: string) => {
    if (!ctx.nodes.has(id) || state.get(id) === 'done') return;
    if (state.get(id) === 'visiting') {
      const cycle = [...stack.slice(stack.indexOf(id)), id];
      cycle.forEach((c) => inCycle.add(c));
      const at = ctx.nodes.get(id)!.i;
      ctx.add('error', 'ANALYSIS_CYCLE', ['analysis', at], `The analysis steps form a loop: ${cycle.join(' -> ')}. Each step must only use earlier results.`);
      return;
    }
    state.set(id, 'visiting');
    stack.push(id);
    for (const d of deps(id)) visit(d);
    stack.pop();
    state.set(id, 'done');
    if (!inCycle.has(id)) order.push(id);
  };
  for (const n of ctx.manifest.analysis) visit(n.id);
  return order;
}

function typeNodes(ctx: CompileContext, plan: string[]) {
  for (const id of plan) {
    const { n, i } = ctx.nodes.get(id)!;
    const base = ['analysis', i];
    const sig = getOperator(n.op);
    if (!sig) {
      const s = closestOperator(n.op);
      ctx.add('error', 'OPERATOR_UNKNOWN', [...base, 'op'], `"${n.op}" is not one of the vetted analysis steps, so it cannot run.`,
        s ? [{ label: `Use "${s}"`, patch: [{ op: 'replace', path: `/analysis/${i}/op`, value: s }] }] : []);
    }
    const infos = dict<ValueInfo>();
    let refsOk = true;
    for (const [name, refStr] of Object.entries(n.inputs)) {
      const p = [...base, 'inputs', name];
      const ref = parseRef(refStr);
      if (!ref) {
        refsOk = false;
        ctx.add('error', 'REF_INVALID', p, `Step "${n.label ?? n.id}" takes "${name}" from "${refStr}", which does not name a variable, step, model or channel. Write it as var:<id>, node:<id>, model:<id> or channel:<id>.`);
        continue;
      }
      if (!ctx.refExists(ref)) {
        refsOk = false;
        const pool = ref.kind === 'var' ? [...ctx.vars.keys()] : ref.kind === 'node' ? [...ctx.nodes.keys()] : ref.kind === 'model' ? [...ctx.models.keys()] : ctx.allChannels().map((c) => c.channel.id);
        ctx.add('error', 'REF_UNRESOLVED', p, `Step "${n.label ?? n.id}" takes "${name}" from ${refStr}, which does not exist in this experiment.`, closest(ref.id, pool, (s) => [
          { op: 'replace', path: `/analysis/${i}/inputs/${name}`, value: `${ref.kind}:${s}` },
        ]));
        continue;
      }
      infos[name] = ctx.infoOf(ref, p);
    }
    if (!sig) { ctx.nodeInfo.set(id, {}); continue; }

    // model_eval names its model by reference (an input "model:<id>" or params.model "<id>"); the runtime
    // passes the full model spec to the operator, so the compiler does the same before checking.
    const inputs = Object.assign(dict<string>(), n.inputs);
    let rawParams: Record<string, unknown> = n.params;
    if (n.op === 'model_eval') {
      let modelId = typeof n.params.model === 'string' ? n.params.model : undefined;
      for (const [name, r] of Object.entries(n.inputs)) {
        const ref = parseRef(r);
        if (ref?.kind === 'model') { modelId = ref.id; delete inputs[name]; delete infos[name]; }
      }
      const model = modelId ? ctx.models.get(modelId)?.m : undefined;
      if (!model) {
        if (!modelId) ctx.add('error', 'OPERATOR_INPUT_MISSING', [...base, 'inputs'], 'model_eval needs a model, e.g. an input "model: model:<id>".');
        else if (typeof n.params.model === 'string') ctx.add('error', 'REF_UNRESOLVED', [...base, 'params', 'model'], `Model "${modelId}" does not exist.`);
        ctx.nodeInfo.set(id, { shape: sig.outputShape });
        continue;
      }
      rawParams = { ...n.params, model };
      for (const name of Object.keys(inputs)) {
        const sym = own(model.symbols, name);
        const u = infos[name]?.unit;
        if (!sym) {
          ctx.add('warning', 'OPERATOR_INPUT_UNEXPECTED', [...base, 'inputs', name], `Model "${model.id}" has no symbol called "${name}"; this input will be ignored.`);
        } else if (u && knownUnit(u) && knownUnit(sym.unit) && !convertible(u, sym.unit)) {
          ctx.add('error', 'UNIT_MISMATCH', [...base, 'inputs', name], `Symbol ${name} of model "${model.id}" is in ${sym.unit}, but ${inputs[name]} gives ${u}.`);
        }
      }
    }

    const declared = new Set(sig.inputs.map((x) => x.name));
    for (const spec of sig.inputs) {
      if (!(spec.name in inputs)) {
        if (!spec.optional) ctx.add('error', 'OPERATOR_INPUT_MISSING', [...base, 'inputs'], `${n.op} needs an input called "${spec.name}".`);
        continue;
      }
      const info = infos[spec.name];
      if (!info) continue;
      checkInputSpec(ctx, [...base, 'inputs', spec.name], n.op, spec, info, infos);
    }
    for (const name of Object.keys(inputs)) {
      if (declared.has(name)) continue;
      if (sig.extraInputs) {
        const info = infos[name];
        if (info) checkInputSpec(ctx, [...base, 'inputs', name], n.op, { name, ...sig.extraInputs }, info, infos);
      } else {
        ctx.add('warning', 'OPERATOR_INPUT_UNEXPECTED', [...base, 'inputs', name], `${n.op} does not use an input called "${name}"; it will be ignored.`,
          [{ label: `Remove input "${name}"`, patch: [{ op: 'remove', path: `/analysis/${i}/inputs/${name}` }] }]);
      }
    }

    let params: Record<string, unknown> = rawParams;
    if (sig.params) {
      const r = sig.params.safeParse(rawParams);
      if (r.success) params = r.data as Record<string, unknown>;
      else for (const issue of r.error.issues) ctx.add('error', 'OPERATOR_PARAMS_INVALID', [...base, 'params', ...issue.path], `${n.op}: ${issue.path.length ? `"${issue.path.join('.')}" ` : ''}${issue.message}`);
    }

    if (n.op === 'unit_convert') {
      const to = typeof params.to === 'string' ? params.to : typeof params.unit === 'string' ? params.unit : undefined;
      const from = Object.values(infos)[0]?.unit;
      if (to && from && !convertible(from, to)) ctx.add('error', 'UNIT_INCONVERTIBLE', [...base, 'params', 'to'], `Cannot convert ${from} to ${to}: they measure different things.`);
    }

    const units = dict<string>();
    for (const [name, info] of Object.entries(infos)) {
      if (info.unit) units[name] = info.unit;
      if (info.xUnit) units[`${name}.x`] = info.xUnit;
    }
    const allUnits = refsOk && Object.keys(inputs).every((k) => units[k] !== undefined);
    let unit: string | undefined;
    if (sig.outputUnit && allUnits) {
      try {
        unit = sig.outputUnit(units, params);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        ctx.add('error', /absolute temperature|affine/i.test(msg) ? 'AFFINE_TEMPERATURE' : 'OPERATOR_UNIT', base, `${n.op}: ${msg}`);
      }
    }
    ctx.nodeInfo.set(id, { unit, shape: sig.outputShape });
  }
}

function checkInputSpec(
  ctx: CompileContext, path: (string | number)[], op: string,
  spec: { name: string; shapes: string[]; dimension: string }, info: ValueInfo, all: Record<string, ValueInfo>,
) {
  // A per-trial value (scalar, period) is collected into a trial set by the runtime.
  const lifted = info.shape === 'scalar' || info.shape === 'period' || info.shape === 'summary';
  if (info.shape && spec.shapes.length && !spec.shapes.some((s) => shapeAccepts(s as never, info.shape!) || (s === 'trials' && lifted))) {
    ctx.add('error', 'OPERATOR_SHAPE_MISMATCH', path, `${op} expects ${spec.shapes.join(' or ')} for "${spec.name}", but gets ${info.shape}.`);
  }
  if (!info.unit) return;
  const rule = spec.dimension;
  if (isKindRule(rule)) {
    if (kindAccepts(rule, info.unit) === false) {
      ctx.add('error', 'OPERATOR_DIMENSION', path, `${op} needs a ${rule} for "${spec.name}", but gets ${info.unit}.`);
    }
  } else if (rule.startsWith('same-as:')) {
    const other = all[rule.slice('same-as:'.length)]?.unit;
    if (other && !convertible(info.unit, other)) {
      ctx.add('error', 'OPERATOR_DIMENSION', path, `${op} compares "${spec.name}" (${info.unit}) with ${other}; they must measure the same thing.`);
    }
  }
}

function checkUnitForKind(ctx: CompileContext, path: (string | number)[], kind: Parameters<typeof kindAccepts>[0], unit: string, what: string) {
  if (!knownUnit(unit)) {
    ctx.add('error', 'UNIT_UNKNOWN', path, `${what}: "${unit}" is not a recognised unit. Use forms like mm, m/s, m/s^2, degC or Hz.`);
    return;
  }
  if (kind === 'temperature-difference' && isAffineUnit(unit)) {
    ctx.add('warning', 'AFFINE_TEMPERATURE', path, `${what} is a temperature difference, but ${unit} is an absolute scale. Converting it would add an offset; use K or delta_${unit}.`,
      [{ label: `Use delta_${unit}`, patch: [{ op: 'replace', path: '/' + path.join('/'), value: `delta_${unit}` }] }, { label: 'Use K', patch: [{ op: 'replace', path: '/' + path.join('/'), value: 'K' }] }]);
    return;
  }
  if (kindAccepts(kind, unit) === false) {
    const suggested = own(KIND_UNIT as Record<string, string>, kind);
    ctx.add('error', 'UNIT_KIND_MISMATCH', path, `${what} is a ${kind}, but ${unit} is not a unit of ${kind}.`,
      suggested ? [{ label: `Use ${suggested}`, patch: [{ op: 'replace', path: '/' + path.join('/'), value: suggested }] }] : []);
  }
}

function checkVariables(ctx: CompileContext) {
  ctx.manifest.variables.forEach((v, i) => {
    const base = ['variables', i];
    checkUnitForKind(ctx, [...base, 'unit'], v.quantity, v.unit, `"${v.label}"`);
    const s = v.source;
    let srcUnit: string | undefined;
    let srcName = '';
    if (s.kind === 'channel') {
      const hit = ctx.resolveCapability(s.capability, [...base, 'source', 'capability']);
      if (!hit) {
        ctx.add('error', 'REF_UNRESOLVED', [...base, 'source', 'capability'], `"${v.label}" reads "${s.capability}", but no required hardware or known instrument channel has that name.`,
          closest(s.capability, [...ctx.manifest.apparatus.requires.map((r) => r.id), ...ctx.allChannels().map((c) => c.channel.id)], (x) => [
            { op: 'replace', path: `/variables/${i}/source/capability`, value: x },
          ]));
      } else { srcUnit = hit.channel.quantity.unit; srcName = describeChannel(hit.channel); }
    } else if (s.kind === 'derived') {
      if (!ctx.nodes.has(s.node)) ctx.add('error', 'REF_UNRESOLVED', [...base, 'source', 'node'], `"${v.label}" comes from analysis step "${s.node}", which does not exist.`, closest(s.node, [...ctx.nodes.keys()], (x) => [{ op: 'replace', path: `/variables/${i}/source/node`, value: x }]));
      else { srcUnit = ctx.nodeInfo.get(s.node)?.unit; srcName = `step "${s.node}"`; }
    } else if (s.kind === 'model') {
      const m = ctx.models.get(s.model)?.m;
      if (!m) ctx.add('error', 'REF_UNRESOLVED', [...base, 'source', 'model'], `"${v.label}" comes from model "${s.model}", which does not exist.`, closest(s.model, [...ctx.models.keys()], (x) => [{ op: 'replace', path: `/variables/${i}/source/model`, value: x }]));
      else { srcUnit = m.output.unit; srcName = `model "${m.id}"`; }
      if (v.role === 'dependent' || v.role === 'observed') {
        ctx.add('warning', 'PREDICTION_AS_MEASUREMENT', [...base, 'source'], `"${v.label}" is marked ${v.role} but comes from a model, so it is a prediction, not a measurement.`);
      }
    }
    if (srcUnit && knownUnit(v.unit) && knownUnit(srcUnit) && !convertible(srcUnit, v.unit)) {
      ctx.add('error', 'UNIT_MISMATCH', [...base, 'unit'], `"${v.label}" is in ${v.unit}, but ${srcName} gives ${srcUnit}.`,
        [{ label: `Use ${srcUnit}`, patch: [{ op: 'replace', path: `/variables/${i}/unit`, value: srcUnit }] }]);
    }
  });
}

function checkModels(ctx: CompileContext) {
  ctx.manifest.models.forEach((m, i) => {
    const base = ['models', i];
    checkUnitForKind(ctx, [...base, 'output', 'unit'], m.output.quantity, m.output.unit, `Model output ${m.output.symbol}`);
    let tree;
    try {
      tree = parseExpression(m.expression);
    } catch (e) {
      ctx.add('error', 'MODEL_EXPRESSION_INVALID', [...base, 'expression'], `The model "${m.label}" cannot be read: ${e instanceof Error ? e.message : String(e)}.`,
        [{ label: `Write it with numbers, symbols, + - * / ^, brackets, pi, e and ${FUNCTIONS.join(', ')}, e.g. 2*pi*sqrt(L/g)` }]);
    }
    const symbolUnits = dict<string>();
    for (const [name, sym] of Object.entries(m.symbols)) {
      const sp = [...base, 'symbols', name];
      checkUnitForKind(ctx, [...sp, 'unit'], sym.quantity, sym.unit, `Symbol ${name}`);
      symbolUnits[name] = sym.unit;
      if (sym.from === undefined && sym.value === undefined) {
        const remedies: Remedy[] = ctx.manifest.variables
          .filter((v) => v.quantity === sym.quantity)
          .map((v) => ({ label: `Take ${name} from "${v.label}"`, patch: [{ op: 'add' as const, path: `/models/${i}/symbols/${name}/from`, value: `var:${v.id}` }] }));
        const known = own(KNOWN_VALUES as Record<string, { value: number; unit: string; note: string }>, sym.quantity);
        if (known && convertible(known.unit, sym.unit)) {
          remedies.push({ label: `Give ${name} a stated value (${known.note})`, patch: [{ op: 'add', path: `/models/${i}/symbols/${name}/value`, value: Number(convertValue(known.value, known.unit, sym.unit).toPrecision(4)) }] });
        }
        remedies.push({ label: `To let students find ${name}, fit the data (power_fit or linear_fit) instead of evaluating the model` });
        ctx.add('error', 'MODEL_SYMBOL_UNBOUND', sp, `Symbol ${name} in "${m.label}" has no value and nothing it is measured from. Give it a fixed value, or take it from a variable.`, remedies);
      }
      if (sym.from !== undefined) {
        const ref = parseRef(sym.from);
        if (!ref) ctx.add('error', 'REF_INVALID', [...sp, 'from'], `Symbol ${name} takes its value from "${sym.from}", which does not name a variable, step or channel. Write it as var:<id>, node:<id> or channel:<id>.`);
        else if (!ctx.refExists(ref)) ctx.add('error', 'REF_UNRESOLVED', [...sp, 'from'], `Symbol ${name} comes from ${sym.from}, which does not exist.`);
        else {
          const u = ctx.infoOf(ref, [...sp, 'from']).unit;
          if (u && knownUnit(u) && knownUnit(sym.unit) && !convertible(u, sym.unit)) {
            ctx.add('error', 'UNIT_MISMATCH', [...sp, 'unit'], `Symbol ${name} is declared in ${sym.unit}, but ${sym.from} gives ${u}.`);
          }
        }
      }
    }
    if (!tree) return;
    for (const s of expressionSymbols(tree, m.symbols)) {
      if (Object.prototype.hasOwnProperty.call(m.symbols, s)) continue;
      const v = ctx.vars.get(s)?.v;
      ctx.add('error', 'MODEL_SYMBOL_UNDECLARED', [...base, 'symbols'], `The expression uses "${s}", but it is not declared under symbols. Add it with its unit and where its value comes from.`,
        v ? [{ label: `Declare ${s} from the variable "${v.label}"`, patch: [{ op: 'add', path: `/models/${i}/symbols/${s}`, value: { quantity: v.quantity, unit: v.unit, from: `var:${v.id}` } }] }]
          : [{ label: `Declare ${s} under symbols with its quantity, unit and a value or source` }]);
    }
    const r = checkExpressionDimensions(tree, symbolUnits);
    for (const issue of r.issues) {
      if (issue.code === 'EXPR_UNKNOWN_SYMBOL' || issue.code === 'EXPR_UNIT_UNKNOWN') continue; // reported above
      if (issue.code === 'AFFINE_TEMPERATURE') {
        const remedies: Remedy[] = [];
        for (const [name, sym] of Object.entries(m.symbols)) {
          if (!isAffineUnit(sym.unit)) continue;
          const patch: NonNullable<Remedy['patch']> = [{ op: 'replace', path: `/models/${i}/symbols/${name}/unit`, value: 'K' }];
          if (sym.value !== undefined) patch.push({ op: 'replace', path: `/models/${i}/symbols/${name}/value`, value: Number(convertValue(sym.value, sym.unit, 'K').toFixed(2)) });
          remedies.push({ label: `Use kelvin for ${name}`, patch });
        }
        remedies.push({ label: 'Rewrite it with a temperature difference, e.g. T0 + dT with dT in K' });
        ctx.add('error', 'AFFINE_TEMPERATURE', [...base, 'expression'], `Model "${m.label}": ${issue.message}.`, remedies);
      } else {
        ctx.add('error', 'MODEL_DIMENSION', [...base, 'expression'], `Model "${m.label}": ${issue.message}.`, [
          { label: 'Only add or subtract terms with the same unit, and give sin, cos, tan, exp and log plain numbers' },
          { label: 'Check each symbol\'s unit under symbols' },
        ]);
      }
    }
    const outDim = unitDim(m.output.unit);
    if (r.dim && outDim && !r.issues.length && !dimEqLoose(r.dim, outDim)) {
      const si = formatDim(r.dim);
      const kind = (Object.keys(KIND_UNIT) as QuantityKind[]).find((k) => kindAccepts(k, si) === true && k !== 'acceleration-g' && k !== 'temperature-difference');
      const patch: NonNullable<Remedy['patch']> = [{ op: 'replace', path: `/models/${i}/output/unit`, value: si }];
      if (kind && kind !== m.output.quantity) patch.push({ op: 'replace', path: `/models/${i}/output/quantity`, value: kind });
      ctx.add('error', 'MODEL_OUTPUT_UNIT', [...base, 'output', 'unit'], `The expression for "${m.label}" gives ${si}, but its output is declared in ${m.output.unit}.`, [
        { label: `Declare the output in ${si}${kind && kind !== m.output.quantity ? ` (${kind})` : ''}`, patch },
        { label: `Check the expression: it should give ${m.output.unit}` },
      ]);
    }
  });
}

function checkObservability(ctx: CompileContext) {
  ctx.manifest.variables.forEach((v, i) => {
    if (v.source.kind === 'model') return; // a prediction is not observed
    const t = ctx.trace(v.id);
    if (t.roots.length === 0) {
      ctx.add('error', 'UNOBSERVABLE_VARIABLE', ['variables', i, 'source'], `"${v.label}" does not trace back to any sensor channel, manual reading or trial condition, so it cannot be measured.`, [
        { label: 'Read it from a sensor channel', patch: [{ op: 'replace', path: `/variables/${i}/source`, value: { kind: 'channel', capability: ctx.manifest.apparatus.requires[0]?.id ?? 'channel-id' } }] },
        { label: `Measure it by hand with a ${own(MANUAL_INSTRUMENT, v.quantity) ?? 'measuring instrument'}`, patch: [{ op: 'replace', path: `/variables/${i}/source`, value: { kind: 'manual', instrument: own(MANUAL_INSTRUMENT, v.quantity) ?? 'measuring instrument' } }] },
      ]);
    }
  });
}

function evidenceExpected(ctx: CompileContext, refStr: string): 'measured' | 'derived' | 'predicted' | undefined {
  const ref = parseRef(refStr);
  if (!ref) return undefined;
  if (ref.kind === 'model') return 'predicted';
  if (ref.kind === 'channel') return 'measured';
  if (ref.kind === 'var') {
    const s = ctx.vars.get(ref.id)?.v.source;
    if (!s) return undefined;
    if (s.kind === 'model') return 'predicted';
    if (s.kind !== 'derived') return 'measured';
  }
  const t = ctx.traceRef(refStr);
  if (t.roots.size === 0 && t.conditionalOn.size > 0) return 'predicted';
  // A model evaluated at measured inputs is still a prediction.
  const nodes = ctx.upstreamNodes(refStr);
  if (nodes[0]?.op === 'model_eval') return 'predicted';
  return 'derived';
}

function checkVisualization(ctx: CompileContext) {
  const vis = ctx.manifest.visualization;
  if (!SCENE_IDS.includes(vis.scene)) {
    ctx.add('warning', 'SCENE_UNKNOWN', '/visualization/scene', `"${vis.scene}" is not a known scene (${SCENE_IDS.join(', ')}).`, closest(vis.scene, SCENE_IDS, (s) => [{ op: 'replace', path: '/visualization/scene', value: s }]));
  }
  const template = sceneApi.getTemplate?.(vis.scene);
  let sceneChecks: { issues: SceneIssue[] }[] = [];
  try {
    if (template && sceneApi.validateBindings) sceneChecks = sceneApi.validateBindings(template, vis.bindings, { variables: ctx.manifest.variables });
  } catch {
    sceneChecks = [];
  }
  vis.bindings.forEach((b, i) => {
    const base = ['visualization', 'bindings', i];
    const issues = sceneChecks[i]?.issues ?? [];
    const has = (code: string) => issues.some((x) => x.code === code && x.severity === 'error');
    const ref = parseRef(b.source);
    if (!ref) { ctx.add('error', 'REF_INVALID', [...base, 'source'], `Scene binding "${b.target}" shows "${b.source}", which does not name a variable, step, model or channel. Write it as var:<id>, node:<id>, model:<id> or channel:<id>.`); return; }
    if (!ctx.refExists(ref)) { ctx.add('error', 'REF_UNRESOLVED', [...base, 'source'], `Scene binding "${b.target}" uses ${b.source}, which does not exist.`); return; }
    const u = ctx.infoOf(ref).unit;
    const target = sceneTarget(vis.scene, b.target);
    if (!knownUnit(b.unit)) ctx.add('error', 'UNIT_UNKNOWN', [...base, 'unit'], `"${b.unit}" is not a unit the compiler knows.`);
    else if (u && knownUnit(u) && !convertible(u, b.unit)) {
      ctx.add('error', 'BINDING_UNIT_MISMATCH', [...base, 'unit'], `Scene binding "${b.target}" expects ${b.unit}, but ${b.source} gives ${u}.`);
    } else if (target && knownUnit(target.unit) && !convertible(b.unit, target.unit)) {
      const what = target.quantity === 'other' ? target.unit : `a ${target.quantity} (${target.unit})`;
      ctx.add('error', 'BINDING_UNIT_MISMATCH', [...base, 'unit'], `"${target.label}" in the scene shows ${what}, but this binding gives ${b.unit}${u ? ` from ${b.source}` : ''}.`);
    }
    if (!target && template) {
      ctx.add('error', 'SCENE_TARGET_UNKNOWN', [...base, 'target'], `The ${vis.scene} scene has no target "${b.target}"; this binding will not show.`,
        closest(b.target, template.targets.map((t) => t.id), (s) => [{ op: 'replace', path: `/visualization/bindings/${i}/target`, value: s }]));
    }
    const evidencePatch = (e: string) => [{ op: 'replace' as const, path: `/visualization/bindings/${i}/evidence`, value: e }];
    const sourceAllowed = sceneApi.allowedEvidenceForSource?.(b.source, { variables: ctx.manifest.variables }) ?? null;
    if (target && has('FRAME_MISMATCH') && target.frame) {
      ctx.add('error', 'BINDING_FRAME_MISMATCH', [...base, 'frame'], `"${target.label}" is drawn in the "${target.frame}" frame, but this binding says "${b.frame}".`,
        [{ label: `Use the ${target.frame} frame (check the values really are in it)`, patch: [{ op: 'replace', path: `/visualization/bindings/${i}/frame`, value: target.frame }] }]);
    }
    if (target && has('EVIDENCE_NOT_ALLOWED')) {
      const ok = (target.allowedEvidence ?? []).filter((e) => !sourceAllowed || sourceAllowed.includes(e));
      ctx.add('error', 'BINDING_EVIDENCE_NOT_ALLOWED', [...base, 'evidence'], `"${target.label}" in the ${vis.scene} scene shows only ${(target.allowedEvidence ?? []).join(' or ')} values, not ${b.evidence}.`,
        ok.length ? ok.map((e) => ({ label: `Label it ${e}`, patch: evidencePatch(e) })) : [{ label: 'Bind this source to a different target or scene' }]);
    }
    if (has('DUPLICATE_TARGET')) {
      ctx.add('error', 'BINDING_DUPLICATE_TARGET', [...base, 'target'], `"${b.target}" is already driven by an earlier binding; a target shows one source.`,
        [{ label: 'Remove this binding', patch: [{ op: 'remove', path: `/visualization/bindings/${i}` }] }]);
    }
    const expected = evidenceExpected(ctx, b.source);
    if (has('EVIDENCE_SOURCE_CONFLICT') && !(b.evidence === 'measured' && expected === 'predicted')) {
      const fix = expected && sourceAllowed?.includes(expected) ? expected : sourceAllowed?.[0];
      ctx.add('error', 'EVIDENCE_MISLABEL', [...base, 'evidence'], `"${b.target}" comes from ${b.source}, which can only be labelled ${(sourceAllowed ?? []).join(' or ')}, not ${b.evidence}.`,
        fix ? [{ label: `Label it ${fix}`, patch: evidencePatch(fix) }] : []);
    } else if (b.evidence === 'measured' && expected === 'predicted') {
      ctx.add('error', 'EVIDENCE_MISLABEL', [...base, 'evidence'], `"${b.target}" shows a model prediction labelled as measured. Predictions must be labelled predicted.`,
        [{ label: 'Label it predicted', patch: [{ op: 'replace', path: `/visualization/bindings/${i}/evidence`, value: 'predicted' }] }]);
    } else if (b.evidence === 'measured' && expected === 'derived') {
      ctx.add('warning', 'EVIDENCE_MISLABEL', [...base, 'evidence'], `"${b.target}" is calculated from measurements, so it should be labelled derived.`,
        [{ label: 'Label it derived', patch: [{ op: 'replace', path: `/visualization/bindings/${i}/evidence`, value: 'derived' }] }]);
    } else if (b.evidence === 'predicted' && expected === 'measured') {
      ctx.add('warning', 'EVIDENCE_MISLABEL', [...base, 'evidence'], `"${b.target}" shows a measurement labelled as predicted.`,
        [{ label: 'Label it measured', patch: [{ op: 'replace', path: `/visualization/bindings/${i}/evidence`, value: 'measured' }] }]);
    }
  });
  vis.plots.forEach((p, i) => {
    const series: [string, (string | number)[]][] = [[p.x, ['x']], ...p.y.map((y, j) => [y, ['y', j]] as [string, (string | number)[]]), ...p.overlays.map((o, j) => [o, ['overlays', j]] as [string, (string | number)[]])];
    for (const [s, sub] of series) {
      if (s === 't' || s === 'time') continue;
      if (p.kind === 'spectrum' && (s === 'f' || s === 'frequency')) continue;
      const ref = parseRef(s);
      if (ref && ctx.refExists(ref)) continue;
      const bare = ctx.vars.has(s) ? `var:${s}` : ctx.nodes.has(s) ? `node:${s}` : undefined;
      ctx.add('error', 'PLOT_SERIES_UNKNOWN', ['visualization', 'plots', i, ...sub], `Plot "${p.title}" uses "${s}", which is not a variable, analysis step or model.`,
        bare ? [{ label: `Use ${bare}`, patch: [{ op: 'replace', path: `/visualization/plots/${i}/${sub.join('/')}`, value: bare }] }] : []);
    }
  });
}

function checkSafety(ctx: CompileContext) {
  if (!ctx.manifest.safety.scope.trim()) {
    ctx.add('error', 'SAFETY_SCOPE_MISSING', '/safety/scope', 'Describe the safety scope: what moves, heats or could hurt someone, and what is out of scope.', [
      { label: 'Describe the setup, e.g. "Small objects moved by hand on a table. No heat, chemicals or mains power."' },
    ]);
  }
}
