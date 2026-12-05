/**
 * Experiment repair: rules that recognise classic invalid requests and offer concrete fixes.
 *
 * Each rule reads the compile context and returns diagnostics whose remedies carry JSON patches where a
 * fix can be applied mechanically. A teacher approves any patch before the Studio applies it.
 */
import type { AnalysisNode, ChannelCapability, CompilerDiagnostic, Remedy } from '@together/protocol';
import { type CompileContext, describeChannel, parseRef } from './context';
import { convertValue, dimEq, unitDim } from './dims';
import { getOperator, SMOOTHING_OPS } from './ops';
import { evaluateQuantity } from './expression';

export interface RepairRule {
  id: string;
  code: string;
  /** The invalid request this rule recognises, in plain words. */
  recognises: string;
  check(ctx: CompileContext): CompilerDiagnostic[];
}

const diag = (severity: CompilerDiagnostic['severity'], code: string, path: string, message: string, remedies: Remedy[]): CompilerDiagnostic => ({
  severity, code, path, message, remedies,
});

const uniqueId = (base: string, taken: Iterable<string>) => {
  const set = new Set(taken);
  let id = base;
  for (let k = 2; set.has(id); k++) id = `${base}_${k}`;
  return id;
};

const fmt = (x: number) => String(Number(x.toPrecision(3)));
/** A round number at or below x: 2.375 -> 2, 0.8 -> 0.5. */
function niceBelow(x: number): number {
  if (x <= 0) return 0;
  const p = 10 ** Math.floor(Math.log10(x));
  for (const m of [5, 2, 1]) if (m * p <= x) return m * p;
  return p;
}

/** Name of an operator parameter matching `re` from its schema, else `fallback`. */
function paramKey(op: string, re: RegExp, fallback: string): string {
  const shape = (getOperator(op)?.params as { shape?: Record<string, unknown> } | undefined)?.shape;
  return (shape && Object.keys(shape).find((k) => re.test(k))) ?? fallback;
}

const varText = (v: { id: string; label: string; description?: string }) => `${v.id.replace(/_/g, ' ')} ${v.label} ${v.description ?? ''}`;

// ---------------------------------------------------------------------------------------------
// (a) More spatial components than the sensors can observe
// ---------------------------------------------------------------------------------------------

const RE_3D = /\b3\s*-?\s*d\b|three[- ]dimensional|\bxyz\b|\bx,\s*y,?\s*(and\s*)?z\b|\b3\s*axes\b/i;
const RE_2D = /\b2\s*-?\s*d\b|two[- ]dimensional|\bx,?\s*(and\s*)?y\b(?!,)/i;

function requestedComponents(ctx: CompileContext, text: string, nodes: AnalysisNode[]): number {
  let n = RE_3D.test(text) ? 3 : RE_2D.test(text) ? 2 : 1;
  for (const node of nodes) {
    for (const k of ['components', 'axes', 'dims', 'dimensions']) {
      const p = node.params[k];
      if (typeof p === 'number') n = Math.max(n, p);
      if (Array.isArray(p)) n = Math.max(n, p.length);
    }
  }
  return n;
}

function availableComponents(ctx: CompileContext, variableId: string, nodes: AnalysisNode[]): { n: number; channels: ChannelCapability[] } {
  const t = ctx.trace(variableId);
  const channels = ctx.rootChannels(`var:${variableId}`);
  const toPoints = nodes.some((n) => n.op === 'grid_to_points');
  let n = t.roots.filter((r) => r.startsWith('manual:')).length;
  for (const c of channels) n += c.shape === 'vector3' ? 3 : c.shape === 'grid' ? (toPoints ? 3 : 1) : c.shape === 'event' ? 0 : 1;
  return { n, channels };
}

/** What "along the sensor axis" means for each quantity, in teacher words. */
const RADIAL_WORD: Partial<Record<string, string>> = {
  speed: 'radial speed', length: 'radial distance', acceleration: 'radial acceleration', 'acceleration-g': 'radial acceleration',
};

const unobservableDimensions: RepairRule = {
  id: 'unobservable-dimensions',
  code: 'UNOBSERVABLE_DIMENSIONS',
  recognises: '3-D motion asked of sensors that see fewer directions, e.g. 3D velocity from one range channel',
  check(ctx) {
    const out: CompilerDiagnostic[] = [];
    ctx.manifest.variables.forEach((v, i) => {
      if (v.source.kind === 'model' || v.source.kind === 'manual' || v.source.kind === 'condition') return;
      const ref = v.source.kind === 'derived' ? `node:${v.source.node}` : `var:${v.id}`;
      const nodes = ctx.upstreamNodes(ref);
      const want = requestedComponents(ctx, varText(v), nodes);
      if (want < 2) return;
      const have = availableComponents(ctx, v.id, nodes);
      if (have.channels.length === 0 || have.n >= want) return;
      const names = have.channels.map((c) => c.id).join(', ');
      const remedies: Remedy[] = [];
      const label = v.label.replace(RE_3D, '').replace(RE_2D, '').replace(/\s+/g, ' ').trim();
      // A single scalar range channel sees one direction: how far the target is along the sensor axis.
      const rangeOnly = have.n === 1 && have.channels.length === 1 && have.channels[0]!.shape === 'scalar' && have.channels[0]!.quantity.kind === 'length';
      const radial = (Object.prototype.hasOwnProperty.call(RADIAL_WORD, v.quantity) ? RADIAL_WORD[v.quantity] : undefined) ?? 'the radial component';
      const assumption = 'Radial component only: assumes the target moves on a straight line along the sensor axis.';
      const patch: NonNullable<Remedy['patch']> = [
        { op: 'replace', path: `/variables/${i}/label`, value: `${label.charAt(0).toUpperCase()}${label.slice(1)} along the sensor axis` },
        { op: 'add', path: `/variables/${i}/description`, value: v.description?.trim() ? `${v.description.trim()} ${assumption}` : assumption },
        { op: 'add', path: '/apparatus/setup/-', value: { id: uniqueId('one_axis', ctx.manifest.apparatus.setup.map((s) => s.id)), text: 'Keep the motion on one straight line pointing at the sensor, for example on a track.' } },
      ];
      for (const node of nodes) {
        const ni = ctx.nodes.get(node.id)!.i;
        for (const k of ['components', 'axes', 'dims', 'dimensions']) if (Object.prototype.hasOwnProperty.call(node.params, k)) patch.push({ op: 'remove', path: `/analysis/${ni}/params/${k}` });
      }
      remedies.push({ label: `Measure ${radial} along the sensor axis (assumes straight-line motion towards or away from the sensor)`, patch });
      const used = new Set(have.channels.map((c) => c.id));
      for (const { channel } of ctx.allChannels()) {
        if (used.has(channel.id)) continue;
        const spatial = channel.shape === 'vector3' || channel.shape === 'grid';
        if (!spatial || !['length', 'speed', 'acceleration'].includes(channel.quantity.kind)) continue;
        const caveat = channel.shape === 'grid' ? ' for a coarse 3-D position (needs grid_to_points)' : channel.quantity.kind === 'acceleration' ? ' (velocity from integrating acceleration drifts within seconds)' : '';
        const reqId = uniqueId(channel.id.replace(/[^a-z0-9]+/gi, '_'), ctx.manifest.apparatus.requires.map((r) => r.id));
        remedies.push({
          label: `Use ${describeChannel(channel)}${caveat}`,
          patch: [{ op: 'add', path: '/apparatus/requires/-', value: { id: reqId, accepts: [channel.id], why: `Observes ${want} directions of motion.` } }],
        });
      }
      const what = rangeOnly
        ? `the distance sensor (${names}) only measures how far the target is along its axis: ${have.n} of ${want}`
        : `${names} only observes ${have.n} of them`;
      const lost = want - have.n === 1 ? 'The remaining direction cannot' : `The other ${want - have.n} directions cannot`;
      const lostText = rangeOnly ? (want === 3 ? 'The sideways and vertical parts cannot' : 'The sideways part cannot') : lost;
      out.push(diag('error', 'UNOBSERVABLE_DIMENSIONS', `/variables/${i}`,
        `"${v.label}" asks for motion in ${want} independent directions, but ${what}. ${lostText} be recovered from this data. ` +
        (rangeOnly
          ? `Feasible instead: ${radial} (towards or away from the sensor), assuming the target moves on a straight line along the sensor axis, or add measurements that observe the other directions.`
          : `Feasible instead: keep the motion to the ${have.n === 1 ? 'direction' : 'directions'} these channels observe, or add measurements that observe the other directions.`),
        remedies));
    });
    return out;
  },
};

// ---------------------------------------------------------------------------------------------
// (b) Absolute physical level from an uncalibrated relative signal
// ---------------------------------------------------------------------------------------------

const RE_ABS_SOUND_UNIT = /spl|^\s*db\s*\(?a\)?\s*$|^\s*[mµu]?pa\s*$/i;
const RE_ABS_SOUND_TEXT = /sound pressure|\bspl\b|decibels? spl/i;
/** Any decibel unit: a level against a reference, which an uncalibrated RMS reading does not have. */
const RE_DECIBEL = /^\s*db/i;

const uncalibratedAbsolute: RepairRule = {
  id: 'uncalibrated-absolute',
  code: 'UNCALIBRATED_ABSOLUTE',
  recognises: 'sound pressure in dB SPL from an uncalibrated microphone RMS level',
  check(ctx) {
    const out: CompilerDiagnostic[] = [];
    ctx.manifest.variables.forEach((v, i) => {
      const absolute = RE_ABS_SOUND_UNIT.test(v.unit) || RE_ABS_SOUND_TEXT.test(varText(v));
      if (!absolute && !RE_DECIBEL.test(v.unit)) return;
      const chans = ctx.rootChannels(`var:${v.id}`);
      const signal = chans.filter((c) => c.quantity.kind === 'signal-level');
      if (!signal.length || signal.some((c) => ctx.isCalibrated(c.id))) return;
      const ch = signal[0]!;
      if (!absolute && ch.quantity.unit === v.unit) return; // the channel itself reports this level
      const what = absolute ? `an absolute sound level (${v.unit})` : `a level in decibels (${v.unit}), which needs a reference level`;
      out.push(diag('error', 'UNCALIBRATED_ABSOLUTE', `/variables/${i}`,
        `"${v.label}" asks for ${what}, but ${describeChannel(ch)} is an uncalibrated relative level. Without a calibration it can only say louder or quieter.`, [
          {
            label: 'Measure relative signal level instead (louder/quieter, uncalibrated)',
            patch: [
              { op: 'replace', path: `/variables/${i}/quantity`, value: 'signal-level' },
              { op: 'replace', path: `/variables/${i}/unit`, value: ch.quantity.unit },
              { op: 'replace', path: `/variables/${i}/label`, value: 'Relative sound level (uncalibrated)' },
            ],
          },
          { label: `Calibrate ${ch.label} against a reference sound level meter first` },
          { label: 'Read a sound level meter by hand', patch: [{ op: 'replace', path: `/variables/${i}/source`, value: { kind: 'manual', instrument: 'sound level meter' } }] },
        ]));
    });
    return out;
  },
};

// ---------------------------------------------------------------------------------------------
// (c) Aliasing: a declared signal frequency at or above half the sampling rate
// ---------------------------------------------------------------------------------------------

const FREQ_KEYS = ['expectedHz', 'expectedFrequencyHz', 'signalHz', 'maxFrequencyHz'];

interface FreqClaim {
  hz: number;
  channels: ChannelCapability[];
  path: string;
  /** Builds the patch that lowers the frequency to `safeHz`, when the manifest sets it directly. */
  lower?: (safeHz: number) => NonNullable<Remedy['patch']>;
  /** Where the frequency comes from, in words, e.g. "the bob passes 2 times a second (...)". */
  why?: string;
  /** Period of one signal cycle that would be slow enough at a given rate, for remedy text. */
  periodFor?: (rateHz: number) => string;
}

const MAX_COMBINATIONS = 256;

/** Models compared with a node: residual pairs and plot overlays. */
function linkedModels(ctx: CompileContext, nodeId: string): string[] {
  const out = new Set<string>();
  const modelOf = (refStr: string): string | undefined => {
    const ref = parseRef(refStr);
    if (ref?.kind === 'model') return ref.id;
    const top = ctx.upstreamNodes(refStr)[0];
    if (top?.op !== 'model_eval') return undefined;
    if (typeof top.params.model === 'string') return top.params.model;
    for (const r of Object.values(top.inputs)) { const m = parseRef(r); if (m?.kind === 'model') return m.id; }
    return undefined;
  };
  const self = `node:${nodeId}`;
  for (const n of ctx.manifest.analysis) {
    if (n.op !== 'residual') continue;
    const refs = Object.values(n.inputs);
    if (!refs.includes(self)) continue;
    for (const r of refs) { const m = r !== self ? modelOf(r) : undefined; if (m) out.add(m); }
  }
  for (const p of ctx.manifest.visualization.plots) {
    if (!p.y.includes(self)) continue;
    for (const o of p.overlays) { const m = modelOf(o); if (m) out.add(m); }
  }
  return [...out];
}

/**
 * Frequencies implied by a period model: evaluate it at every trial condition and turn the shortest period
 * into an event rate (eventsPerCycle / T). Example: a 0.25 m pendulum, T = 1.00 s, 2 passes per period: 2 Hz.
 */
function modelPeriodClaims(ctx: CompileContext): FreqClaim[] {
  const claims: FreqClaim[] = [];
  const conditionValues = new Map<string, number[]>();
  for (const c of ctx.manifest.acquisition.trials.conditions) if (c.values?.length) conditionValues.set(c.variable, c.values);
  ctx.manifest.analysis.forEach((n, i) => {
    if (n.op !== 'period_estimate') return;
    const perCycle = typeof n.params.eventsPerCycle === 'number' && n.params.eventsPerCycle > 0 ? n.params.eventsPerCycle : 1;
    for (const modelId of linkedModels(ctx, n.id)) {
      const model = ctx.models.get(modelId)?.m;
      if (!model || model.output.quantity !== 'time') continue;
      const options: [string, { value: number; unit: string; label?: string }[]][] = [];
      let ok = true;
      for (const [sym, spec] of Object.entries(model.symbols)) {
        const ref = spec.from ? parseRef(spec.from) : undefined;
        const v = ref?.kind === 'var' ? ctx.vars.get(ref.id)?.v : undefined;
        const values = v ? conditionValues.get(v.id) : undefined;
        if (v && values) options.push([sym, values.map((x) => ({ value: x, unit: v.unit, label: `${sym} = ${fmt(x)} ${v.unit}` }))]);
        else if (spec.value !== undefined) options.push([sym, [{ value: spec.value, unit: spec.unit }]]);
        else { ok = false; break; }
      }
      if (!ok || options.reduce((k, [, o]) => k * o.length, 1) > MAX_COMBINATIONS) continue;
      let best: { T: number; at: string[] } | undefined;
      const walk = (k: number, chosen: Record<string, { value: number; unit: string }>, at: string[]) => {
        if (k === options.length) {
          try {
            const T = evaluateQuantity(model.expression, chosen, 's');
            if (Number.isFinite(T) && T > 0 && (!best || T < best.T)) best = { T, at };
          } catch { /* unevaluable model: reported elsewhere */ }
          return;
        }
        const [sym, opts] = options[k]!;
        for (const o of opts) walk(k + 1, { ...chosen, [sym]: o }, o.label ? [...at, o.label] : at);
      };
      walk(0, {}, []);
      if (!best) continue;
      const { T, at } = best;
      const hz = perCycle / T;
      const times = perCycle === 1 ? 'once per period' : `${perCycle} times per period`;
      claims.push({
        hz, channels: ctx.rootChannels(`node:${n.id}`), path: `/analysis/${i}`,
        why: `${model.label} gives T = ${T.toPrecision(3)} s${at.length ? ` at ${at.join(', ')}` : ''}, and "${n.label ?? n.id}" sees ${times}, so the signal repeats ${fmt(hz)} times a second`,
        periodFor: (rate) => `${fmt((2.5 * perCycle) / rate)} s`,
      });
    }
  });
  return claims;
}

function frequencyClaims(ctx: CompileContext): FreqClaim[] {
  const claims: FreqClaim[] = [];
  ctx.manifest.analysis.forEach((n, i) => {
    for (const k of FREQ_KEYS) {
      const hz = n.params[k];
      if (typeof hz !== 'number' || !(hz > 0)) continue;
      claims.push({ hz, channels: ctx.rootChannels(`node:${n.id}`), path: `/analysis/${i}/params/${k}`, lower: (s) => [{ op: 'replace', path: `/analysis/${i}/params/${k}`, value: s }] });
    }
  });
  const measured = new Map<string, ChannelCapability>();
  for (const v of ctx.manifest.variables) {
    if (v.role === 'dependent' || v.role === 'observed') for (const c of ctx.rootChannels(`var:${v.id}`)) measured.set(c.id, c);
  }
  ctx.manifest.acquisition.trials.conditions.forEach((c, i) => {
    const v = ctx.vars.get(c.variable)?.v;
    if (!v || v.quantity !== 'frequency' || !c.values?.length) return;
    let hzValues: number[];
    try { hzValues = c.values.map((x) => convertValue(x, v.unit, 'Hz')); } catch { return; }
    const hz = Math.max(...hzValues);
    claims.push({
      hz, channels: [...measured.values()], path: `/acquisition/trials/conditions/${i}/values`,
      lower: (s) => {
        const kept = c.values!.filter((_, j) => hzValues[j]! < s * 2);
        return [{ op: 'replace', path: `/acquisition/trials/conditions/${i}/values`, value: kept.length ? kept : [convertValue(s, 'Hz', v.unit)] }];
      },
    });
  });
  // Declared range (acquisition.expectedFrequencyHz: { min?, max }), read loosely until every manifest has it.
  const declared = (ctx.manifest.acquisition as { expectedFrequencyHz?: { max?: unknown } }).expectedFrequencyHz;
  if (declared && typeof declared.max === 'number' && declared.max > 0) {
    claims.push({
      hz: declared.max, channels: [...measured.values()], path: '/acquisition/expectedFrequencyHz/max',
      why: `the signal is expected to change up to ${fmt(declared.max)} times a second`,
      periodFor: (rate) => `${fmt(2.5 / rate)} s`,
    });
  }
  claims.push(...modelPeriodClaims(ctx));
  return claims;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The slowest sampling rate the manifest allows for these channels, and where it is declared. */
function declaredRate(ctx: CompileContext, channels: ChannelCapability[]) {
  const ids = new Set(channels.map((c) => c.id));
  const paths: { path: string; value: number }[] = [];
  const reqs = ctx.manifest.apparatus.requires;
  const relevant = reqs.filter((r) => ids.has(ctx.resolved[r.id] ?? '') || r.accepts.some((a) => ids.has(a)));
  reqs.forEach((r, i) => { if ((relevant.length ? relevant.includes(r) : true) && r.minRateHz !== undefined) paths.push({ path: `/apparatus/requires/${i}/minRateHz`, value: r.minRateHz }); });
  const acq = ctx.manifest.acquisition.minRateHz;
  if (acq !== undefined) paths.push({ path: '/acquisition/minRateHz', value: acq });
  if (!paths.length) return undefined;
  const top = paths.reduce((a, b) => (b.value > a.value ? b : a));
  return { value: top.value, path: top.path, paths };
}

const aliasing: RepairRule = {
  id: 'aliasing',
  code: 'SAMPLING_ALIAS',
  recognises: 'a 500 Hz signal sampled at 10 Hz',
  check(ctx) {
    const out: CompilerDiagnostic[] = [];
    for (const claim of frequencyClaims(ctx)) {
      for (const ch of claim.channels) {
        const fs = ch.rateHz;
        if (!fs) continue;
        const nyq = fs / 2;
        const f = claim.hz;
        if (f < nyq) {
          if (f > fs / 4) out.push(diag('warning', 'SAMPLING_MARGINAL', claim.path, `${describeChannel(ch)} takes only ${fmt(fs / f)} samples per cycle of a ${fmt(f)} Hz signal; peaks and timing will be rough.`, [
            { label: `Use a signal below ${fmt(fs / 4)} Hz for clean cycles`, patch: claim.lower?.(niceBelow(fs / 4)) },
          ]));
          continue;
        }
        const alias = Math.abs(f - fs * Math.round(f / fs));
        const looks = alias < 1e-6 ? 'would look like it is not changing at all' : `would show up as a false ${fmt(alias)} Hz signal`;
        const safe = niceBelow(fs / 4);
        const remedies: Remedy[] = [claim.lower
          ? { label: `Use a signal below ${fmt(nyq)} Hz, for example ${fmt(safe)} Hz`, patch: claim.lower(safe) }
          : { label: `Slow the signal down: one cycle must take longer than ${claim.periodFor?.(fs) ?? `${fmt(2.5 / fs)} s`}` }];
        const reqIndex = ctx.manifest.apparatus.requires.findIndex((r) => ctx.resolved[r.id] === ch.id || r.accepts.includes(ch.id));
        const faster = ctx.allChannels().filter(({ channel: c }) => c.id !== ch.id && c.quantity.kind === ch.quantity.kind && (c.rateHz ?? 0) > 2.5 * f);
        for (const { channel: c } of faster) {
          remedies.push({
            label: `Accept ${describeChannel(c)} at ${fmt(c.rateHz!)} Hz, fast enough for ${fmt(f)} Hz`,
            patch: reqIndex >= 0 ? [{ op: 'add', path: `/apparatus/requires/${reqIndex}/accepts/-`, value: c.id }] : undefined,
          });
        }
        if (!faster.length) remedies.push({ label: `Use a channel that samples faster than ${fmt(2 * f)} Hz (${fmt(5 * f)} Hz or more is safer); none is known for this quantity` });
        // Without a station the rate is a documented configuration: a test decides, not the manifest.
        out.push(diag(ctx.station ? 'error' : 'pending-test', 'SAMPLING_ALIAS', claim.path,
          `${ctx.station ? '' : 'On its documented configuration, '}${describeChannel(ch)} samples at ${fmt(fs)} Hz, so it can only follow changes slower than ${fmt(nyq)} Hz. ${claim.why ? `${cap(claim.why)}; that` : `A ${fmt(f)} Hz signal`} ${looks} (aliasing).`, remedies));
      }
      const rate = declaredRate(ctx, claim.channels);
      if (rate && rate.value < 2 * claim.hz) {
        const target = Math.ceil(4 * claim.hz);
        const chRate = claim.channels.map((c) => c.rateHz).find((r): r is number => !!r);
        const remedies: Remedy[] = [{
          label: `Raise the minimum rate to ${target} Hz${chRate ? ` (the channel gives about ${fmt(chRate)} Hz)` : ''}`,
          patch: rate.paths.filter((p) => p.value < target).map((p) => ({ op: 'replace' as const, path: p.path, value: target })),
        }];
        remedies.push({ label: `Or keep ${fmt(rate.value)} Hz and slow the signal down: one cycle must take longer than ${claim.periodFor?.(rate.value) ?? `${fmt(2.5 / rate.value)} s`}` });
        out.push(diag('error', 'SAMPLING_ALIAS', rate.path,
          `The plan allows sampling as slow as ${fmt(rate.value)} Hz, but ${claim.why ?? `the signal changes ${fmt(claim.hz)} times a second`}. That needs more than ${fmt(2 * claim.hz)} Hz, otherwise the measured rhythm is false (aliasing).`, remedies));
      }
    }
    return out;
  },
};

// ---------------------------------------------------------------------------------------------
// (d) Measurement context: a sensor's own temperature is not the room's
// ---------------------------------------------------------------------------------------------

const RE_DIE = /\bdie\b|\bchip\b|internal|on-?board|junction|self-?heat|\bimu\b/i;
const RE_ENV = /room|\bair\b|ambient|environment|outdoor|outside|weather|classroom|water|liquid|body|surface/i;
const isDieTemperature = (c: ChannelCapability) =>
  c.quantity.kind === 'temperature' && RE_DIE.test([c.id.replace(/[._]/g, ' '), c.label, c.quantity.semantics ?? '', ...(c.cautions ?? [])].join(' '));

const measurementContext: RepairRule = {
  id: 'measurement-context',
  code: 'MEASUREMENT_CONTEXT',
  recognises: 'room temperature from an IMU die temperature',
  check(ctx) {
    const out: CompilerDiagnostic[] = [];
    ctx.manifest.variables.forEach((v, i) => {
      if (v.quantity !== 'temperature' && v.quantity !== 'temperature-difference') return;
      const temps = ctx.rootChannels(`var:${v.id}`).filter((c) => c.quantity.kind === 'temperature');
      const die = temps.filter(isDieTemperature);
      if (!die.length || die.length !== temps.length) return;
      // The id is an identifier, not a claim: judge the context from the label and description.
      const text = `${v.label} ${v.description ?? ''}`;
      if (RE_DIE.test(text) && !RE_ENV.test(text)) return;
      const ch = die[0]!;
      const remedies: Remedy[] = [];
      for (const { channel } of ctx.allChannels()) {
        if (channel.quantity.kind !== 'temperature' || isDieTemperature(channel)) continue;
        const reqId = uniqueId('air_temperature', ctx.manifest.apparatus.requires.map((r) => r.id));
        remedies.push({
          label: `Use ${describeChannel(channel)}, which measures the air`,
          patch: [
            { op: 'add', path: '/apparatus/requires/-', value: { id: reqId, accepts: [channel.id], why: 'Measures the air temperature around the station.' } },
            ...(v.source.kind === 'channel' ? [{ op: 'replace' as const, path: `/variables/${i}/source`, value: { kind: 'channel', capability: reqId } }] : []),
          ],
        });
      }
      remedies.push({ label: 'Read a thermometer by hand', patch: [{ op: 'replace', path: `/variables/${i}/source`, value: { kind: 'manual', instrument: 'thermometer' } }] });
      remedies.push({ label: `Rename it to what is measured: "${ch.label}"`, patch: [{ op: 'replace', path: `/variables/${i}/label`, value: ch.label }] });
      const claimsEnv = RE_ENV.test(text);
      out.push(diag(claimsEnv ? 'error' : 'warning', 'MEASUREMENT_CONTEXT', `/variables/${i}`,
        `"${v.label}" comes from ${describeChannel(ch)}, the temperature of the sensor chip itself. It runs warmer than the ${claimsEnv ? 'room' : 'surroundings'} and lags behind changes, so it is not ${claimsEnv ? 'the room temperature' : 'a reliable surroundings temperature'}.`, remedies));
    });
    return out;
  },
};

// ---------------------------------------------------------------------------------------------
// (e) Acceleration by differentiating noisy position twice
// ---------------------------------------------------------------------------------------------

const isSmoothedDerivative = (n: AnalysisNode) =>
  Object.entries(n.params).some(([k, val]) => /smooth|window|savgol|span/i.test(k) && (typeof val === 'number' ? val > 1 : !!val && val !== 'none')) ||
  (typeof n.params.method === 'string' && /savitzky|savgol|fit|smooth/i.test(n.params.method));

const noisyDerivative: RepairRule = {
  id: 'noisy-derivative',
  code: 'NOISY_DERIVATIVE',
  recognises: 'acceleration from numerically differentiating a noisy position signal',
  check(ctx) {
    const out: CompilerDiagnostic[] = [];
    const accelDim = unitDim('m/s^2')!;
    ctx.manifest.analysis.forEach((n, i) => {
      if (n.op !== 'derivative' || isSmoothedDerivative(n)) return;
      const inputs = Object.entries(n.inputs);
      const upstream = inputs.flatMap(([, r]) => ctx.upstreamNodes(r));
      if (upstream.some((u) => SMOOTHING_OPS.has(u.op) || (u.op === 'derivative' && isSmoothedDerivative(u)))) return;
      const inner = upstream.find((u) => u.op === 'derivative');
      const unit = ctx.nodeInfo.get(n.id)?.unit;
      const ud = unit ? unitDim(unit) : undefined;
      const feedsAccel = ctx.manifest.variables.some((v) => v.source.kind === 'derived' && v.source.node === n.id && (v.quantity === 'acceleration' || v.quantity === 'acceleration-g'));
      const isAccel = (ud && dimEq(ud, accelDim)) || feedsAccel;
      if (!inner && !isAccel) return;
      const first = inner ?? n;
      const fi = ctx.nodes.get(first.id)!.i;
      const [inName, inRef] = Object.entries(first.inputs)[0] ?? [];
      const ch = inRef ? ctx.rootChannels(inRef)[0] : undefined;
      let estimate = '';
      if (ch?.resolution && ch.rateHz && (inner || isAccel)) {
        // Central second difference: sigma_a = sqrt(6) * sigma_x * fs^2
        const sa = Math.sqrt(6) * ch.resolution * ch.rateHz ** 2;
        estimate = ` With ${ch.resolution} ${ch.quantity.unit} steps at ${ch.rateHz} Hz, the noise alone is about ${fmt(sa)} ${ch.quantity.unit}/s^2.`;
      }
      const remedies: Remedy[] = [];
      if (inName && inRef && parseRef(inRef)) {
        const newId = uniqueId(`${first.id}_smoothed`, ctx.nodes.keys());
        remedies.push({
          label: 'Smooth the position with a moving median before differentiating',
          patch: [
            { op: 'add', path: '/analysis/-', value: { id: newId, op: 'moving_median', label: 'Smoothed position', inputs: { [paramKeyInput()]: inRef }, params: { [paramKey('moving_median', /size|window/i, 'size')]: 5 } } },
            { op: 'replace', path: `/analysis/${fi}/inputs/${inName}`, value: `node:${newId}` },
          ],
        });
      }
      remedies.push({ label: 'Fit a straight line to velocity against time and use its slope as the acceleration' });
      for (const { channel } of ctx.allChannels()) {
        if (channel.quantity.kind !== 'acceleration' && channel.quantity.kind !== 'acceleration-g') continue;
        remedies.push({
          label: `Measure acceleration directly with ${describeChannel(channel)}`,
          patch: [{ op: 'add', path: '/apparatus/requires/-', value: { id: uniqueId('acceleration', ctx.manifest.apparatus.requires.map((r) => r.id)), accepts: [channel.id], why: 'Measures acceleration directly.' } }],
        });
      }
      out.push(diag('warning', 'NOISY_DERIVATIVE', `/analysis/${i}`,
        `"${n.label ?? n.id}" ${inner ? 'differentiates a signal twice' : 'gets acceleration by differentiating'} without smoothing. Each step amplifies sensor noise, so the result will be very noisy.${estimate}`, remedies));
    });
    return out;
  },
};

/** Input name used by moving_median in @together/operators (first declared input), else "signal". */
function paramKeyInput(): string {
  return getOperator('moving_median')?.inputs[0]?.name ?? 'signal';
}

/** The repair rules, run by compile() after the structural checks. */
export const REPAIRS: RepairRule[] = [unobservableDimensions, uncalibratedAbsolute, aliasing, measurementContext, noisyDerivative];
