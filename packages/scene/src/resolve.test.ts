import { describe, expect, it } from 'vitest';
import type { SceneBinding } from '@together/protocol';
import { PENDULUM_GEOMETRY, SCENE_TEMPLATES, resolveFrame, virtualZoneDemo, smallAnglePendulum, type SceneValues, type SeriesTrack } from './index';

const bench = SCENE_TEMPLATES['sensor-bench'];
const pend = SCENE_TEMPLATES.pendulum;
const track = SCENE_TEMPLATES['linear-track'];
const tof = SCENE_TEMPLATES['tof-lattice'];

const distBinding: SceneBinding = { target: 'target.distance', source: 'channel:tof.min_distance', unit: 'mm', frame: 'sensor', evidence: 'measured' };
const series = (pts: Array<[number, number | null]>, unit = 'mm'): SeriesTrack => ({ kind: 'series', unit, samples: pts.map(([t, value]) => ({ t, value })) });

describe('resolveFrame: gaps stay gaps', () => {
  const values: SceneValues = { 'channel:tof.min_distance': series([[0, 300], [0.1, 310], [0.2, 320]]) };

  it('places a fresh measured value', () => {
    const s = resolveFrame(bench, [distBinding], values, 0.25);
    const target = s.nodes.target!;
    expect(target.status).toBe('ok');
    expect(target.evidence).toBe('measured');
    expect(target.transform!.position[2]).toBeCloseTo(0.32 + 0.0025, 6);
    expect(s.targets['target.distance']!.ageS).toBeCloseTo(0.05, 6);
  });

  it('a stale value becomes a gap with no pose, not the last value', () => {
    const s = resolveFrame(bench, [distBinding], values, 1.5);
    const target = s.nodes.target!;
    expect(target.status).toBe('gap');
    expect(target.reason).toBe('stale');
    expect(target.visible).toBe(false);
    expect(target.valid).toBe(false);
    expect(target.transform).toBeNull();
    expect(s.targets['target.distance']!.value).toBeUndefined();
  });

  it('before the first sample is a gap, and so is an invalid sample', () => {
    expect(resolveFrame(bench, [distBinding], values, -0.1).nodes.target!.reason).toBe('missing');
    const bad: SceneValues = {
      'channel:tof.min_distance': { kind: 'series', unit: 'mm', samples: [{ t: 0, value: 300 }, { t: 0.1, value: 32767, quality: ['out-of-range'] }] },
    };
    const s = resolveFrame(bench, [distBinding], bad, 0.12);
    expect(s.nodes.target!.status).toBe('gap');
    expect(s.nodes.target!.reason).toBe('invalid');
    expect(s.nodes.target!.transform).toBeNull();
  });

  it('a bound source with no values is a gap; an unbound target is unbound', () => {
    expect(resolveFrame(bench, [distBinding], {}, 0).nodes.target!.reason).toBe('no-source');
    const u = resolveFrame(bench, [], {}, 0).nodes.target!;
    expect(u.status).toBe('unbound');
    expect(u.transform).toBeNull();
  });

  it('interpolates only when asked, and marks it interpolated-for-display', () => {
    const plain = resolveFrame(bench, [distBinding], values, 0.15);
    expect(plain.targets['target.distance']!.value).toBe(310);
    expect(plain.nodes.target!.interpolated).toBe(false);
    const interp = resolveFrame(bench, [distBinding], values, 0.15, { interpolateForDisplay: true });
    expect(interp.targets['target.distance']!.value).toBeCloseTo(315, 6);
    expect(interp.nodes.target!.interpolated).toBe(true);
    expect(interp.nodes.target!.quality).toContain('interpolated-for-display');
    // Never extrapolates past the last sample, and never bridges a long gap.
    expect(resolveFrame(bench, [distBinding], values, 1.5, { interpolateForDisplay: true }).nodes.target!.status).toBe('gap');
    const gappy: SceneValues = { 'channel:tof.min_distance': series([[0, 300], [2, 400]]) };
    const g = resolveFrame(bench, [distBinding], gappy, 1, { interpolateForDisplay: true });
    expect(g.nodes.target!.status).toBe('gap');
    expect(g.nodes.target!.reason).toBe('stale');
  });

  it('an invalid binding never drives a node', () => {
    const bad: SceneBinding = { ...distBinding, source: 'model:guess', evidence: 'measured' };
    const s = resolveFrame(bench, [bad], values, 0.2);
    expect(s.targets['target.distance']!.status).toBe('invalid-binding');
    expect(s.nodes.target!.transform).toBeNull();
    expect(s.issues.some((i) => i.code === 'EVIDENCE_SOURCE_CONFLICT')).toBe(true);
  });

  it('a measured binding cannot be fed by a model function', () => {
    const s = resolveFrame(bench, [distBinding], { 'channel:tof.min_distance': { kind: 'function', unit: 'mm', evaluate: () => 300 } }, 0);
    expect(s.nodes.target!.reason).toBe('function-source-not-allowed');
  });

  it('static geometry is always present and labelled', () => {
    const s = resolveFrame(bench, [], {}, 0);
    expect(s.nodes.board!.status).toBe('static');
    expect(s.nodes.frustum!.params.calibrated).toBe(false);
    expect(s.nodes.frustum!.params.status).toBe('documented-uncalibrated');
  });
});

describe('pendulum (cross-beam geometry)', () => {
  const L = 0.4;
  const bindings: SceneBinding[] = [
    { target: 'string.length', source: 'var:length', unit: 'cm', evidence: 'measured' },
    { target: 'bob.rangeFromSensor', source: 'channel:tof.min_distance', unit: 'mm', frame: 'sensor', evidence: 'measured' },
    { target: 'model.angle', source: 'model:small_angle', unit: 'rad', frame: 'swing-plane', evidence: 'predicted' },
    { target: 'trace', source: 'channel:tof.min_distance', unit: 'mm', frame: 'sensor', evidence: 'measured' },
  ];
  const bobMm = (PENDULUM_GEOMETRY.restDistanceM - PENDULUM_GEOMETRY.bobRadiusM) * 1000;
  const backstopMm = (PENDULUM_GEOMETRY.restDistanceM + PENDULUM_GEOMETRY.backstopGapM) * 1000;
  const values: SceneValues = {
    'var:length': series([[0, 40]], 'cm'),
    'channel:tof.min_distance': series([[0, backstopMm], [0.1, bobMm], [0.2, null], [0.3, bobMm + 3], [0.4, backstopMm]]),
    'model:small_angle': smallAnglePendulum({ lengthM: L, amplitudeRad: 0.2 }),
  };
  const h = PENDULUM_GEOMETRY.sensorHeightM;

  it('the model ghost is labelled predicted and swings across the view (x), not along the beam', () => {
    const s = resolveFrame(pend, bindings, values, 0);
    const ghost = s.nodes['ghost-bob']!;
    expect(ghost.status).toBe('ok');
    expect(ghost.evidence).toBe('predicted');
    expect(s.nodes['ghost-string']!.evidence).toBe('predicted');
    expect(ghost.params.angleRad).toBeCloseTo(0.2, 9);
    expect(ghost.transform!.position[1]).toBeCloseTo(h + L - L * Math.cos(0.2), 9);
    expect(ghost.transform!.position[0]).toBeCloseTo(L * Math.sin(0.2), 9);
    expect(ghost.transform!.position[2]).toBeCloseTo(PENDULUM_GEOMETRY.restDistanceM, 9);
  });

  it('the ghost is never measured, and is illustrative when the string length is not entered', () => {
    const s = resolveFrame(pend, bindings.filter((b) => b.target !== 'string.length'), values, 0);
    expect(s.nodes['ghost-bob']!.evidence).toBe('illustrative');
    expect(s.nodes.pivot!.evidence).toBe('illustrative');
  });

  it('a model period alone swings the ghost, with its phase marked as not measured', () => {
    const b: SceneBinding[] = [
      bindings[0]!,
      { target: 'model.period', source: 'node:model_period', unit: 's', evidence: 'predicted' },
      { target: 'release.displacement', source: 'var:release', unit: 'mm', evidence: 'measured' },
    ];
    const v: SceneValues = { ...values, 'node:model_period': series([[0, 1.27]], 's'), 'var:release': series([[0, 75]]) };
    const s = resolveFrame(pend, b, v, 0);
    const ghost = s.nodes['ghost-bob']!;
    expect(ghost.evidence).toBe('predicted');
    expect(ghost.params.phase).toBe('not-measured');
    expect(ghost.params.amplitudeRad).toBeCloseTo(Math.asin(0.075 / L), 9);
  });

  it('never places a bob from a range: the range gives a measured ray and a derived in-view state only', () => {
    const atBob = resolveFrame(pend, bindings, values, 0.1);
    expect(atBob.nodes['range-ray']!.evidence).toBe('measured');
    expect(atBob.nodes.bob!.evidence).toBe('derived');
    expect(atBob.nodes.bob!.params.inView).toBe(true);
    expect(atBob.nodes.bob!.params.angleRad).toBeUndefined();
    const seg = atBob.nodes['range-ray']!.data;
    expect(seg?.type === 'segment' && seg.to[2]).toBeCloseTo(bobMm / 1000, 9);
    const atBackstop = resolveFrame(pend, bindings, values, 0.0);
    expect(atBackstop.nodes.bob!.params.inView).toBe(false);
    // The pendulum drawn at rest is illustrative, whatever the data.
    expect(atBob.nodes.string!.evidence).toBe('illustrative');
  });

  it('a null range is a gap for the ray and the in-view state, and the trace keeps it as a gap', () => {
    const s = resolveFrame(pend, bindings, values, 0.22);
    expect(s.nodes.bob!.status).toBe('gap');
    expect(s.nodes['range-ray']!.transform).toBeNull();
    const later = resolveFrame(pend, bindings, values, 0.4);
    const data = later.nodes.trace!.data;
    expect(data?.type).toBe('samples');
    if (data?.type === 'samples') {
      expect(data.samples.map((p) => p.v)).toEqual([backstopMm, bobMm, null, bobMm + 3, backstopMm]);
      expect(data.samples[2]!.point).toBeNull();
    }
  });
});

describe('repeatability bench', () => {
  const b: SceneBinding[] = [
    distBinding,
    { target: 'reference.distance', source: 'var:true_distance', unit: 'mm', frame: 'sensor', evidence: 'measured' },
    { target: 'readings', source: 'channel:tof.min_distance', unit: 'mm', frame: 'sensor', evidence: 'measured' },
  ];
  const v: SceneValues = {
    'var:true_distance': series([[0, 300]]),
    'channel:tof.min_distance': series([[0, 306], [0.1, 304], [0.2, null], [0.3, 308], [0.4, 305]]),
  };

  it('puts the card at the ruler distance and the readings at their own distances', () => {
    const s = resolveFrame(bench, b, v, 0.4);
    expect(s.nodes.target!.params.placedBy).toBe('reference');
    expect(s.nodes.target!.transform!.position[2]).toBeCloseTo(0.3 + 0.0025, 9);
    expect(s.nodes.reference!.evidence).toBe('measured');
    const data = s.nodes.readings!.data;
    expect(data?.type === 'samples' && data.samples.filter((p) => p.point).map((p) => p.point![2])).toEqual([0.306, 0.304, 0.308, 0.305]);
  });

  it('spread and residual are derived; invalid readings are counted, not replaced', () => {
    const s = resolveFrame(bench, b, v, 0.4);
    const st = s.nodes.spread!.data;
    expect(s.nodes.spread!.evidence).toBe('derived');
    expect(st?.type === 'stats' && st.stats).toMatchObject({ n: 4, invalid: 1, median: 305.5, min: 304, max: 308 });
    expect(s.nodes.residual!.evidence).toBe('derived');
    expect(s.nodes.residual!.params.residualMm).toBeCloseTo(5.5, 9);
  });

  it('a data gap is not an invalid reading', () => {
    const gappy: SceneValues = { ...v, 'channel:tof.min_distance': series([[0, 306], [2, 304], [2.1, 305]]) };
    const s = resolveFrame(bench, b, gappy, 2.1);
    const st = s.nodes.spread!.data;
    expect(st?.type === 'stats' && st.stats.invalid).toBe(0);
    expect(st?.type === 'stats' && st.stats.n).toBe(3);
  });

  it('without a ruler distance the residual waits, and the card follows the reading', () => {
    const s = resolveFrame(bench, b.filter((x) => x.target !== 'reference.distance'), v, 0.4);
    expect(s.nodes.residual!.status).toBe('unbound');
    expect(s.nodes.target!.params.placedBy).toBe('reading');
  });
});

describe('linear-track and tof-lattice', () => {
  it('positions the target and velocity arrow; velocity gap does not hide position', () => {
    const b: SceneBinding[] = [
      { target: 'target.position', source: 'node:position', unit: 'mm', frame: 'track', evidence: 'derived' },
      { target: 'velocity', source: 'node:velocity', unit: 'm/s', frame: 'track', evidence: 'derived' },
    ];
    const s = resolveFrame(track, b, { 'node:position': series([[0, 400]]), 'node:velocity': series([[0, -0.2]], 'm/s') }, 0);
    expect(s.nodes.target!.transform!.position[2]).toBeCloseTo(0.42, 9);
    const arrow = s.nodes['velocity-arrow']!.data;
    expect(arrow?.type === 'arrow' && arrow.vector[2]).toBeCloseTo(-0.1, 9);
    const noVel = resolveFrame(track, b, { 'node:position': series([[0, 400]]) }, 0);
    expect(noVel.nodes.target!.status).toBe('ok');
    expect(noVel.nodes['velocity-arrow']!.status).toBe('gap');
  });

  it('projects bound zones into points, skipping empty zones and marking them uncalibrated', () => {
    const values = Array.from({ length: 64 }, (_, i) => (i === 5 ? null : 500));
    const s = resolveFrame(
      tof,
      [{ target: 'zones', source: 'channel:tof.zones', unit: 'mm', frame: 'sensor', evidence: 'measured' }],
      { 'channel:tof.zones': { kind: 'series', unit: 'mm', samples: [{ t: 0, value: { rows: 8, cols: 8, values } }] } },
      0.1,
    );
    const n = s.nodes['zone-points']!;
    expect(n.evidence).toBe('measured');
    expect(n.quality).toContain('uncalibrated');
    expect(n.data?.type === 'points' && n.data.points.length).toBe(63);
    expect(n.data?.type === 'points' && n.data.emptyZones).toEqual([5]);
    expect(s.nodes['zone-rays']!.data?.type).toBe('rays');
  });
});

describe('virtual 64-zone demonstration', () => {
  it('is a fixed grid with a near box on the left and the wall elsewhere', () => {
    const g = virtualZoneDemo();
    expect(g.values).toHaveLength(64);
    expect(g.values.every((x) => typeof x === 'number')).toBe(true);
    // Column 0 is the sensor's left (+x), where the box is.
    expect(g.values[4 * 8 + 0]!).toBeLessThan(600);
    expect(g.values[4 * 8 + 7]!).toBeGreaterThan(890);
    expect(virtualZoneDemo()).toEqual(g);
  });
});
