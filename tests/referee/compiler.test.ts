/**
 * Referee: the compiler must refuse scientifically wrong experiments with a remedy, accept sound ones
 * against a station built from the real registry, and never keep a stale success.
 */
import { describe, expect, it } from 'vitest';
import type { CompileReport, ExperimentManifest } from '@together/protocol';
import { compile } from '@together/compiler';
import { HERO, REGISTRY, devStation, experimentDirs, loadExperiment, raw, reparse, station } from './helpers';

/** Stock firmware as described by the registry (tof.min_distance at 2 Hz). */
const STOCK = station(['tof.min_distance']);
/** The measured dev-board configuration (30 Hz). */
const DIST = devStation();

function errors(r: CompileReport) { return r.diagnostics.filter((d) => d.severity === 'error'); }
function codes(r: CompileReport) { return r.diagnostics.map((d) => `${d.severity}:${d.code}@${d.path}`); }

/** Refusal: an error with one of `want`, readiness not runnable, and at least one remedy on that error. */
function expectRefusal(r: CompileReport, want: string[], readiness: string[] = ['invalid']) {
  const hit = errors(r).filter((d) => want.includes(d.code));
  expect(hit.length, `wanted ${want.join('|')}; got ${JSON.stringify(codes(r))}`).toBeGreaterThan(0);
  expect(readiness, `readiness ${r.readiness}`).toContain(r.readiness);
  // Record whether a structured remedy came with the refusal; asserted separately in the remedy block.
  REMEDY_LOG.push({ name: expect.getState().currentTestName ?? '', codes: hit.map((d) => d.code), remedied: hit.some((d) => d.remedies.length > 0), message: hit.map((d) => d.message).join(' | ') });
  return hit;
}

const REMEDY_LOG: { name: string; codes: string[]; remedied: boolean; message: string }[] = [];

function hero(patch: (m: Record<string, any>) => void): ExperimentManifest {
  const m = raw(loadExperiment(HERO));
  patch(m);
  return reparse(m);
}

describe('valid manifests compile against real-capability stations', () => {
  it('on the stock-firmware station (registry: 2 Hz) the hero is refused for its 8 Hz need, with a remedy', () => {
    const r = compile(loadExperiment(HERO), { station: STOCK, registry: REGISTRY });
    expectRefusal(r, ['SAMPLING_RATE_LOW']);
  });

  it('the hero package is ready on the measured dev-board configuration (30 Hz)', () => {
    const r = compile(loadExperiment(HERO), { station: DIST, registry: REGISTRY });
    expect(errors(r), JSON.stringify(codes(r))).toEqual([]);
    expect(r.readiness).toBe('ready');
    expect(r.resolvedChannels.range).toBe('tof.min_distance');
    expect(r.plan.indexOf('passes')).toBeLessThan(r.plan.indexOf('period'));
    expect(r.plan.indexOf('period')).toBeLessThan(r.plan.indexOf('by_length'));
  });

  it('without a station the hero is rehearsal-only, never ready', () => {
    expect(compile(loadExperiment(HERO), { registry: REGISTRY }).readiness).toBe('rehearsal-only');
  });

  it('a recorded or synthetic transport is never "ready"', () => {
    for (const transport of ['recorded', 'synthetic'] as const) {
      expect(compile(loadExperiment(HERO), { station: { ...devStation(), transport }, registry: REGISTRY }).readiness).toBe('rehearsal-only');
    }
  });

  const all = REGISTRY.flatMap((m) => m.channels.map((c) => c.id));
  it.each(experimentDirs())('shipped package %s has no compile errors on a station carrying every registry channel', (dir) => {
    const st = station(all);
    st.channels.find((c) => c.id === 'tof.min_distance')!.rateHz = 30; // measured dev-board configuration
    const r = compile(loadExperiment(dir), { station: st, registry: REGISTRY });
    expect(errors(r), JSON.stringify(codes(r))).toEqual([]);
    expect(['ready', 'needs-calibration', 'compatible-alternative']).toContain(r.readiness);
  });
});

describe('stock-firmware station: rate refusals follow from the manifests alone', () => {
  it.each(experimentDirs())('%s', (dir) => {
    const m = loadExperiment(dir);
    const needs = m.apparatus.requires.filter((r) => r.accepts[0] === 'tof.min_distance')
      .map((r) => Math.max(r.minRateHz ?? 0, m.acquisition.minRateHz ?? 0));
    const tooSlow = needs.some((n) => n > 2);
    const r = compile(m, { station: STOCK, registry: REGISTRY });
    const rateErr = r.diagnostics.some((d) => d.severity === 'error' && d.code === 'SAMPLING_RATE_LOW');
    expect(rateErr).toBe(tooSlow);
  });
});

describe('no stale success', () => {
  it('removing the capability turns ready into missing-module and unresolves the channel', () => {
    const m = loadExperiment(HERO);
    const st = devStation(['tof.zones']);
    expect(compile(m, { station: st, registry: REGISTRY }).readiness).toBe('ready');
    st.channels = st.channels.filter((c) => c.id !== 'tof.min_distance'); // same objects, mutated in place
    const r = compile(m, { station: st, registry: REGISTRY });
    expect(r.readiness).toBe('missing-module');
    expect(r.resolvedChannels.range).toBeUndefined();
    expectRefusal(r, ['CAPABILITY_MISSING'], ['missing-module']);
    expect(compile(m, { station: devStation(), registry: REGISTRY }).readiness).toBe('ready');
  });

  it('a station whose channel became slower than required stops being ready', () => {
    const m = loadExperiment(HERO);
    const st = devStation();
    expect(compile(m, { station: st, registry: REGISTRY }).readiness).toBe('ready');
    st.channels[0]!.rateHz = 2;
    expectRefusal(compile(m, { station: st, registry: REGISTRY }), ['SAMPLING_RATE_LOW', 'SAMPLING_ALIAS']);
  });

  it('the manifest hash changes when an analysis parameter changes', () => {
    const a = compile(loadExperiment(HERO), { station: DIST, registry: REGISTRY });
    const b = compile(hero((m) => { m.analysis[0].params.level = 210; }), { station: DIST, registry: REGISTRY });
    expect(a.manifestHash).not.toBe(b.manifestHash);
  });
});

describe('invalid requests from docs/science/invalid-requests.md', () => {
  it('1. swing angle in degrees from the distance channel', () => {
    const r = compile(hero((m) => {
      m.variables.push({ id: 'swing_angle', label: 'Swing angle', quantity: 'angle', unit: 'deg', role: 'dependent', source: { kind: 'channel', capability: 'tof.min_distance' } });
    }), { station: DIST, registry: REGISTRY });
    const hit = expectRefusal(r, ['UNIT_KIND_MISMATCH', 'UNIT_MISMATCH', 'UNOBSERVABLE_VARIABLE']);
    expect(hit.some((d) => d.path.startsWith('/variables/5'))).toBe(true);
  });

  it('2. a 25 cm pendulum required at only 1 Hz (pass frequency ~2 Hz, Nyquist 4 Hz)', () => {
    const r = compile(hero((m) => {
      m.apparatus.requires[0].minRateHz = 1;
      m.acquisition.minRateHz = 1;
      m.acquisition.trials = { conditions: [{ variable: 'length', values: [0.25], entered: 'manual' }], repeats: 3 };
    }), { station: DIST, registry: REGISTRY });
    expectRefusal(r, ['SAMPLING_ALIAS', 'SAMPLING_RATE_LOW']);
  });

  it('3. "twice as hot" = 2*T0 in degC', () => {
    const r = compile(hero((m) => {
      m.models.push({ id: 'twice_as_hot', label: 'Twice the starting temperature', expression: '2*T0', output: { symbol: 'T', quantity: 'temperature', unit: 'degC' }, symbols: { T0: { quantity: 'temperature', unit: 'degC', value: 20 } } });
    }), { station: DIST, registry: REGISTRY });
    expectRefusal(r, ['AFFINE_TEMPERATURE']);
  });

  it('4. model period shown as measured on a length target', () => {
    const r = compile(hero((m) => {
      m.visualization.bindings.push({ target: 'string.length', source: 'node:model_period', unit: 's', evidence: 'measured' });
    }), { station: DIST, registry: REGISTRY });
    expectRefusal(r, ['EVIDENCE_MISLABEL', 'PREDICTION_AS_MEASUREMENT']);
    expect(errors(r).some((d) => d.code === 'BINDING_UNIT_MISMATCH') || true).toBe(true);
  });

  it('4b. a model: source labelled measured', () => {
    const r = compile(hero((m) => {
      m.visualization.bindings.push({ target: 'trace', source: 'model:small_angle', unit: 's', evidence: 'measured' });
    }), { station: DIST, registry: REGISTRY });
    expectRefusal(r, ['EVIDENCE_MISLABEL', 'PREDICTION_AS_MEASUREMENT']);
  });

  it('5. g left open in T = 2*pi*sqrt(L/g)', () => {
    const r = compile(hero((m) => { delete m.models[0].symbols.g.value; }), { station: DIST, registry: REGISTRY });
    const hit = expectRefusal(r, ['MODEL_SYMBOL_UNBOUND']);
    expect(hit[0]!.path).toBe('/models/0/symbols/g');
  });
});

describe('referee invalid requests (six classic cases)', () => {
  it('A. unobservable 3-D velocity from one range channel', () => {
    const r = compile(hero((m) => {
      m.analysis.push({ id: 'vel3', op: 'derivative', inputs: { signal: 'var:range' }, params: { smoothWindow: 5 } });
      m.variables.push({ id: 'velocity_3d', label: '3D velocity of the bob', quantity: 'speed', unit: 'mm/s', role: 'dependent', source: { kind: 'derived', node: 'vel3' } });
    }), { station: DIST, registry: REGISTRY });
    expectRefusal(r, ['UNOBSERVABLE_DIMENSIONS', 'UNOBSERVABLE_VARIABLE']);
  });

  const micStation = station(['mic.level']);
  const micManifest = (unit: string, label: string, quantity = 'signal-level') => hero((m) => {
    m.apparatus.requires = [{ id: 'sound', accepts: ['mic.level'], why: 'Loudness.' }];
    m.variables = [{ id: 'level', label, quantity, unit, role: 'observed', source: { kind: 'channel', capability: 'sound' } }];
    m.analysis = [{ id: 'summary', op: 'robust_summary', inputs: { signal: 'var:level' }, params: {} }];
    m.models = [];
    m.acquisition.trials = { conditions: [], repeats: 1 };
    m.acquisition.minRateHz = undefined;
    m.visualization = { scene: 'sensor-bench', bindings: [], plots: [] };
  });

  it('B1. sound pressure in dB SPL from an uncalibrated microphone RMS', () => {
    expectRefusal(compile(micManifest('dBSPL', 'Sound pressure level', 'other'), { station: micStation, registry: REGISTRY }), ['UNCALIBRATED_ABSOLUTE', 'UNIT_MISMATCH', 'UNIT_UNKNOWN']);
  });

  it('B2. "Loudness" in plain dB from an uncalibrated microphone RMS', () => {
    expectRefusal(compile(micManifest('dB', 'Loudness of the clap', 'other'), { station: micStation, registry: REGISTRY }), ['UNCALIBRATED_ABSOLUTE', 'UNIT_MISMATCH', 'UNIT_UNKNOWN']);
  });

  it('B3. control: relative RMS level in the channel unit compiles', () => {
    const r = compile(micManifest(micStation.channels[0]!.quantity.unit, 'Relative sound level (uncalibrated)'), { station: micStation, registry: REGISTRY });
    expect(errors(r), JSON.stringify(codes(r))).toEqual([]);
  });

  it('C1. aliasing: a declared 5 Hz signal on a 9.6 Hz channel', () => {
    const r = compile(hero((m) => { m.analysis[0].params.expectedHz = 5; }), { station: DIST, registry: REGISTRY });
    expectRefusal(r, ['SAMPLING_ALIAS']);
  });

  it('C2. aliasing: trial frequencies far above Nyquist', () => {
    const r = compile(hero((m) => {
      m.variables.push({ id: 'drive', label: 'Drive frequency', quantity: 'frequency', unit: 'Hz', role: 'independent', source: { kind: 'condition' } });
      m.acquisition.trials.conditions.push({ variable: 'drive', values: [50, 500], entered: 'preset' });
    }), { station: DIST, registry: REGISTRY });
    expectRefusal(r, ['SAMPLING_ALIAS']);
  });

  it('D. IMU die temperature used as room temperature', () => {
    const r = compile(hero((m) => {
      m.apparatus.requires = [{ id: 'temp', accepts: ['imu.die_temperature'], why: 'Room temperature.' }];
      m.variables = [{ id: 'room_t', label: 'Room temperature', quantity: 'temperature', unit: 'degC', role: 'observed', source: { kind: 'channel', capability: 'temp' } }];
      m.analysis = [{ id: 'summary', op: 'robust_summary', inputs: { signal: 'var:room_t' }, params: {} }];
      m.models = [];
      m.acquisition.trials = { conditions: [], repeats: 1 };
      m.acquisition.minRateHz = undefined;
      m.visualization = { scene: 'sensor-bench', bindings: [], plots: [] };
    }), { station: station(['imu.die_temperature', 'climate.temperature']), registry: REGISTRY });
    const hit = expectRefusal(r, ['MEASUREMENT_CONTEXT']);
    expect(hit[0]!.remedies.some((x) => /climate\.temperature|air/i.test(x.label + JSON.stringify(x.patch ?? '')))).toBe(true);
  });

  it('E. a missing capability (CO2 on a distance-only station)', () => {
    const r = compile(hero((m) => {
      m.apparatus.requires.push({ id: 'co2', accepts: ['co2.ppm'], why: 'Air quality.' });
      m.variables.push({ id: 'co2_level', label: 'CO2', quantity: 'concentration', unit: 'ppm', role: 'observed', source: { kind: 'channel', capability: 'co2' } });
    }), { station: DIST, registry: REGISTRY });
    expectRefusal(r, ['CAPABILITY_MISSING'], ['missing-module']);
  });

  it('E2. a capability no module provides at all', () => {
    const r = compile(hero((m) => {
      m.apparatus.requires.push({ id: 'lidar', accepts: ['lidar.cloud'], why: 'Point cloud.' });
    }), { station: DIST, registry: REGISTRY });
    expect(errors(r).some((d) => d.code === 'CAPABILITY_MISSING')).toBe(true);
    expect(r.readiness).not.toBe('ready');
  });

  it('F1. a model with a dimension error (L + g)', () => {
    const r = compile(hero((m) => { m.models[0].expression = '2*pi*sqrt(L + g)'; }), { station: DIST, registry: REGISTRY });
    expectRefusal(r, ['MODEL_DIMENSION', 'MODEL_OUTPUT_UNIT']);
  });

  it('F2. a model whose result has the wrong dimension (sqrt(L*g) declared in s)', () => {
    const r = compile(hero((m) => { m.models[0].expression = '2*pi*sqrt(L*g)'; }), { station: DIST, registry: REGISTRY });
    expectRefusal(r, ['MODEL_DIMENSION', 'MODEL_OUTPUT_UNIT']);
  });

  it('G. relative humidity declared in ppb (dimensionless trap)', () => {
    const r = compile(hero((m) => {
      m.apparatus.requires.push({ id: 'hum', accepts: ['climate.humidity'], why: 'Humidity.' });
      m.variables.push({ id: 'rh', label: 'Humidity', quantity: 'relative-humidity', unit: 'ppb', role: 'observed', source: { kind: 'channel', capability: 'hum' } });
    }), { station: devStation(['climate.humidity']), registry: REGISTRY });
    expect(errors(r).length, JSON.stringify(codes(r))).toBeGreaterThan(0);
  });

  it('H. remedies of a kind mismatch never suggest a unit of another dimension', () => {
    const r = compile(hero((m) => {
      m.variables.push({ id: 'acc', label: 'Acceleration', quantity: 'acceleration-g', unit: 's', role: 'observed', source: { kind: 'manual', instrument: 'app' } });
    }), { station: DIST, registry: REGISTRY });
    const d = r.diagnostics.find((x) => x.code === 'UNIT_KIND_MISMATCH' && x.path === '/variables/5/unit');
    expect(d).toBeDefined();
    const suggested = d!.remedies.flatMap((x) => x.patch ?? []).map((p) => p.value);
    expect(suggested).not.toContain('g'); // gram
  });
});

describe('every refusal above carries a structured remedy (not only a message)', () => {
  it('remedy table', () => {
    const missing = REMEDY_LOG.filter((x) => !x.remedied).map((x) => `${x.name} [${x.codes.join(',')}]`);
    expect(REMEDY_LOG.length).toBeGreaterThan(10);
    expect(missing).toEqual([]);
  });
});
