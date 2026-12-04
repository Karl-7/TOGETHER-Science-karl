/** Referee: scene resolution keeps gaps as gaps and never lets a prediction pose as a measurement. */
import { describe, expect, it } from 'vitest';
import type { SceneBinding } from '@together/protocol';
import { SCENE_TEMPLATES, getTemplate, resolveFrame, validateBinding, validateBindings } from '@together/scene';
import { experimentDirs, loadExperiment } from './helpers';

const P = SCENE_TEMPLATES.pendulum;
const rangeBinding: SceneBinding = { target: 'bob.rangeFromSensor', source: 'channel:tof.min_distance', unit: 'mm', frame: 'sensor', evidence: 'measured' };
const traceBinding: SceneBinding = { target: 'trace', source: 'channel:tof.min_distance', unit: 'mm', frame: 'sensor', evidence: 'measured' };

/** 10 Hz samples from 0 to 1 s, then nothing until 3 s, then 10 Hz to 4 s. */
function gappy() {
  const samples: { t: number; value: number; quality?: any[] }[] = [];
  for (let i = 0; i <= 10; i++) samples.push({ t: i / 10, value: 100 + i, quality: ['ok'] });
  for (let i = 30; i <= 40; i++) samples.push({ t: i / 10, value: 300 + i, quality: ['ok'] });
  return { 'channel:tof.min_distance': { kind: 'series' as const, unit: 'mm', samples } };
}

describe('gaps stay gaps', () => {
  it('a scalar target inside a 2 s data gap is a gap, not the last value held', () => {
    const s = resolveFrame(P, [rangeBinding], gappy(), 2.0);
    expect(s.targets['bob.rangeFromSensor']!.status).toBe('gap');
    expect(s.targets['bob.rangeFromSensor']!.value).toBeUndefined();
  });

  it('display interpolation never bridges a 2 s gap', () => {
    const s = resolveFrame(P, [rangeBinding], gappy(), 2.0, { interpolateForDisplay: true });
    expect(s.targets['bob.rangeFromSensor']!.status).toBe('gap');
  });

  it('interpolation, when allowed over a short span, is flagged interpolated-for-display', () => {
    const s = resolveFrame(P, [rangeBinding], gappy(), 0.55, { interpolateForDisplay: true });
    const t = s.targets['bob.rangeFromSensor']!;
    expect(t.status).toBe('ok');
    expect(t.value).toBeCloseTo(0.105 * 1000 / 1000 * 1000 > 0 ? 105.5 : 0, 6);
    expect(t.interpolated).toBe(true);
    expect(t.quality).toContain('interpolated-for-display');
  });

  it('an out-of-range (32767) sample is shown as a gap', () => {
    const v = { 'channel:tof.min_distance': { kind: 'series' as const, unit: 'mm', samples: [{ t: 0, value: 120, quality: ['ok'] as any }, { t: 0.1, value: 32767, quality: ['out-of-range', 'invalid'] as any }] } };
    const s = resolveFrame(P, [rangeBinding], v, 0.1);
    expect(s.targets['bob.rangeFromSensor']!.status).toBe('gap');
    expect(JSON.stringify(s)).not.toContain('32767');
  });

  it('a series target contains a null break across the gap and no invented points inside it', () => {
    const s = resolveFrame(P, [traceBinding], gappy(), 4.0);
    const series = s.targets.trace!.series!;
    const inside = series.filter((p) => p.t > 1.0 && p.t < 3.0);
    expect(inside.length).toBeGreaterThan(0);
    expect(inside.every((p) => p.v === null)).toBe(true);
    const real = series.filter((p) => p.v !== null).map((p) => p.t);
    const want = gappy()['channel:tof.min_distance'].samples.map((x) => x.t);
    expect(real.every((t) => want.includes(t))).toBe(true);
  });

  it('a missing source is a gap', () => {
    expect(resolveFrame(P, [rangeBinding], {}, 1).targets['bob.rangeFromSensor']!.status).toBe('gap');
  });

  it('dependent scene nodes are not placed during a gap', () => {
    const s = resolveFrame(P, [rangeBinding], gappy(), 2.0);
    const bob = s.nodes.bob!;
    expect(bob.status === 'ok' && bob.evidence === 'measured').toBe(false);
  });
});

describe('a prediction cannot bind as measured', () => {
  it('model: source labelled measured is rejected', () => {
    const b: SceneBinding = { target: 'trace', source: 'model:small_angle', unit: 'mm', frame: 'sensor', evidence: 'measured' };
    expect(validateBinding(P, b).ok).toBe(false);
    const s = resolveFrame(P, [b], { 'model:small_angle': { kind: 'series', unit: 'mm', samples: [{ t: 0, value: 100 }] } }, 0);
    expect(s.targets.trace!.status).toBe('invalid-binding');
  });

  it('a node: source labelled measured is rejected (nodes compute)', () => {
    expect(validateBinding(P, { target: 'bob.rangeFromSensor', source: 'node:model_period', unit: 'mm', frame: 'sensor', evidence: 'measured' }).ok).toBe(false);
  });

  it('a var: from a model labelled measured is rejected when variables are known', () => {
    const variables = [{ id: 'predicted_range', label: 'Model range', quantity: 'length', unit: 'mm', role: 'observed', source: { kind: 'model', model: 'm' } }] as any;
    expect(validateBinding(P, { target: 'bob.rangeFromSensor', source: 'var:predicted_range', unit: 'mm', frame: 'sensor', evidence: 'measured' }, { variables }).ok).toBe(false);
  });

  it('a function (model curve) track can never feed a measured binding', () => {
    const b: SceneBinding = { target: 'bob.rangeFromSensor', source: 'var:range', unit: 'mm', frame: 'sensor', evidence: 'measured' };
    const s = resolveFrame(P, [b], { 'var:range': { kind: 'function', unit: 'mm', evaluate: () => 100 } }, 1);
    expect(s.targets['bob.rangeFromSensor']!.status).not.toBe('ok');
  });

  it('a predicted-only target refuses measured evidence', () => {
    expect(validateBinding(P, { target: 'model.angle', source: 'channel:imu.pitch', unit: 'rad', frame: 'swing-plane', evidence: 'measured' }).ok).toBe(false);
  });

  it('control: a channel labelled measured on a measured target is fine', () => {
    expect(validateBinding(P, rangeBinding).ok).toBe(true);
  });
});

describe('shipped packages bind to real scene targets', () => {
  it.each(experimentDirs())('%s: every binding validates against its scene template', (dir) => {
    const m = loadExperiment(dir);
    const tpl = getTemplate(m.visualization.scene);
    expect(tpl, `unknown scene ${m.visualization.scene}`).toBeDefined();
    const res = validateBindings(tpl!, m.visualization.bindings, { variables: m.variables });
    const errs = res.flatMap((r) => r.issues.filter((i) => i.severity === 'error').map((i) => `${i.code}: ${i.message}`));
    expect(errs).toEqual([]);
  });
});
