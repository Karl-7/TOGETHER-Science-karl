/** Small inline fixtures shared by the compiler tests. */
import type { ChannelCapability, ExperimentManifest, ModuleDescriptor, StationProfile } from '@together/protocol';
import { parseManifest } from './parse';

const ch = (c: Partial<ChannelCapability> & Pick<ChannelCapability, 'id' | 'label' | 'quantity' | 'shape' | 'evidence'>): ChannelCapability => ({
  calibrationRequired: false, cautions: [], ...c,
});

export const MIN_DISTANCE = ch({
  id: 'tof.min_distance', label: 'Nearest distance', quantity: { kind: 'length', unit: 'mm', frame: 'sensor' },
  shape: 'scalar', rateHz: 9.5, resolution: 1, evidence: 'measured-on-configuration',
});
export const ZONES = ch({
  id: 'tof.zones', label: 'Distance zones 8x8', quantity: { kind: 'length', unit: 'mm', frame: 'sensor' },
  shape: 'grid', gridShape: [8, 8], evidence: 'unknown',
});
export const MIC_LEVEL = ch({
  id: 'mic.level', label: 'Microphone RMS level', quantity: { kind: 'signal-level', unit: 'counts' },
  shape: 'scalar', rateHz: 4, evidence: 'documented',
});
export const IMU_ACCEL = ch({
  id: 'imu.accel', label: 'Acceleration', quantity: { kind: 'acceleration', unit: 'm/s^2', frame: 'sensor' },
  shape: 'vector3', rateHz: 100, evidence: 'documented',
});
export const IMU_TEMP = ch({
  id: 'imu.temperature', label: 'IMU chip temperature', quantity: { kind: 'temperature', unit: 'degC', semantics: 'die temperature of the motion sensor' },
  shape: 'scalar', rateHz: 10, evidence: 'documented',
});
export const AIR_TEMP = ch({
  id: 'env.temperature', label: 'Air temperature', quantity: { kind: 'temperature', unit: 'degC' },
  shape: 'scalar', rateHz: 1, evidence: 'documented',
});

const mod = (id: string, name: string, channels: ChannelCapability[]): ModuleDescriptor => ({
  id, vendor: 'Atech', name, ports: 1, channels, eventKeys: {}, status: 'documented-untested', notes: [],
});

export const REGISTRY: ModuleDescriptor[] = [
  mod('distance_sensor', 'Distance sensor (VL53L5CX)', [{ ...MIN_DISTANCE, rateHz: 15, evidence: 'documented' }, ZONES]),
  mod('microphone', 'Microphone (ICS-43434)', [MIC_LEVEL]),
  mod('icm40608', 'Motion sensor (ICM-40608)', [IMU_ACCEL, IMU_TEMP]),
  mod('aht20', 'Temperature and humidity (AHT20)', [AIR_TEMP]),
];

export function station(channels: ChannelCapability[] = [MIN_DISTANCE, ZONES], extra: Partial<StationProfile> = {}): StationProfile {
  return {
    stationId: 'bench-1', label: 'Bench 1', boardId: 'atech-10-medium', firmware: { name: 'tester', version: '0.1' },
    transport: 'bridge-ws', modules: [{ moduleId: 'distance_sensor', instance: 'distance_sensor', ports: [4] }],
    channels, calibrations: [], configurationHash: 'cfg-1', ...extra,
  };
}

type Patch = (m: Record<string, any>) => void;

/** A small valid manifest: distance to a cart over time. `patch` edits the raw object before parsing. */
export function manifest(patch?: Patch): ExperimentManifest {
  const raw: Record<string, any> = {
    schema: 'together.experiment/0.1',
    id: 'kinematics.cart-distance',
    version: '0.1.0',
    title: 'Where is the cart?',
    summary: 'Track a cart with the distance sensor.',
    family: 'kinematics',
    learning: { question: 'How far is the cart?', objective: 'Read distance over time.', mode: 'guided' },
    apparatus: {
      objects: ['Cart', 'Track'],
      requires: [{ id: 'range', accepts: ['tof.min_distance'], minRateHz: 5, why: 'Follows the cart.' }],
      setup: [{ id: 'aim', text: 'Point the sensor along the track.' }],
    },
    variables: [
      { id: 'distance', label: 'Distance to cart', quantity: 'length', unit: 'mm', role: 'observed', source: { kind: 'channel', capability: 'range' } },
      { id: 'speed', label: 'Speed of the cart', quantity: 'speed', unit: 'mm/s', role: 'dependent', source: { kind: 'derived', node: 'velocity' } },
    ],
    acquisition: { trials: { conditions: [], repeats: 1 }, durationS: 10 },
    analysis: [
      { id: 'smooth', op: 'moving_median', inputs: { signal: 'var:distance' }, params: { size: 5 } },
      { id: 'velocity', op: 'derivative', inputs: { signal: 'node:smooth' }, params: {} },
    ],
    visualization: {
      scene: 'linear-track',
      bindings: [{ target: 'cart.position', source: 'var:distance', unit: 'mm', evidence: 'measured' }],
      plots: [{ id: 'xt', title: 'Distance over time', kind: 'timeseries', x: 't', y: ['var:distance'] }],
    },
    learner: {},
    safety: { scope: 'A cart rolled by hand on a table.', supervision: 'teacher-present' },
    provenance: { authors: ['Test'], license: 'CC-BY-4.0' },
    status: { validation: 'draft' },
  };
  patch?.(raw);
  const r = parseManifest(raw);
  if (!r.manifest) throw new Error(`fixture invalid: ${JSON.stringify(r.diagnostics)}`);
  return r.manifest;
}
