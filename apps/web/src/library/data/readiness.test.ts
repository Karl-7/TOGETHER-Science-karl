import { describe, expect, it } from 'vitest';
import type { ChannelCapability, ExperimentManifest, ModuleDescriptor } from '@together/protocol';
import { assess, diffManifestsLocal, extraApparatus, isInstrumentItem, marginalUnlocks, planKitsLocal, type Station } from './readiness';
import { rotation } from '../../classroom/rotation';

const ch = (id: string, extra: Partial<ChannelCapability> = {}): ChannelCapability => ({
  id, label: id, quantity: { kind: 'length', unit: 'mm' }, shape: 'scalar', calibrationRequired: false, evidence: 'documented', cautions: [], ...extra,
});
const mod = (id: string, channels: ChannelCapability[]): ModuleDescriptor => ({ id, vendor: 'Atech', name: id, ports: 1, channels, eventKeys: {}, status: 'tested', notes: [] });

// As in registry/modules/distance_sensor.json: min distance measured on a configuration, zones only documented.
const tof = mod('distance_sensor', [ch('tof.min_distance', { rateHz: 10, evidence: 'measured-on-configuration' })]);
const imu = mod('icm40608', [ch('imu.accel')]);
const sonar = mod('sonar', [ch('sonar.range')]);
const registry = [tof, imu, sonar];

function manifest(requires: ExperimentManifest['apparatus']['requires'], objects: string[] = []): ExperimentManifest {
  return {
    schema: 'together.experiment/0.1', id: 'kin.test', version: '1.0.0', title: 'T', summary: 'S', family: 'kinematics',
    learning: { question: 'Q?', objective: 'O', mode: 'guided', prerequisites: [], curriculum: [], misconceptions: [] },
    apparatus: { objects, requires, setup: [] },
    variables: [], acquisition: { trials: { conditions: [], repeats: 1 }, durationS: 10, missingData: 'flag' }, analysis: [], models: [],
    visualization: { scene: 'sensor-bench', bindings: [], plots: [] },
    learner: { prompts: [], roles: [], hints: [] }, safety: { scope: 's', supervision: 'teacher-present', stopConditions: [] },
    provenance: { authors: ['a'], license: 'CC-BY-4.0', createdWith: 'hand-authored', changelog: [] },
    status: { validation: 'compiled', hardwareTested: [], reviewedBy: [] },
  };
}
const kit = (modules: ModuleDescriptor[], apparatusOnHand: string[] = []): Station => ({ kind: 'kit', modules, apparatusOnHand });

describe('assess', () => {
  it('is ready when the preferred channel is present and no extra apparatus is needed', () => {
    const m = manifest([{ id: 'range', accepts: ['tof.min_distance'], why: '' }], ['Atech board with distance sensor']);
    expect(assess(m, [], kit([tof]), registry).readiness).toBe('ready');
  });
  it('names the module that would provide a missing capability', () => {
    const a = assess(manifest([{ id: 'acc', accepts: ['imu.accel'], why: '' }]), [], kit([tof]), registry);
    expect(a.readiness).toBe('missing-module');
    expect(a.missingModules).toEqual(['icm40608']);
  });
  it('reports a compatible alternative when only a later accept is present', () => {
    const m = manifest([{ id: 'range', accepts: ['sonar.range', 'tof.min_distance'], why: '' }]);
    expect(assess(m, [], kit([tof]), registry).readiness).toBe('compatible-alternative');
  });
  it('treats a channel slower than required as missing', () => {
    const m = manifest([{ id: 'range', accepts: ['tof.min_distance'], minRateHz: 50, why: '' }]);
    expect(assess(m, [], kit([tof]), registry).readiness).toBe('missing-module');
  });
  it('asks for calibration, then apparatus, in that order', () => {
    const cal = mod('distance_sensor', [ch('tof.min_distance', { calibrationRequired: true, evidence: 'measured-on-configuration' })]);
    const m = manifest([{ id: 'range', accepts: ['tof.min_distance'], why: '' }], ['ruler']);
    expect(assess(m, [], kit([cal]), registry).readiness).toBe('needs-calibration');
    expect(assess(m, [], kit([tof]), registry).readiness).toBe('needs-apparatus');
    expect(assess(m, [], kit([tof], ['ruler']), registry).readiness).toBe('ready');
  });
  it('a kit is not ready for a channel only documented for the module (zones need a firmware profile)', () => {
    const zones = ch('tof.zones', { shape: 'grid', rateHz: 15, cautions: ['Needs the stream-tof firmware profile (firmware/stream-tof); stock firmware never sends zones.'] });
    const sensor = mod('distance_sensor', [ch('tof.min_distance', { rateHz: 2, evidence: 'measured-on-configuration' }), zones]);
    const m = manifest([{ id: 'zones', accepts: ['tof.zones'], minRateHz: 1, why: '' }]);
    const a = assess(m, [], kit([sensor]), [sensor]);
    expect(a.readiness).not.toBe('ready');
    expect(a.readiness).toBe('rehearsal-only');
    expect(a.why.join(' ')).toMatch(/stream-tof firmware/);
    // Connected to a station whose actual profile streams zones: ready.
    expect(assess(m, [], { kind: 'connected', modules: [mod('station:s1', [zones])], apparatusOnHand: [] }, [sensor]).readiness).toBe('ready');
    // Connected on stock firmware (no zones channel in the profile): missing.
    expect(assess(m, [], { kind: 'connected', modules: [mod('station:s1', [ch('tof.min_distance')])], apparatusOnHand: [] }, [sensor]).readiness).toBe('missing-module');
  });
  it('never claims hardware readiness at a rehearsal station', () => {
    const m = manifest([{ id: 'range', accepts: ['tof.min_distance'], why: '' }]);
    expect(assess(m, [], { kind: 'rehearsal', modules: [tof], apparatusOnHand: [] }, registry).readiness).toBe('rehearsal-only');
  });
});

describe('extraApparatus', () => {
  it('drops only the instrument and the computer, never materials that mention a board', () => {
    const objects = [
      'Atech board with the distance sensor module (VL53L5CX) and a USB data cable',
      'Flat backstop such as a book or board, 300-400 mm beyond the bob',
      'Stack of books or a box about 25 cm high to raise the board',
      'A wall or large flat board',
      'A rigid board about 0.5-1.0 m long as a ramp',
      'Sensor-safe foam block',
      'USB cable',
      'Laptop or tablet',
      'Metre ruler',
    ];
    expect(extraApparatus(objects)).toEqual([
      'Flat backstop such as a book or board, 300-400 mm beyond the bob',
      'Stack of books or a box about 25 cm high to raise the board',
      'A wall or large flat board',
      'A rigid board about 0.5-1.0 m long as a ramp',
      'Sensor-safe foam block',
      'Metre ruler',
    ]);
    expect(isInstrumentItem('a book or board')).toBe(false);
    expect(isInstrumentItem('The Atech board')).toBe(true);
  });
  it('keeps the on-hand checkbox for a board-like material in readiness', () => {
    const m = manifest([{ id: 'range', accepts: ['tof.min_distance'], why: '' }], ['Atech board with distance sensor', 'a book or board']);
    expect(assess(m, [], kit([tof]), registry).apparatus).toEqual(['a book or board']);
    expect(assess(m, [], kit([tof], ['a book or board']), registry).readiness).toBe('ready');
  });
});

describe('marginalUnlocks and planKitsLocal', () => {
  const catalog = [
    { id: 'a', title: 'A', requires: [{ id: 'r', accepts: ['tof.min_distance'], why: '' }] },
    { id: 'b', title: 'B', requires: [{ id: 'r', accepts: ['imu.accel'], why: '' }] },
    { id: 'c', title: 'C', requires: [{ id: 'r', accepts: ['imu.accel'], why: '' }, { id: 's', accepts: ['sonar.range'], why: '' }] },
  ];
  it('counts only newly enabled experiments', () => {
    const u = marginalUnlocks([tof], registry, catalog);
    expect(u.get('icm40608')).toEqual(['b']);
    expect(u.get('sonar')).toEqual([]);
    expect(u.has('distance_sensor')).toBe(false);
  });
  it('finds the smallest module set exactly and scales it to stations', () => {
    const plan = planKitsLocal(catalog, 3, { distance_sensor: 1 }, registry);
    expect(plan.method).toBe('exact');
    expect(plan.perStation.sort()).toEqual(['icm40608', 'sonar']);
    expect(plan.toAcquire).toEqual({ distance_sensor: 2, icm40608: 3, sonar: 3 });
  });
});

describe('diffManifestsLocal', () => {
  it('reports added requirements and changed questions', () => {
    const a = manifest([{ id: 'range', accepts: ['tof.min_distance'], why: '' }]);
    const b = { ...a, learning: { ...a.learning, question: 'New?' }, apparatus: { ...a.apparatus, requires: [...a.apparatus.requires, { id: 'acc', accepts: ['imu.accel'], why: '' }] } };
    expect(diffManifestsLocal(a, b).map((c) => c.summary)).toEqual(['Question changed', 'Requirement added: acc']);
  });
});

describe('rotation', () => {
  it('gives every group exactly one instrument slot', () => {
    const plan = rotation(['g1', 'g2', 'g3', 'g4', 'g5'], ['S1', 'S2']);
    expect(plan).toHaveLength(3);
    for (const g of ['g1', 'g2', 'g3', 'g4', 'g5']) {
      expect(plan.filter((r) => r.slots.find((s) => s.group === g)?.station).length).toBe(1);
    }
  });
});
