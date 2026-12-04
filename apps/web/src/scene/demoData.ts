// Rehearsal data for the scene demo. Every value here is synthetic and labelled as such
// (source "synthetic-fixture", shown as "Rehearsal"); none of it stands in for a measurement.
import type { SceneBinding } from '@together/protocol';
import {
  PENDULUM_GEOMETRY, SENSOR_POSE, VL53L5CX_FOV, nominalZoneDirection, smallAnglePendulum,
  type SceneValues, type TimedValue,
} from '@together/scene';
import type { SceneExtras, TemplateId } from './types';

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());

export interface DemoScenario {
  template: TemplateId;
  duration: number;
  bindings: SceneBinding[];
  values: SceneValues;
  extrasAt: (t: number) => SceneExtras;
}

type V3 = [number, number, number];

/** A small synthetic room: bench (y = 0), back wall, a block on the bench and a moving ball. */
function castRay(o: V3, d: V3, t: number): number | null {
  let best = Infinity;
  if (d[1] < -1e-6) best = Math.min(best, -o[1] / d[1]);
  if (d[2] > 1e-6) best = Math.min(best, (1.15 - o[2]) / d[2]);
  // Block on the bench: x in [-0.32, -0.14], y in [0, 0.22], z in [0.62, 0.7].
  const tz = (0.62 - o[2]) / d[2];
  if (tz > 0) {
    const x = o[0] + d[0] * tz;
    const y = o[1] + d[1] * tz;
    if (x > -0.32 && x < -0.14 && y > 0 && y < 0.22) best = Math.min(best, tz);
  }
  // Ball (a hand-sized target) moving through the field of view.
  const c: V3 = [0.17 * Math.sin(0.55 * t), 0.13 + 0.03 * Math.sin(1.3 * t), 0.46 + 0.1 * Math.cos(0.4 * t)];
  const R = 0.075;
  const oc: V3 = [o[0] - c[0], o[1] - c[1], o[2] - c[2]];
  const b = oc[0] * d[0] + oc[1] * d[1] + oc[2] * d[2];
  const disc = b * b - (oc[0] ** 2 + oc[1] ** 2 + oc[2] ** 2 - R * R);
  if (disc > 0) {
    const s = -b - Math.sqrt(disc);
    if (s > 0) best = Math.min(best, s);
  }
  return Number.isFinite(best) ? best : null;
}

function latticeScenario(nearestOnly: boolean): DemoScenario {
  const r = rng(7);
  const duration = 16;
  const o = SENSOR_POSE.position as V3;
  const zones: TimedValue[] = [];
  const nearest: TimedValue[] = [];
  const dirs = Array.from({ length: 64 }, (_, i) => nominalZoneDirection(Math.floor(i / 8), i % 8, 8, 8, VL53L5CX_FOV) as V3);
  for (let k = 0; k * (1 / 15) <= duration; k++) {
    const t = k / 15;
    const values = dirs.map((d, i) => {
      const hit = castRay(o, d, t);
      const row = Math.floor(i / 8);
      const col = i % 8;
      const corner = row === 0 && (col === 0 || col === 7);
      // Far, oblique returns are weak: some zones report no target, as the real sensor does.
      if (hit === null || corner || (hit > 1.05 && r() < 0.35) || r() < 0.015) return null;
      return Math.round(hit * 1000 + gauss(r) * 4);
    });
    zones.push({ t, value: { rows: 8, cols: 8, values } });
  }
  for (let k = 0; k * (1 / 9.5) <= duration; k++) {
    const t = k / 9.5;
    let min = Infinity;
    for (const d of dirs) {
      const hit = castRay(o, d, t);
      if (hit !== null && hit < min) min = hit;
    }
    nearest.push({ t, value: Number.isFinite(min) ? Math.round(min * 1000 + gauss(r) * 4) : null });
  }
  return nearestOnly
    ? {
        template: 'tof-lattice', duration,
        bindings: [{ target: 'minDistance', source: 'channel:tof.min_distance', unit: 'mm', frame: 'sensor', evidence: 'measured' }],
        values: { 'channel:tof.min_distance': { kind: 'series', unit: 'mm', samples: nearest } },
        extrasAt: () => ({}),
      }
    : {
        template: 'tof-lattice', duration,
        bindings: [{ target: 'zones', source: 'channel:tof.zones', unit: 'mm', frame: 'sensor', evidence: 'measured' }],
        values: { 'channel:tof.zones': { kind: 'series', unit: 'mm', samples: zones } },
        extrasAt: () => ({}),
      };
}

function pendulumScenario(): DemoScenario {
  const r = rng(11);
  const duration = 20;
  const L = 0.5;
  const A = 0.21;
  const g = 9.81;
  const predicted = 2 * Math.PI * Math.sqrt(L / g);
  // The rehearsal "truth" runs slightly slower than the small-angle model (finite amplitude) and decays.
  const T = predicted * (1 + (A * A) / 16) * 1.004;
  const theta = (t: number) => A * Math.exp(-0.018 * t) * Math.cos((2 * Math.PI * t) / T);
  const samples: TimedValue[] = [];
  for (let k = 0; k * 0.04 <= duration; k++) {
    const t = k * 0.04;
    const rangeM = PENDULUM_GEOMETRY.restDistanceM - PENDULUM_GEOMETRY.bobRadiusM + L * Math.sin(theta(t));
    samples.push({ t, value: Math.round((rangeM * 1000 + gauss(r) * 1.5) * 10) / 10 });
  }
  const passes: number[] = [];
  for (let k = 0; (k / 2 + 0.25) * T <= duration; k++) passes.push((k / 2 + 0.25) * T + gauss(r) * 0.004);
  return {
    template: 'pendulum', duration,
    bindings: [
      { target: 'string.length', source: 'var:string_length', unit: 'm', evidence: 'measured' },
      { target: 'bob.rangeFromSensor', source: 'channel:tof.min_distance', unit: 'mm', frame: 'sensor', evidence: 'measured' },
      { target: 'trace', source: 'channel:tof.min_distance', unit: 'mm', frame: 'sensor', evidence: 'measured' },
      { target: 'model.angle', source: 'model:small_angle', unit: 'rad', frame: 'swing-plane', evidence: 'predicted' },
    ],
    values: {
      'var:string_length': { kind: 'series', unit: 'm', samples: [{ t: 0, value: L }] },
      'channel:tof.min_distance': { kind: 'series', unit: 'mm', samples },
      'model:small_angle': smallAnglePendulum({ lengthM: L, amplitudeRad: A, g }),
    },
    extrasAt: (t) => {
      const seen = passes.filter((p) => p <= t);
      const measured = seen.length >= 3 ? ((seen[seen.length - 1]! - seen[0]!) / (seen.length - 1)) * 2 : null;
      return { passes, passesEvidence: 'measured', measuredPeriodS: measured, predictedPeriodS: predicted, modelT0: 0 };
    },
  };
}

function trackScenario(): DemoScenario {
  const r = rng(5);
  const duration = 10;
  const x = (t: number) => 0.14 + 0.72 * (1 - Math.cos((Math.PI * Math.min(t, 8)) / 8)) / 2;
  const pos: TimedValue[] = [];
  const vel: TimedValue[] = [];
  for (let k = 0; k * (1 / 9.5) <= duration; k++) {
    const t = k / 9.5;
    pos.push({ t, value: Math.round(x(t) * 1000 + gauss(r) * 2) });
    vel.push({ t, value: (x(t + 0.05) - x(t - 0.05)) / 0.1 + gauss(r) * 0.004 });
  }
  return {
    template: 'linear-track', duration,
    bindings: [
      { target: 'target.position', source: 'channel:tof.min_distance', unit: 'mm', frame: 'track', evidence: 'measured' },
      { target: 'velocity', source: 'node:velocity', unit: 'm/s', frame: 'track', evidence: 'derived' },
    ],
    values: {
      'channel:tof.min_distance': { kind: 'series', unit: 'mm', samples: pos },
      'node:velocity': { kind: 'series', unit: 'm/s', samples: vel },
    },
    extrasAt: (t) => ({
      trailM: pos.filter((p) => p.t <= t && p.t > t - 4).map((p) => (p.value as number) / 1000),
      trailEvidence: 'measured',
    }),
  };
}

function benchScenario(): DemoScenario {
  const r = rng(3);
  const duration = 15;
  const s: TimedValue[] = [];
  for (let k = 0; k * (1 / 9.5) <= duration; k++) {
    const t = k / 9.5;
    s.push({ t, value: Math.round(260 + 70 * Math.sin(0.5 * t) + gauss(r) * 3) });
  }
  return {
    template: 'sensor-bench', duration,
    bindings: [{ target: 'target.distance', source: 'channel:tof.min_distance', unit: 'mm', frame: 'sensor', evidence: 'measured' }],
    values: { 'channel:tof.min_distance': { kind: 'series', unit: 'mm', samples: s } },
    extrasAt: () => ({}),
  };
}

export function demoScenario(template: TemplateId, opts: { nearestOnly?: boolean } = {}): DemoScenario {
  switch (template) {
    case 'tof-lattice': return latticeScenario(!!opts.nearestOnly);
    case 'pendulum': return pendulumScenario();
    case 'linear-track': return trackScenario();
    case 'sensor-bench': return benchScenario();
  }
}
