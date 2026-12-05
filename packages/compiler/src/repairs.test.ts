import { describe, expect, it } from 'vitest';
import type { CompileReport, ExperimentManifest, Remedy } from '@together/protocol';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile } from './compile';
import { parseManifest } from './parse';
import { REPAIRS } from './repairs';
import { IMU_ACCEL, IMU_TEMP, MIC_LEVEL, MIN_DISTANCE, REGISTRY, ZONES, manifest, station } from './testkit';

const find = (r: CompileReport, code: string) => r.diagnostics.find((d) => d.code === code);

/** Minimal RFC 6902 subset (add/replace/remove) to prove that a remedy's patch really fixes the manifest. */
function applyPatch(m: ExperimentManifest, patch: NonNullable<Remedy['patch']>): ExperimentManifest {
  const doc = JSON.parse(JSON.stringify(m));
  for (const op of patch) {
    const parts = op.path.split('/').slice(1).map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));
    const last = parts.pop()!;
    const parent = parts.reduce((o, k) => o[k], doc);
    if (Array.isArray(parent)) {
      if (op.op === 'add') last === '-' ? parent.push(op.value) : parent.splice(Number(last), 0, op.value);
      else if (op.op === 'replace') parent[Number(last)] = op.value;
      else parent.splice(Number(last), 1);
    } else if (op.op === 'remove') delete parent[last];
    else parent[last] = op.value;
  }
  return doc;
}

describe('REPAIRS table', () => {
  it('covers the five classic invalid requests', () => {
    expect(REPAIRS.map((r) => r.code)).toEqual(['UNOBSERVABLE_DIMENSIONS', 'UNCALIBRATED_ABSOLUTE', 'SAMPLING_ALIAS', 'MEASUREMENT_CONTEXT', 'NOISY_DERIVATIVE']);
  });
});

describe('(a) 3D velocity from a single range channel', () => {
  const m = manifest((raw) => {
    raw.variables[1].label = '3D velocity of the cart';
    raw.analysis[1].params = { axes: ['x', 'y', 'z'] };
  });
  const st = station();
  const r = compile(m, { station: st, registry: REGISTRY });
  const d = find(r, 'UNOBSERVABLE_DIMENSIONS')!;

  it('is an error that explains what cannot be recovered', () => {
    expect(d.severity).toBe('error');
    expect(d.path).toBe('/variables/1');
    expect(d.message).toBe(
      '"3D velocity of the cart" asks for motion in 3 independent directions, but the distance sensor (tof.min_distance) only measures how far the target is along its axis: 1 of 3. ' +
      'The sideways and vertical parts cannot be recovered from this data. ' +
      'Feasible instead: radial speed (towards or away from the sensor), assuming the target moves on a straight line along the sensor axis, or add measurements that observe the other directions.',
    );
    expect(r.readiness).toBe('invalid');
  });

  it('offers a constrained 1-D path that compiles cleanly', () => {
    const fix = d.remedies[0]!;
    expect(fix.label).toMatch(/along the sensor axis/);
    const fixed = applyPatch(m, fix.patch!);
    expect(fix.label).toBe('Measure radial speed along the sensor axis (assumes straight-line motion towards or away from the sensor)');
    expect(fixed.variables[1]!.label).toBe('Velocity of the cart along the sensor axis');
    // The assumption that makes the radial reading valid travels with the experiment.
    expect(fixed.variables[1]!.description).toBe('Radial component only: assumes the target moves on a straight line along the sensor axis.');
    expect(fixed.apparatus.setup.at(-1)!.text).toMatch(/one straight line/);
    const again = compile(fixed, { station: st, registry: REGISTRY });
    expect(find(again, 'UNOBSERVABLE_DIMENSIONS')).toBeUndefined();
    expect(again.readiness).toBe('ready');
  });

  it('offers other sensors that see more directions', () => {
    const labels = d.remedies.map((x) => x.label);
    expect(labels).toContain('Use Distance zones 8x8 (tof.zones) for a coarse 3-D position (needs grid_to_points)');
    expect(labels.some((l) => l.startsWith('Use Acceleration (imu.accel)') && l.includes('drifts'))).toBe(true);
  });

  it('does not fire for a 1-D velocity', () => {
    expect(find(compile(manifest(), { station: st, registry: REGISTRY }), 'UNOBSERVABLE_DIMENSIONS')).toBeUndefined();
  });
});

describe('(b) sound pressure in dB from an uncalibrated microphone RMS', () => {
  const m = manifest((raw) => {
    raw.apparatus.requires = [{ id: 'sound', accepts: ['mic.level'], why: 'Hears the bell.' }];
    raw.variables = [
      { id: 'loudness', label: 'Sound pressure level', quantity: 'other', unit: 'dB SPL', role: 'dependent', source: { kind: 'derived', node: 'level' } },
    ];
    raw.analysis = [{ id: 'level', op: 'robust_summary', inputs: { signal: 'channel:sound' }, params: {} }];
    raw.visualization = { scene: 'sensor-bench', bindings: [], plots: [] };
  });
  const st = station([MIC_LEVEL]);
  const r = compile(m, { station: st, registry: REGISTRY });
  const d = find(r, 'UNCALIBRATED_ABSOLUTE')!;

  it('explains that an uncalibrated level is only relative', () => {
    expect(d.severity).toBe('error');
    expect(d.message).toMatch(/absolute sound level \(dB SPL\), but Microphone RMS level \(mic\.level\) is an uncalibrated relative level/);
  });

  it('offers relative signal level, which then compiles cleanly', () => {
    const fix = d.remedies[0]!;
    expect(fix.label).toMatch(/relative signal level/);
    const fixed = applyPatch(m, fix.patch!);
    expect(fixed.variables[0]).toMatchObject({ quantity: 'signal-level', unit: 'counts', label: 'Relative sound level (uncalibrated)' });
    const again = compile(fixed, { station: st, registry: REGISTRY });
    expect(again.diagnostics.filter((x) => x.severity === 'error')).toEqual([]);
  });

  it('is satisfied once the microphone is calibrated', () => {
    const cal = compile(m, { station: station([MIC_LEVEL], { calibrations: ['mic.level:spl-2026-12-01'] }), registry: REGISTRY });
    expect(find(cal, 'UNCALIBRATED_ABSOLUTE')).toBeUndefined();
  });
});

describe('(c) 500 Hz signal at 10 Hz sampling', () => {
  const m = manifest((raw) => {
    raw.variables.push({ id: 'drive', label: 'Vibration frequency', quantity: 'frequency', unit: 'Hz', role: 'independent', source: { kind: 'condition' } });
    raw.acquisition.trials.conditions = [{ variable: 'drive', values: [500], entered: 'preset' }];
  });

  it('explains aliasing at exactly 10 Hz: the signal would look constant', () => {
    const r = compile(m, { station: station([{ ...MIN_DISTANCE, rateHz: 10 }]), registry: REGISTRY });
    const d = find(r, 'SAMPLING_ALIAS')!;
    expect(d.severity).toBe('error');
    expect(d.path).toBe('/acquisition/trials/conditions/0/values');
    expect(d.message).toBe('Nearest distance (tof.min_distance) samples at 10 Hz, so it can only follow changes slower than 5 Hz. A 500 Hz signal would look like it is not changing at all (aliasing).');
    expect(d.remedies[0]).toEqual({ label: 'Use a signal below 5 Hz, for example 2 Hz', patch: [{ op: 'replace', path: '/acquisition/trials/conditions/0/values', value: [2] }] });
    expect(d.remedies[1]!.label).toMatch(/faster than 1000 Hz/);
  });

  it('names the false frequency at the measured 9.5 Hz', () => {
    const d = find(compile(m, { station: station(), registry: REGISTRY }), 'SAMPLING_ALIAS')!;
    expect(d.message).toMatch(/would show up as a false 3\.5 Hz signal/);
  });

  it('offers a faster channel when the registry has one', () => {
    const fast = { ...MIN_DISTANCE, id: 'laser.range', label: 'Laser range', rateHz: 5000 };
    const d = find(compile(m, { station: station([{ ...MIN_DISTANCE, rateHz: 10 }, fast]), registry: REGISTRY }), 'SAMPLING_ALIAS')!;
    expect(d.remedies[1]).toEqual({ label: 'Accept Laser range (laser.range) at 5000 Hz, fast enough for 500 Hz', patch: [{ op: 'add', path: '/apparatus/requires/0/accepts/-', value: 'laser.range' }] });
  });

  it('checks expected frequencies declared on analysis steps, and the lower-frequency fix clears it', () => {
    const m2 = manifest((raw) => { raw.analysis[0].params = { expectedHz: 500 }; });
    const st = station([{ ...MIN_DISTANCE, rateHz: 10 }]);
    const d = find(compile(m2, { station: st, registry: REGISTRY }), 'SAMPLING_ALIAS')!;
    expect(d.path).toBe('/analysis/0/params/expectedHz');
    const fixed = applyPatch(m2, d.remedies[0]!.patch!);
    const again = compile(fixed, { station: st, registry: REGISTRY });
    expect(find(again, 'SAMPLING_ALIAS')).toBeUndefined();
    expect(find(again, 'SAMPLING_MARGINAL')).toBeUndefined();
  });

  it('warns when a signal is below Nyquist but has few samples per cycle', () => {
    const m3 = manifest((raw) => { raw.analysis[0].params = { expectedHz: 3 }; });
    expect(find(compile(m3, { station: station([{ ...MIN_DISTANCE, rateHz: 10 }]), registry: REGISTRY }), 'SAMPLING_MARGINAL')?.severity).toBe('warning');
  });
});

describe('(d) room temperature from IMU die temperature', () => {
  const m = manifest((raw) => {
    raw.apparatus.requires = [{ id: 'temp', accepts: ['imu.temperature'], why: 'Temperature.' }];
    raw.variables = [{ id: 'room_temp', label: 'Room temperature', quantity: 'temperature', unit: 'degC', role: 'observed', source: { kind: 'channel', capability: 'temp' } }];
    raw.analysis = [];
    raw.visualization = { scene: 'sensor-bench', bindings: [], plots: [] };
  });
  const st = station([IMU_ACCEL, IMU_TEMP]);
  const r = compile(m, { station: st, registry: REGISTRY });
  const d = find(r, 'MEASUREMENT_CONTEXT')!;

  it('is a measurement-context error', () => {
    expect(d.severity).toBe('error');
    expect(d.path).toBe('/variables/0');
    expect(d.message).toMatch(/comes from IMU chip temperature \(imu\.temperature\), the temperature of the sensor chip itself/);
    expect(r.readiness).toBe('invalid');
  });

  it('offers an air temperature channel, a thermometer, or an honest name', () => {
    expect(d.remedies[0]!.label).toBe('Use Air temperature (env.temperature), which measures the air');
    const fixed = applyPatch(m, d.remedies[0]!.patch!);
    expect(find(compile(fixed, { station: station([IMU_TEMP, { ...REGISTRY[3]!.channels[0]! }]), registry: REGISTRY }), 'MEASUREMENT_CONTEXT')).toBeUndefined();
    expect(d.remedies.map((x) => x.label)).toContain('Read a thermometer by hand');
    const renamed = applyPatch(m, d.remedies.at(-1)!.patch!);
    expect(find(compile(renamed, { station: st, registry: REGISTRY }), 'MEASUREMENT_CONTEXT')).toBeUndefined();
  });
});

describe('(e) acceleration from noisy numerical differentiation', () => {
  const m = manifest((raw) => {
    raw.analysis = [
      { id: 'velocity', op: 'derivative', inputs: { signal: 'var:distance' }, params: {} },
      { id: 'accel', op: 'derivative', inputs: { signal: 'node:velocity' }, params: {} },
    ];
    raw.variables.push({ id: 'acceleration', label: 'Acceleration of the cart', quantity: 'acceleration', unit: 'mm/s^2', role: 'dependent', source: { kind: 'derived', node: 'accel' } });
  });
  const r = compile(m, { station: station(), registry: REGISTRY });
  const d = find(r, 'NOISY_DERIVATIVE')!;

  it('is a warning, not an error, with a noise estimate', () => {
    expect(d.severity).toBe('warning');
    expect(d.path).toBe('/analysis/1');
    expect(d.message).toMatch(/differentiates a signal twice without smoothing/);
    expect(d.message).toMatch(/about 221 mm\/s\^2/);
    expect(r.diagnostics.filter((x) => x.severity === 'error')).toEqual([]);
    expect(r.readiness).toBe('ready');
  });

  it('offers smoothing before the first derivative, which clears the warning', () => {
    const fix = d.remedies[0]!;
    const fixed = applyPatch(m, fix.patch!);
    expect(fixed.analysis[0]!.inputs.signal).toBe('node:velocity_smoothed');
    const again = compile(fixed, { station: station(), registry: REGISTRY });
    expect(find(again, 'NOISY_DERIVATIVE')).toBeUndefined();
    expect(again.diagnostics.filter((x) => x.severity === 'error')).toEqual([]);
    expect(again.plan.indexOf('velocity_smoothed')).toBeLessThan(again.plan.indexOf('velocity'));
  });

  it('offers a direct accelerometer', () => {
    expect(d.remedies.map((x) => x.label)).toContain('Measure acceleration directly with Acceleration (imu.accel)');
  });

  it('stays quiet for a single smoothed derivative (velocity)', () => {
    expect(find(compile(manifest(), { station: station(), registry: REGISTRY }), 'NOISY_DERIVATIVE')).toBeUndefined();
  });
});

describe('the zones channel', () => {
  it('compiles a grid_min pipeline with the rate pending a test', () => {
    const m = manifest((raw) => {
      raw.apparatus.requires = [{ id: 'zones', accepts: ['tof.zones'], why: 'Sees the whole scene.' }];
      raw.variables = [{ id: 'nearest', label: 'Nearest zone distance', quantity: 'length', unit: 'mm', role: 'observed', source: { kind: 'derived', node: 'nearest' } }];
      raw.analysis = [{ id: 'nearest', op: 'grid_min', inputs: { grid: 'channel:zones' }, params: {} }];
      raw.visualization = { scene: 'tof-lattice', bindings: [{ target: 'lattice.zones', source: 'channel:zones', unit: 'mm', evidence: 'measured' }], plots: [] };
    });
    const r = compile(m, { station: station([MIN_DISTANCE, ZONES]), registry: REGISTRY });
    expect(r.diagnostics.filter((x) => x.severity === 'error')).toEqual([]);
    expect(find(r, 'RATE_UNVERIFIED')?.severity).toBe('pending-test');
    expect(r.traces[0]!.roots).toEqual(['channel:tof.zones']);
    expect(r.readiness).toBe('ready');
  });
});

describe('aliasing from an expected signal frequency', () => {
  const hero = () => {
    const p = fileURLToPath(new URL('../../../experiments/mechanics.pendulum-period/experiment.yaml', import.meta.url));
    return parseManifest(readFileSync(p, 'utf8')).manifest!;
  };

  it('the hero package passes: 8 Hz is enough for 0.40-0.80 m', () => {
    expect(compile(hero(), { registry: REGISTRY }).diagnostics.filter((d) => d.code.startsWith('SAMPLING'))).toEqual([]);
  });

  it('catches one reading per second for a 25 cm pendulum (invalid request 2)', () => {
    const m = hero();
    m.apparatus.requires[0]!.minRateHz = 1;
    m.acquisition.minRateHz = 1;
    m.acquisition.trials.conditions = [{ variable: 'length', values: [0.25], entered: 'manual' }];
    const r = compile(m, { registry: REGISTRY });
    const d = r.diagnostics.find((x) => x.code === 'SAMPLING_ALIAS')!;
    expect(r.readiness).toBe('invalid');
    expect(d.path).toBe('/apparatus/requires/0/minRateHz');
    expect(d.message).toMatch(/^The plan allows sampling as slow as 1 Hz, but Simple pendulum, small-angle approximation gives T = 1\.00 s at L = 0\.25 m, .* repeats 1\.99 times a second\. That needs more than 3\.99 Hz/);
    expect(d.remedies[0]!.patch).toEqual([
      { op: 'replace', path: '/apparatus/requires/0/minRateHz', value: 8 },
      { op: 'replace', path: '/acquisition/minRateHz', value: 8 },
    ]);
    const fixed = applyPatch(m, d.remedies[0]!.patch!);
    expect(compile(fixed, { registry: REGISTRY }).diagnostics.filter((x) => x.code === 'SAMPLING_ALIAS')).toEqual([]);
  });

  it('checks a declared expectedFrequencyHz range against the channel', () => {
    const m = manifest();
    (m.acquisition as Record<string, unknown>).expectedFrequencyHz = { min: 1, max: 6 };
    const r = compile(m, { station: station(), registry: REGISTRY });
    const d = r.diagnostics.find((x) => x.code === 'SAMPLING_ALIAS' && x.path === '/acquisition/expectedFrequencyHz/max')!;
    expect(d.message).toMatch(/samples at 9\.5 Hz, so it can only follow changes slower than 4\.75 Hz\. The signal is expected to change up to 6 times a second; that would show up as a false 3\.5 Hz signal/);
    expect(d.remedies[0]!.label).toBe('Slow the signal down: one cycle must take longer than 0.263 s');
    expect(r.diagnostics.find((x) => x.code === 'SAMPLING_ALIAS' && x.path === '/apparatus/requires/0/minRateHz')!.remedies[0]!.patch).toEqual([
      { op: 'replace', path: '/apparatus/requires/0/minRateHz', value: 24 },
    ]);
  });
});
