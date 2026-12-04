import { describe, expect, it } from 'vitest';
import type { SceneBinding } from '@together/protocol';
import { PENDULUM_GEOMETRY, SCENE_TEMPLATES, SENSOR_HEIGHT, resolveFrame, smallAnglePendulum, type SceneValues, type SeriesTrack } from './index';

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

describe('pendulum', () => {
  const L = 0.5;
  const bindings: SceneBinding[] = [
    { target: 'string.length', source: 'var:length', unit: 'cm', evidence: 'measured' },
    { target: 'bob.rangeFromSensor', source: 'channel:tof.min_distance', unit: 'mm', frame: 'sensor', evidence: 'measured' },
    { target: 'model.angle', source: 'model:small_angle', unit: 'rad', frame: 'swing-plane', evidence: 'predicted' },
    { target: 'trace', source: 'channel:tof.min_distance', unit: 'mm', frame: 'sensor', evidence: 'measured' },
  ];
  const restRangeMm = (PENDULUM_GEOMETRY.restDistanceM - PENDULUM_GEOMETRY.bobRadiusM) * 1000;
  const values: SceneValues = {
    'var:length': series([[0, 50]], 'cm'),
    'channel:tof.min_distance': series([[0, restRangeMm], [0.1, restRangeMm + 50], [0.2, null], [0.3, restRangeMm + 20], [0.4, restRangeMm]]),
    'model:small_angle': smallAnglePendulum({ lengthM: L, amplitudeRad: 0.2 }),
  };

  it('the model ghost is labelled predicted and follows the model angle', () => {
    const s = resolveFrame(pend, bindings, values, 0);
    const ghost = s.nodes['ghost-bob']!;
    expect(ghost.status).toBe('ok');
    expect(ghost.evidence).toBe('predicted');
    expect(s.nodes['ghost-string']!.evidence).toBe('predicted');
    expect(ghost.params.angleRad).toBeCloseTo(0.2, 9);
    const pivotY = SENSOR_HEIGHT + L;
    expect(ghost.transform!.position[1]).toBeCloseTo(pivotY - L * Math.cos(0.2), 9);
    expect(ghost.transform!.position[2]).toBeCloseTo(PENDULUM_GEOMETRY.restDistanceM + L * Math.sin(0.2), 9);
  });

  it('the ghost is never measured, and is illustrative when the string length is not entered', () => {
    const s = resolveFrame(pend, bindings.filter((b) => b.target !== 'string.length'), values, 0);
    expect(s.nodes['ghost-bob']!.evidence).toBe('illustrative');
    expect(s.nodes.pivot!.evidence).toBe('illustrative');
  });

  it('places the bob from the measured range (string length held as a set-up value)', () => {
    const s = resolveFrame(pend, bindings, values, 0.1);
    expect(s.targets['string.length']!.value).toBeCloseTo(0.5, 9);
    expect(s.nodes['range-ray']!.evidence).toBe('measured');
    expect(s.nodes.bob!.evidence).toBe('derived');
    expect(s.nodes.bob!.transform!.position[2]).toBeCloseTo(PENDULUM_GEOMETRY.restDistanceM + 0.05, 9);
    expect(s.nodes.bob!.params.angleRad).toBeCloseTo(Math.asin(0.05 / L), 9);
  });

  it('a null range is a gap for the bob, and the trace breaks there', () => {
    const s = resolveFrame(pend, bindings, values, 0.22);
    expect(s.nodes.bob!.status).toBe('gap');
    expect(s.nodes.bob!.transform).toBeNull();
    expect(s.nodes.string!.transform).toBeNull();
    const later = resolveFrame(pend, bindings, values, 0.4);
    const data = later.nodes.trace!.data;
    expect(data?.type).toBe('polyline');
    if (data?.type === 'polyline') expect(data.segments.map((seg) => seg.length)).toEqual([2, 2]);
  });

  it('a range that cannot be reached by the string is invalid, not clamped', () => {
    const far: SceneValues = { ...values, 'channel:tof.min_distance': series([[0, restRangeMm + 800]]) };
    const s = resolveFrame(pend, bindings, far, 0);
    expect(s.nodes.bob!.status).toBe('invalid');
    expect(s.nodes.bob!.reason).toBe('out-of-geometry');
    expect(s.nodes['range-ray']!.status).toBe('ok');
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
