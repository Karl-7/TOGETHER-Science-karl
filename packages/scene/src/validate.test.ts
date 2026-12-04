import { describe, expect, it } from 'vitest';
import type { SceneBinding, Variable } from '@together/protocol';
import { SCENE_TEMPLATES, SCENE_TEMPLATE_IDS, combineEvidence, validateBinding, validateBindings } from './index';

const codes = (r: { issues: { code: string; severity: string }[] }) => r.issues.filter((i) => i.severity === 'error').map((i) => i.code);

describe('templates', () => {
  it('exposes the four templates with consistent node/target references', () => {
    expect(SCENE_TEMPLATE_IDS.sort()).toEqual(['linear-track', 'pendulum', 'sensor-bench', 'tof-lattice']);
    for (const t of Object.values(SCENE_TEMPLATES)) {
      const ids = new Set(t.nodes.map((n) => n.id));
      expect(ids.size).toBe(t.nodes.length);
      for (const target of t.targets) for (const n of target.nodes) expect(ids.has(n), `${t.id}:${target.id}->${n}`).toBe(true);
      for (const a of t.anchors) expect(ids.has(a.node), `${t.id} anchor ${a.id}`).toBe(true);
      for (const n of t.nodes) for (const d of n.drivenBy) expect(t.targets.some((x) => x.id === d), `${t.id}:${n.id}<-${d}`).toBe(true);
      expect(t.fov.status).toBe('documented-uncalibrated');
    }
  });
});

describe('validateBinding', () => {
  const tof = SCENE_TEMPLATES['tof-lattice'];
  const pend = SCENE_TEMPLATES.pendulum;
  const track = SCENE_TEMPLATES['linear-track'];

  it('accepts a measured zone grid from a channel, including an alias and a convertible unit', () => {
    const r = validateBinding(tof, { target: 'lattice.zones', source: 'channel:tof.zones', unit: 'cm', frame: 'sensor', evidence: 'measured' });
    expect(r.ok).toBe(true);
    expect(r.targetId).toBe('zones');
  });

  it('rejects an unknown target', () => {
    const r = validateBinding(tof, { target: 'zones.colour', source: 'channel:tof.zones', unit: 'mm', frame: 'sensor', evidence: 'measured' });
    expect(codes(r)).toEqual(['UNKNOWN_TARGET']);
  });

  it('rejects the wrong dimension and unknown units', () => {
    expect(codes(validateBinding(tof, { target: 'minDistance', source: 'channel:tof.min_distance', unit: 's', frame: 'sensor', evidence: 'measured' }))).toContain('DIMENSION_MISMATCH');
    expect(codes(validateBinding(tof, { target: 'minDistance', source: 'channel:tof.min_distance', unit: 'furlongz', frame: 'sensor', evidence: 'measured' }))).toContain('UNKNOWN_UNIT');
    expect(codes(validateBinding(track, { target: 'velocity', source: 'node:v', unit: 'm', frame: 'track', evidence: 'derived' }))).toContain('DIMENSION_MISMATCH');
  });

  it('rejects the wrong frame and warns when a frame is assumed', () => {
    expect(codes(validateBinding(tof, { target: 'zones', source: 'channel:tof.zones', unit: 'mm', frame: 'apparatus', evidence: 'measured' }))).toEqual(['FRAME_MISMATCH']);
    const r = validateBinding(tof, { target: 'zones', source: 'channel:tof.zones', unit: 'mm', evidence: 'measured' });
    expect(r.ok).toBe(true);
    expect(r.issues.map((i) => i.code)).toEqual(['FRAME_ASSUMED']);
  });

  it('rejects a predicted source on a target that only accepts measured', () => {
    const r = validateBinding(pend, { target: 'bob.rangeFromSensor', source: 'model:pendulum', unit: 'mm', frame: 'sensor', evidence: 'predicted' });
    expect(codes(r)).toEqual(['EVIDENCE_NOT_ALLOWED']);
  });

  it('rejects a model or illustrative source flagged as measured', () => {
    expect(codes(validateBinding(pend, { target: 'bob.rangeFromSensor', source: 'illustrative:sketch', unit: 'mm', frame: 'sensor', evidence: 'measured' }))).toEqual(['EVIDENCE_SOURCE_CONFLICT']);
    expect(codes(validateBinding(pend, { target: 'bob.rangeFromSensor', source: 'model:pendulum', unit: 'mm', frame: 'sensor', evidence: 'measured' }))).toEqual(['EVIDENCE_SOURCE_CONFLICT']);
  });

  it('accepts minDistance as measured (board) or derived (grid_min), never predicted', () => {
    expect(validateBinding(tof, { target: 'minDistance', source: 'channel:tof.min_distance', unit: 'mm', frame: 'sensor', evidence: 'measured' }).ok).toBe(true);
    expect(validateBinding(tof, { target: 'minDistance', source: 'node:min_distance', unit: 'mm', frame: 'sensor', evidence: 'derived' }).ok).toBe(true);
    expect(codes(validateBinding(tof, { target: 'minDistance', source: 'node:min_model', unit: 'mm', frame: 'sensor', evidence: 'predicted' }))).toEqual(['EVIDENCE_NOT_ALLOWED']);
  });

  it('rejects measured data on the model ghost', () => {
    expect(codes(validateBinding(pend, { target: 'model.angle', source: 'channel:imu.angle', unit: 'deg', frame: 'swing-plane', evidence: 'measured' }))).toEqual(['EVIDENCE_NOT_ALLOWED']);
    expect(validateBinding(pend, { target: 'model.angle', source: 'model:small_angle', unit: 'deg', frame: 'swing-plane', evidence: 'predicted' }).ok).toBe(true);
  });

  it('uses manifest variables to check what a var: source may claim', () => {
    const variables: Variable[] = [
      { id: 'length', label: 'L', quantity: 'length', unit: 'cm', role: 'controlled', source: { kind: 'manual', instrument: 'ruler' } },
      { id: 'theta_model', label: 'θ', quantity: 'angle', unit: 'rad', role: 'observed', source: { kind: 'model', model: 'm' } },
    ];
    expect(validateBinding(pend, { target: 'string.length', source: 'var:length', unit: 'cm', evidence: 'measured' }, { variables }).ok).toBe(true);
    expect(codes(validateBinding(pend, { target: 'string.length', source: 'var:theta_model', unit: 'rad', evidence: 'measured' }, { variables }))).toEqual(
      expect.arrayContaining(['DIMENSION_MISMATCH', 'EVIDENCE_SOURCE_CONFLICT']),
    );
    expect(codes(validateBinding(pend, { target: 'string.length', source: 'var:nope', unit: 'cm', evidence: 'measured' }, { variables }))).toContain('UNKNOWN_SOURCE');
  });

  it('flags two bindings on the same target', () => {
    const b: SceneBinding = { target: 'zones', source: 'channel:tof.zones', unit: 'mm', frame: 'sensor', evidence: 'measured' };
    const r = validateBindings(tof, [b, { ...b, target: 'tof.zones' }]);
    expect(r[0]!.ok).toBe(true);
    expect(codes(r[1]!)).toEqual(['DUPLICATE_TARGET']);
  });

  it('combines evidence by the weakest input', () => {
    expect(combineEvidence(['measured'], false)).toBe('measured');
    expect(combineEvidence(['measured', 'measured'])).toBe('derived');
    expect(combineEvidence(['predicted', 'measured'])).toBe('predicted');
    expect(combineEvidence(['measured', 'illustrative'])).toBe('illustrative');
  });
});
